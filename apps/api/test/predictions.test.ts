import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { BetPlan, OddsResponse, PlanResponse, WalletsResponse } from '@hl-glance/shared'
import type { Env } from '../src/env'
import { handle } from '../src/index'
import { oddsError } from '../src/requests'
import { parseIntent } from '../src/domain/intent'
import { toEnglish } from '../src/domain/i18n'
import { Bets, planBet } from '../src/predictions/bets'
import {
  createDemoOdds,
  createPolymarket,
  parseMarket,
  rank,
  searchText,
} from '../src/predictions/polymarket'
import { createMockProvider } from '../src/providers/mock'
import { memoryKv, Store } from '../src/store'
import { fromUnits, readWallets } from '../src/wallets'

const ask = (text: string) => parseIntent(toEnglish(text))

const GAMMA_MARKET = {
  id: '512345',
  question: 'Will Bitcoin reach $150k by December 31?',
  outcomes: '["Yes", "No"]',
  outcomePrices: '["0.27", "0.73"]',
  clobTokenIds: '["1111", "2222"]',
  oneDayPriceChange: 0.03,
  volume24hr: 125000,
  endDate: '2026-12-31T12:00:00Z',
  active: true,
  closed: false,
  slug: 'bitcoin-150k',
}

/** A fetch that answers from a table of URL prefixes, and records the calls. */
function fakeFetch(routes: [string, unknown][]) {
  const calls: { url: string; body?: string }[] = []
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, body: typeof init?.body === 'string' ? init.body : undefined })
    const hit = routes.find(([prefix]) => url.startsWith(prefix))
    if (!hit) return new Response('not found', { status: 404 })
    const body =
      typeof hit[1] === 'function' ? (hit[1] as (b?: string) => unknown)(init?.body as string) : hit[1]
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  return { f, calls }
}

describe('Polymarket odds', () => {
  test('parses Gamma markets: yes/no only, open, not settled', () => {
    assert.deepEqual(parseMarket(GAMMA_MARKET), {
      id: '512345',
      question: 'Will Bitcoin reach $150k by December 31?',
      yes: 0.27,
      change24h: 0.03,
      volume24h: 125000,
      endDate: '2026-12-31T12:00:00Z',
      slug: 'bitcoin-150k',
      token: '1111',
    })
    assert.equal(parseMarket({ ...GAMMA_MARKET, closed: true }), undefined)
    assert.equal(parseMarket({ ...GAMMA_MARKET, outcomes: '["Trump", "Harris"]' }), undefined)
    assert.equal(parseMarket({ ...GAMMA_MARKET, outcomePrices: '["0.999", "0.001"]' }), undefined)
  })

  test('a trading app: crypto questions first, nearly settled markets left out', () => {
    const m = (id: string, question: string, yes: number, volume24h: number) =>
      parseMarket({
        ...GAMMA_MARKET,
        id,
        question,
        outcomePrices: `["${yes}", "${1 - yes}"]`,
        volume24hr: volume24h,
      })
    assert.equal(m('1', 'Will there be a new CEO of NVIDIA?', 0.9995, 9e6), undefined)
    const ranked = rank(
      [m('2', 'Who wins the Super Bowl?', 0.4, 5e6)!, m('3', 'Bitcoin above $120k on Dec 31?', 0.3, 1e6)!],
      6,
    )
    assert.deepEqual(
      ranked.map(x => x.id),
      ['3', '2'],
    )
  })

  test('trending, search and history use the public endpoints', async () => {
    const { f, calls } = fakeFetch([
      [
        'https://gamma-api.polymarket.com/markets?',
        [GAMMA_MARKET, { ...GAMMA_MARKET, id: '9', closed: true }],
      ],
      ['https://gamma-api.polymarket.com/public-search', { events: [{ markets: [GAMMA_MARKET] }] }],
      [
        'https://clob.polymarket.com/prices-history',
        {
          history: [
            { t: 1, p: 0.25 },
            { t: 2, p: 0.27 },
          ],
        },
      ],
    ])
    const pm = createPolymarket(f)
    assert.equal((await pm.list()).length, 1)
    assert.match(calls[0].url, /closed=false&order=volume24hr&ascending=false/)
    const found = await pm.list('btc 150k')
    assert.equal(found[0].id, '512345')
    assert.match(calls[1].url, /q=bitcoin%20150k/)
    assert.deepEqual(await pm.history(found[0]), [0.25, 0.27])
    assert.match(calls[2].url, /market=1111&interval=1d/)
    assert.equal(searchText('eth 4000'), 'ethereum 4000')
  })

  test('voice: odds and bets in English and French', () => {
    assert.deepEqual(ask('odds'), { kind: 'odds' })
    assert.deepEqual(ask('what are the odds on bitcoin 150k?'), { kind: 'odds', query: 'bitcoin 150k' })
    assert.deepEqual(ask('polymarket fed'), { kind: 'odds', query: 'fed' })
    assert.deepEqual(ask('bet 10 dollars on yes'), { kind: 'bet', side: 'yes', usd: 10 })
    assert.deepEqual(ask('bet $5 on no bitcoin 150k'), {
      kind: 'bet',
      side: 'no',
      usd: 5,
      query: 'bitcoin 150k',
    })
    assert.deepEqual(ask('parie 10 dollars sur oui'), { kind: 'bet', side: 'yes', usd: 10 })
    assert.deepEqual(ask('les cotes du bitcoin'), { kind: 'odds', query: 'bitcoin' })
    // Orders stay orders.
    assert.equal(ask('long 0.1 eth').kind, 'open')
    assert.equal(ask('close half').kind, 'close')
  })
})

