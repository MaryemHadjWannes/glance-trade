// Cloudflare Worker entry: the routes. The only component that holds secrets:
// glasses app → this API → Hyperliquid (perps, outcomes) · Polymarket · Arbitrum / TON (read-only) · speech-to-text · Telegram.
//
// Around it: services.ts (provider, store, desk, odds, wallets per request), requests.ts
// (validation of what the glasses send), domain/ (intent, plan, answers, French), providers/
// (mock, paper, Hyperliquid), predictions/ (Polymarket, Hyperliquid outcomes, paper bets), wallets.ts, desk.ts
// (Telegram), dev-telegram.ts (offline chat simulator).
//
//   GET  /api/health                     liveness, no auth
//   GET  /api/state                      account value, positions, watchlist
//   GET  /api/candles?coin=ETH           24 h of 15-min closes
//   POST /api/stt      (raw PCM)         → { text }
//   POST /api/plan     { text, selectedCoin?, selectedMarket? } → { intent, plan? | bet? | answer? | error? }
//   POST /api/order    { plan, proposalId? }   → { ok, message, postedTo? }
//   GET  /api/telegram                   link status, bot name, alerts
//   POST /api/telegram/pair              → { code, expiresAt } for "/start <code>"
//   POST /api/telegram/unlink
//   GET  /api/odds?q=bitcoin             live odds (Polymarket or Hyperliquid outcomes) + paper bets
//   POST /api/bet      { bet }               place a paper bet (price re-checked)
//   GET  /api/wallets                    Trust Wallet + Gram Wallet balances (public addresses)
//   GET  /api/inbox                      alerts, proposals, notes for the glasses
//   POST /api/inbox/ack { id, action }   dismiss or reject
//   POST /tg/webhook                     Telegram updates (secret header, no app token)
//   GET|POST /api/dev/telegram           offline Telegram simulator (mock mode / DEV_TOOLS=1)
//   scheduled (cron, every minute)       price alerts, stop/target fills, news channels
import type { InboxAction, OddsMarket } from '@hl-glance/shared'
import type { TgUpdate } from './desk'
import { simulate } from './dev-telegram'
import { answerQuestion } from './domain/answer'
import { toEnglish } from './domain/i18n'
import { parseIntent } from './domain/intent'
import { planOrder } from './domain/plan'
import { ConfigError, type Env, loadConfig } from './env'
import { HttpError, json, preflight, readJson, safeEqual } from './http'
import { newCloid, OrderError } from './orders'
import { Bets, planBet } from './predictions/bets'
import { COIN, ID, MARKET_ID, oddsError, parseBetPlan, parsePlan } from './requests'
import {
  type Deps,
  deskFor,
  networkOf,
  oddsFor,
  providerFor,
  simulated,
  storeFor,
  walletsFor,
} from './services'
import { isVoiceLanguage, MAX_PCM_BYTES, MIN_PCM_BYTES, transcribe } from './stt/whisper'

export type { Deps } from './services'

/** Demo mode: "a|b|c" says a, then b, then c, then a again (one phrase per voice turn). */
let fakeTurn = 0
export function nextFakeText(list: string): string {
  const phrases = list
    .split('|')
    .map(p => p.trim())
    .filter(Boolean)
  return phrases[fakeTurn++ % phrases.length] ?? list
}

export async function handle(req: Request, env: Env, deps: Deps = {}): Promise<Response> {
  if (req.method === 'OPTIONS') return preflight()
  const url = new URL(req.url)
  const route = `${req.method} ${url.pathname}`

  try {
    const cfg = loadConfig(env)
    if (route === 'GET /api/health') return json({ ok: true, network: networkOf(cfg) })

    // Telegram authenticates with the secret token given to setWebhook, not the app token.
    if (route === 'POST /tg/webhook') {
      if (!cfg.telegram) throw new HttpError(404, 'Telegram is not configured')
      const secret = req.headers.get('x-telegram-bot-api-secret-token') ?? ''
      if (!safeEqual(secret, cfg.telegram.webhookSecret)) throw new HttpError(401, 'Unauthorized')
      await deskFor(cfg, env, deps).onUpdate((await readJson(req)) as TgUpdate)
      return json({ ok: true })
    }

    if (cfg.appToken && !safeEqual(req.headers.get('x-app-token') ?? '', cfg.appToken)) {
      throw new HttpError(401, 'Unauthorized')
    }
    const p = deps.provider ?? providerFor(cfg, env)
    const desk = () => deskFor(cfg, env, { ...deps, provider: p })

    switch (route) {
      case 'GET /api/state':
        return json(await p.getState())

      case 'GET /api/candles': {
        const coin = (url.searchParams.get('coin') ?? '').toUpperCase()
        if (!COIN.test(coin)) throw new HttpError(400, 'Invalid coin')
        return json({ coin, closes: await p.getCandles(coin) })
      }

      case 'POST /api/stt': {
        if (!cfg.stt && cfg.sttFakeText) return json({ text: nextFakeText(cfg.sttFakeText) })
        if (!cfg.stt) throw new HttpError(503, 'Speech-to-text is not configured')
        const pcm = new Uint8Array(await req.arrayBuffer())
        if (pcm.byteLength > MAX_PCM_BYTES) throw new HttpError(413, 'Recording too long')
        if (pcm.byteLength < MIN_PCM_BYTES) return json({ text: '' })
        const lang = url.searchParams.get('lang')
        return json({ text: await transcribe(pcm, cfg.stt, fetch, isVoiceLanguage(lang) ? lang : 'en') })
      }

      case 'POST /api/plan': {
        const body = await readJson(req)
        const text = typeof body.text === 'string' ? body.text.slice(0, 200) : ''
        const selectedCoin = typeof body.selectedCoin === 'string' ? body.selectedCoin : undefined
        const intent = parseIntent(toEnglish(text))
        // Not orders: the glasses draw the share picture, or open the news or odds list.
        if (intent.kind === 'share' || intent.kind === 'news' || intent.kind === 'odds')
          return json({ intent })
        if (intent.kind === 'ask') {
          const extra =
            intent.topic === 'wallets'
              ? { wallets: await walletsFor(cfg, p, deps) }
              : intent.topic === 'bets'
                ? { bets: await new Bets(storeFor(env, deps), oddsFor(cfg, deps)).valued() }
                : {}
          return json({ intent, answer: answerQuestion(intent, await p.getState(), selectedCoin, extra) })
        }
        if (intent.kind === 'bet') {
          if (!intent.side) return json({ intent, error: 'Yes or no? Say "bet 10 dollars on yes"' })
          if (intent.usd === undefined)
            return json({ intent, error: `How much? Say "bet 10 dollars on ${intent.side}"` })
          const odds = oddsFor(cfg, deps)
          const selectedMarket =
            typeof body.selectedMarket === 'string' && MARKET_ID.test(body.selectedMarket)
              ? body.selectedMarket
              : undefined
          const market = intent.query
            ? (await odds.list(intent.query))[0]
            : selectedMarket
              ? await odds.get(selectedMarket)
              : undefined
          if (!market) {
            return json({
              intent,
              error: intent.query ? `No open market for "${intent.query}"` : 'Which market? Say "odds" first',
            })
          }
          const res = planBet(market, intent.side, intent.usd, cfg.maxBetUsd)
          return json('error' in res ? { intent, error: res.error } : { intent, bet: res })
        }
        const [state, market] = await Promise.all([p.getState(), p.getMarketInfo()])
        const res = planOrder(intent, {
          selectedCoin,
          positions: state.positions,
          market,
          maxOrderUsd: cfg.maxOrderUsd,
        })
        return json({ intent, ...(res.plan ? { plan: { ...res.plan, cloid: newCloid() } } : res) })
      }

      case 'POST /api/order': {
        const body = await readJson(req)
        const proposalId =
          typeof body.proposalId === 'string' && ID.test(body.proposalId) ? body.proposalId : undefined
        const plan = proposalId ? undefined : parsePlan(body)
        return json(await desk().order(plan!, proposalId))
      }

      case 'GET /api/odds': {
        const q = (url.searchParams.get('q') ?? '').slice(0, 80)
        const odds = oddsFor(cfg, deps)
        const bets = await new Bets(storeFor(env, deps), odds).valued()
        let markets: OddsMarket[]
        try {
          markets = await odds.list(q || undefined)
        } catch (err) {
          // Shown on the glasses with the likely cause, and in full here in the terminal.
          console.warn('Odds:', err instanceof Error ? err.message : err)
          return json({ source: odds.name, markets: [], bets, error: oddsError(err) })
        }
        // Sparklines: 24 h of YES prices; a market without history still shows.
        const withHistory = await Promise.all(
          markets.map(async m => {
            const closes = await odds.history(m).catch(() => [] as number[])
            // Hyperliquid has no 24 h change field: read it off the history.
            const change24h = m.change24h ?? (closes.length > 1 ? m.yes - closes[0]! : undefined)
            return { ...m, closes, ...(change24h !== undefined && { change24h }) }
          }),
        )
        return json({ source: odds.name, markets: withHistory, bets })
      }

      case 'POST /api/bet': {
        const plan = parseBetPlan((await readJson(req)).bet)
        if (plan.usd > cfg.maxBetUsd) throw new HttpError(400, `Above your $${cfg.maxBetUsd} bet limit`)
        return json(await new Bets(storeFor(env, deps), oddsFor(cfg, deps)).place(plan))
      }

      case 'GET /api/wallets':
        return json(await walletsFor(cfg, p, deps))

      case 'GET /api/telegram':
        return json(await desk().status())

      case 'POST /api/telegram/pair':
        return json(await desk().pair())

      case 'POST /api/telegram/unlink':
        await desk().unlink()
        return json({ ok: true })

      case 'GET /api/inbox':
        return json({ items: await desk().inbox() })

      case 'GET /api/digest': {
        // ?coin=ETH filters to posts naming it; ?refresh=1 reads the news channels now.
        const coin = url.searchParams.get('coin')?.toUpperCase()
        if (coin && !COIN.test(coin)) throw new HttpError(400, 'Invalid coin')
        if (url.searchParams.get('refresh') === '1') await desk().refreshNews()
        return json(await desk().digest(coin))
      }

      case 'POST /api/paper/reset': {
        // Simulated accounts only (paper, demo): back to $10,000, optionally with demo positions.
        if (!p.reset) throw new HttpError(400, 'Only paper and demo accounts can be reset')
        const body = await readJson(req)
        return json(await p.reset(body.demo === true))
      }

      case 'POST /api/telegram/share': {
        const body = await readJson(req, 2_200_000)
        const coin = typeof body.coin === 'string' && COIN.test(body.coin) ? body.coin : undefined
        const image = typeof body.image === 'string' ? body.image : ''
        const caption = typeof body.caption === 'string' ? body.caption : ''
        if (!coin || !image) throw new HttpError(400, 'coin and image are required')
        return json(await desk().share(coin, image, caption))
      }

      case 'POST /api/telegram/reply': {
        const body = await readJson(req)
        const text = typeof body.text === 'string' ? body.text : ''
        const itemId = typeof body.itemId === 'string' && ID.test(body.itemId) ? body.itemId : undefined
        return json(await desk().reply(text, itemId))
      }

      case 'POST /api/inbox/ack': {
        const body = await readJson(req)
        const action: InboxAction = body.action === 'reject' ? 'reject' : 'dismiss'
        if (typeof body.id !== 'string' || !ID.test(body.id)) throw new HttpError(400, 'Invalid id')
        await desk().ack(body.id, action)
        return json({ ok: true })
      }

      // ---- offline Telegram simulator: lets the whole loop run without a bot ----
      case 'GET /api/dev/telegram':
      case 'POST /api/dev/telegram': {
        if (!cfg.devTools || cfg.telegram) throw new HttpError(404, 'Not found')
        if (req.method === 'GET') return json({ messages: simulated.outbox })
        return json(await simulate(desk(), await readJson(req)))
      }

      default:
        throw new HttpError(404, 'Not found')
    }
  } catch (err) {
    if (err instanceof HttpError || err instanceof OrderError) return json({ error: err.message }, err.status)
    if (err instanceof ConfigError) return json({ error: err.message }, 500)
    console.error(err)
    return json({ error: 'Internal error' }, 500)
  }
}

export default {
  fetch: (req: Request, env: Env): Promise<Response> => handle(req, env),

  /** Cron trigger: price alerts fire even when the glasses app is closed. */
  async scheduled(_event: unknown, env: Env): Promise<void> {
    const cfg = loadConfig(env)
    if (!cfg.telegram) return
    await deskFor(cfg, env, {}).tick()
  },
}