describe('odds errors say why', () => {
  test('names the source that failed', () => {
    assert.equal(oddsError(new Error('Polymarket 429')), 'Polymarket unreachable')
    assert.equal(oddsError(new Error('Hyperliquid outcomes 500')), 'Hyperliquid outcomes unreachable')
  })
})

describe('paper bets', () => {
  test('a plan shows price and payout; placing re-checks the odds', async () => {
    let t = 1_000_000
    const odds = createDemoOdds(() => t)
    const m = (await odds.list())[0]
    const plan = planBet(m, 'yes', 10, 100) as BetPlan
    assert.equal(plan.label, 'Bet $10 on YES')
    assert.match(plan.detail, /^\$0\.\d\d a share · pays \$\d+\.\d\d if YES$/)
    assert.deepEqual(planBet(m, 'yes', 500, 100), { error: '$500 is above your $100 limit' })

    const bets = new Bets(new Store(memoryKv()), odds, () => t)
    const res = await bets.place(plan)
    assert.ok(res.ok, res.message)
    assert.match(res.message, /^Paper bet: \$10 on YES at \$0\.\d\d/)
    const [valued] = await bets.valued()
    assert.equal(valued.usd, 10)
    assert.ok(Math.abs(valued.pnl!) < 0.01)

    // Odds moved a lot since the plan: ask again instead of filling at a worse price.
    const stale = { ...plan, price: Math.max(0.01, plan.price - 0.2) }
    const moved = await bets.place(stale)
    assert.equal(moved.ok, false)
    assert.match(moved.message, /^Odds moved from/)
    t += 1
  })
})

describe('wallets (read-only, public addresses)', () => {
  test('Trust Wallet on Arbitrum Sepolia and Gram Wallet on TON testnet', async () => {
    const { f, calls } = fakeFetch([
      [
        'https://sepolia-rollup.arbitrum.io/rpc',
        (body?: string) =>
          JSON.parse(body!).method === 'eth_getBalance'
            ? { jsonrpc: '2.0', id: 1, result: '0x5d423c655aa0000' } // 0.42 ETH
            : { jsonrpc: '2.0', id: 1, result: '0x8f0d180' }, // 150 USDC
      ],
      ['https://testnet.toncenter.com/api/v2/getAddressBalance', { ok: true, result: '120000000000' }],
    ])
    const w = await readWallets(
      f,
      {
        network: 'testnet',
        evm: '0x5A1c000000000000000000000000000000007e2B',
        ton: 'UQBx4fAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAk9Qa',
      },
      { ETH: 3000, USDC: 1, GRAM: 1.5 },
    )
    assert.equal(w.network, 'testnet')
    assert.deepEqual(
      w.wallets.map(x => [x.app, x.chain, x.address, x.assets.map(a => `${a.amount} ${a.symbol}`), x.usd]),
      [
        ['Trust Wallet', 'Arbitrum Sepolia', '0x5A1c…7e2B', ['0.42 ETH', '150 USDC'], 1410],
        ['Gram Wallet', 'TON testnet', 'UQBx4f…k9Qa', ['120 GRAM'], 180],
      ],
    )
    assert.equal(w.usd, 1590)
    // balanceOf(address) on the USDC contract; no key or signature anywhere.
    assert.ok(calls.some(c => c.body?.includes('0x70a08231')))
    assert.equal(fromUnits('0x0', 18), 0)
  })

  test('each wallet can use its own network: Trust Wallet testnet, Gram Wallet mainnet', async () => {
    const { f, calls } = fakeFetch([
      ['https://sepolia-rollup.arbitrum.io/rpc', { jsonrpc: '2.0', id: 1, result: '0x0' }],
      ['https://toncenter.com/api/v2/getAddressBalance', { ok: true, result: '2500000000' }],
    ])
    const w = await readWallets(
      f,
      {
        network: 'testnet',
        tonNetwork: 'mainnet',
        evm: '0x5A1c000000000000000000000000000000007e2B',
        ton: 'UQBx4fT8nQe2rY7uK1mZp3wLc9sVd6hJ0aGiXoN5bE4Hk9Qa',
      },
      {},
    )
    assert.equal(w.network, 'mixed')
    assert.deepEqual(
      w.wallets.map(x => x.chain),
      ['Arbitrum Sepolia', 'TON'],
    )
    assert.equal(w.wallets[1].assets[0].amount, 2.5)
    assert.ok(calls.some(c => c.url.startsWith('https://toncenter.com/')))
  })

  test('an unreachable wallet is reported, not thrown', async () => {
    const { f } = fakeFetch([])
    const w = await readWallets(
      f,
      { network: 'mainnet', evm: '0x5A1c000000000000000000000000000000007e2B' },
      {},
    )
    assert.match(w.wallets[0].error ?? '', /RPC 404/)
  })
})

describe('HTTP: odds, bets, wallets', () => {
  const env: Env = { MOCK: '1', APP_TOKEN: 'secret' }
  const store = new Store(memoryKv())
  const provider = createMockProvider()
  const call = async (path: string, body?: unknown) =>
    (
      await handle(
        new Request(`https://api.test${path}`, {
          method: body ? 'POST' : 'GET',
          headers: { 'x-app-token': 'secret', 'content-type': 'application/json' },
          ...(body !== undefined && { body: JSON.stringify(body) }),
        }),
        env,
        { provider, store },
      )
    ).json()

  test('odds → bet by voice → confirm → my bets', async () => {
    const odds = (await call('/api/odds')) as OddsResponse
    assert.equal(odds.source, 'demo')
    assert.ok(odds.markets.length >= 3)
    assert.ok(odds.markets.every(m => (m.closes?.length ?? 0) > 10))
    const selected = odds.markets[1]

    const planned = (await call('/api/plan', {
      text: 'bet 10 dollars on no',
      selectedMarket: selected.id,
    })) as PlanResponse
    assert.equal(planned.bet?.marketId, selected.id)
    assert.equal(planned.bet?.side, 'no')

    const placed = (await call('/api/bet', { bet: planned.bet })) as { ok: boolean; message: string }
    assert.ok(placed.ok, placed.message)

    const answer = (await call('/api/plan', { text: 'how are my bets' })) as PlanResponse
    assert.match(answer.answer ?? '', /^1 paper bet: \$10\.00 staked/)
    const after = (await call('/api/odds')) as OddsResponse
    assert.equal(after.bets.length, 1)
  })

  test('a bet needs a side, an amount and a market', async () => {
    assert.match(((await call('/api/plan', { text: 'bet 10' })) as PlanResponse).error ?? '', /Yes or no/)
    assert.match(((await call('/api/plan', { text: 'bet on yes' })) as PlanResponse).error ?? '', /How much/)
    assert.match(((await call('/api/plan', { text: 'bet 10 on yes' })) as PlanResponse).error ?? '', /odds/)
  })

  test('ODDS_DEMO=1: sample markets in paper mode, labelled demo', async () => {
    const res = await handle(
      new Request('https://api.test/api/odds', { headers: { 'x-app-token': 'secret' } }),
      { PAPER: '1', APP_TOKEN: 'secret', ODDS_DEMO: '1' },
      { provider, store },
    )
    const o = (await res.json()) as OddsResponse
    assert.equal(o.source, 'demo')
    assert.ok(o.markets.length >= 3)
  })

  test('WALLET_DEMO=1: sample balances in paper mode, labelled demo, real addresses kept in config', async () => {
    const res = await handle(
      new Request('https://api.test/api/wallets', { headers: { 'x-app-token': 'secret' } }),
      {
        PAPER: '1',
        APP_TOKEN: 'secret',
        WALLET_DEMO: '1',
        WALLET_EVM: '0x5A1c000000000000000000000000000000007e2B',
        WALLET_TON: 'UQBx4fT8nQe2rY7uK1mZp3wLc9sVd6hJ0aGiXoN5bE4Hk9Qa',
      },
      { provider, store },
    )
    const w = (await res.json()) as WalletsResponse
    assert.equal(w.network, 'demo')
    assert.deepEqual(
      w.wallets.map(x => x.assets.map(a => a.amount)),
      [[0.42, 150], [120]],
    )
  })

  test('wallets: demo balances, and the question by voice', async () => {
    const w = (await call('/api/wallets')) as WalletsResponse
    assert.equal(w.network, 'demo')
    assert.deepEqual(
      w.wallets.map(x => x.app),
      ['Trust Wallet', 'Gram Wallet'],
    )
    const a = (await call('/api/plan', { text: "what's in my wallets" })) as PlanResponse
    assert.match(a.answer ?? '', /^Trust Wallet: 0\.42 ETH, 150 USDC \(~\$[\d,]+\)\. Gram Wallet: 120 GRAM/)
    const fr = (await call('/api/plan', { text: 'combien dans mon portefeuille ?' })) as PlanResponse
    assert.match(fr.answer ?? '', /^Trust Wallet/)
  })
})
