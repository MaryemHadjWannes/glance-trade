// The three home views (Glance, Markets, Odds) and the Position view, with the home menu.
import type { AccountState, OddsResponse, Position, WalletsResponse } from '@hl-glance/shared'
import type { Box, Layout, MenuItem } from '../../display/layout'
import { fmtPct, fmtPrice, fmtSigned, fmtUsd } from '../format'
import {
  card,
  CARD_BORDER,
  COIN_NAMES,
  footer,
  glassText,
  header,
  type HomeView,
  itemsOf,
  MenuAction,
  mi,
  networkLabel,
  pager,
  pctOf,
  pts,
  short,
  type TelegramInfo,
  TREND_GLYPH,
  trendOf,
  twoLines,
  VIEWS,
  VOICE_LANGUAGES,
  type VoiceLanguage,
} from './common'
import { marketHero, marketLine, riskLine, statsLine } from './market'

/** Live odds (Polymarket or Hyperliquid outcomes), in the same rows as the market list: question, 24 h line, YES %. */
export function oddsLayout(o: OddsResponse | undefined, selected: number, opts: HomeOptions): Layout {
  const markets = o?.markets ?? []
  const sel = markets.length ? Math.min(selected, markets.length - 1) : 0
  const start = Math.floor(sel / MARKET_ROWS) * MARKET_ROWS
  const pages = Math.max(1, Math.ceil(markets.length / MARKET_ROWS))
  const boxes: Box[] = [
    ...header(
      `${o?.source === 'hyperliquid' ? 'HYPERLIQUID OUTCOMES' : 'POLYMARKET'}  ·  ${o?.source === 'demo' ? 'DEMO' : 'LIVE'}`,
      `${pages > 1 ? `${pager(start / MARKET_ROWS, pages)}  ·  ` : ''}${opts.clock}`,
      4,
    ),
  ]
  for (let k = 0; k < MARKET_ROWS; k++) {
    const m = markets[start + k]
    const isSel = start + k === sel
    const y = 44 + k * 68
    const trend = trendOf((m?.change24h ?? 0) * 100)
    const bet = m && o?.bets.find(b => b.marketId === m.id)
    boxes.push(
      {
        kind: 'text',
        id: 3 + k,
        name: `name${k}`,
        x: 8,
        y,
        w: 252,
        h: 66,
        padding: 2,
        color: 4,
        content: m
          ? `${isSel ? '▶' : '   '} ${twoLines(glassText(m.question), 20)}`
          : k === 0
            ? `   ${!o ? 'Loading odds…' : o.error ? `${o.error}.\n   Retrying…` : 'No open market found.\n   Say "odds" for the top ones.'}`
            : '',
      },
      {
        kind: 'image',
        id: 10 + k,
        name: `spark${k}`,
        x: 264,
        y: y + 6,
        w: 140,
        h: 52,
        spec: {
          type: 'spark',
          closes: m?.closes?.length ? m.closes : m ? [m.yes - (m.change24h ?? 0), m.yes] : [],
          trend,
          bright: isSel,
        },
      },
      {
        kind: 'text',
        id: 6 + k,
        name: `odds${k}`,
        x: 412,
        y,
        w: 156,
        h: 66,
        padding: 2,
        color: 4,
        content: m
          ? `${pctOf(m.yes)} YES\n${bet ? `● ${bet.side.toUpperCase()} ${fmtSigned(bet.pnl ?? 0)}` : `${TREND_GLYPH[trend]} ${pts(m.change24h ?? 0)}`}`
          : '',
      },
    )
  }
  return { name: 'odds', boxes, menu: homeMenu(opts) }
}

/** Quiet status bar under the home screen: time, Telegram, focus. */
export function statusLine(o: HomeOptions, clock = true): string {
  const tg = o.telegram.linked
    ? `Telegram · ${short(o.telegram.chatTitle ?? 'linked', 22)}`
    : 'Telegram not linked'
  const voice = o.lang && o.lang !== 'en' ? `   ·   voice ${o.lang.toUpperCase()}` : ''
  const rest = `${tg}${o.focus ? '   ·   focus' : ''}${voice}`
  return clock ? `${o.clock}   ·   ${rest}` : rest
}

/** Home menu, at most 10 items. Labels stay the same on every market: a change rebuilds the page. */
export function homeMenu(o: HomeOptions): MenuItem[] {
  const tg = o.telegram
  const view = o.view ?? 'position'
  const order = Object.keys(VIEWS) as HomeView[]
  const next = order[(order.indexOf(view) + 1) % order.length]
  // Most used first: speak, switch view, look closer; then Telegram; then settings and help.
  const menu: MenuItem[] = [
    mi(MenuAction.Ask, '▶', view === 'odds' ? 'Ask or bet' : 'Ask or trade'),
    mi(MenuAction.View, '◈', `View: ${VIEWS[next]}`),
    view === 'odds' ? mi(MenuAction.Bets, '●', 'My paper bets') : mi(MenuAction.Details, 'ⓘ', 'Details'),
  ]
  if (view === 'position') menu.push(mi(MenuAction.ToggleChart, '↗', o.chart ? 'Hide chart' : 'Show chart'))
  if (tg.linked || tg.total) {
    menu.push(mi(MenuAction.Inbox, tg.inbox ? '●' : '○', tg.total ? `Inbox (${tg.total})` : 'Inbox'))
  }
  if (tg.linked)
    menu.push(mi(MenuAction.Digest, '≡', 'News digest'), mi(MenuAction.Share, '→', 'Share to Telegram'))
  else menu.push(mi(MenuAction.LinkTelegram, '→', 'Link Telegram'))
  menu.push(
    mi(MenuAction.Account, '◆', 'Trading account'),
    mi(MenuAction.Language, 'ⓐ', `Voice: ${VOICE_LANGUAGES[o.lang ?? 'en']}`),
    mi(MenuAction.ShowHints, '①', 'Help'),
  )
  return menu.slice(0, 10)
}

// ---- screens ----

export type HomeOptions = {
  chart: boolean
  closes?: number[]
  telegram: TelegramInfo
  /** Nothing opens by itself except trade proposals. */
  focus: boolean
  /** Local time, "23:05". */
  clock: string
  lang?: VoiceLanguage
  view?: HomeView
  /** "Tue 1 Dec" */
  date?: string
  /** Recent closes per coin, for the market list's sparklines. */
  closesOf?: (coin: string) => number[] | undefined
  /** Polymarket view: live odds and the selected row. */
  odds?: OddsResponse
  oddsSelected?: number
  /** Trust Wallet + Gram Wallet total, for Glance. */
  wallets?: WalletsResponse
}

export function homeLayout(state: AccountState, selected: number, opts: HomeOptions): Layout {
  if (opts.view === 'glance') return glanceLayout(state, selected, opts)
  if (opts.view === 'markets') return marketsLayout(state, selected, opts)
  if (opts.view === 'odds') return oddsLayout(opts.odds, opts.oddsSelected ?? 0, opts)
  const items = itemsOf(state)
  const coin = items[selected]?.coin ?? ''
  const right = `${opts.telegram.inbox ? `● ${opts.telegram.inbox}  ·  ` : ''}${pager(selected, items.length)}`
  const risk = riskLine(state.positions.find(p => p.coin === coin))
  const boxes: Box[] = [
    ...header(`${coin}-PERP · ${networkLabel(state)}`, right),
    // With a stop or target set, the card gets a second line and the hero gets shorter.
    marketHero(state, coin, { chart: opts.chart, closes: opts.closes, short: !!risk }),
    risk
      ? card(`${marketLine(state, coin)}\n${risk}`, { tall: true })
      : card(opts.chart ? statsLine(state, coin) : marketLine(state, coin)),
  ]
  boxes.push(footer(statusLine(opts)))
  return {
    name: 'home',
    boxes,
    menu: homeMenu(opts),
  }
}

/** The calm view: big clock, your account in one card, the market you follow. */
export function glanceLayout(state: AccountState, selected: number, opts: HomeOptions): Layout {
  const coin = itemsOf(state)[selected]?.coin ?? 'BTC'
  const quote = state.market.find(m => m.coin === coin)
  const unread = opts.telegram.inbox
  const n = state.positions.length
  const byPnl = [...state.positions].sort((a, b) => b.pnl - a.pnl)
  const mover = (p: Position) => `${TREND_GLYPH[trendOf(p.pnlPct)]}  ${p.coin}  ${fmtSigned(p.pnl)}`
  const lines = n
    ? [
        `◆  ${fmtUsd(state.accountValue, 0)}`,
        `PnL  ${fmtSigned(state.totalPnl)}`,
        mover(byPnl[0]),
        ...(n > 1 ? [mover(byPnl.at(-1)!)] : []),
        walletsLine(opts.wallets) ??
          `${n} position${n > 1 ? 's' : ''}${state.available !== undefined ? `  ·  ${fmtUsd(state.available, 0)} free` : ''}`,
      ]
    : [
        `◆  ${fmtUsd(state.accountValue, 0)}`,
        'No open position',
        'Say "long 0.1 ETH"',
        ...(walletsLine(opts.wallets) ? [walletsLine(opts.wallets)!] : []),
      ]
  return {
    name: 'glance',
    boxes: [
      ...header(
        opts.date ?? '',
        `${unread ? `● ${unread} new  ·  ` : ''}${networkLabel(state)}`,
        4,
        unread ? 250 : 156,
      ),
      {
        kind: 'image',
        id: 4,
        name: 'clock',
        x: 16,
        y: 46,
        w: 268,
        h: 112,
        spec: { type: 'clock', time: opts.clock },
      },
      {
        kind: 'text',
        id: 5,
        name: 'ticker',
        x: 16,
        y: 166,
        w: 268,
        h: 40,
        padding: 6,
        color: 3,
        content: quote
          ? `${TREND_GLYPH[trendOf(quote.changePct)]}  ${coin}  ${fmtPrice(quote.price)}   ${fmtPct(quote.changePct)}`
          : '',
      },
      {
        kind: 'text',
        id: 3,
        name: 'portfolio',
        x: 296,
        y: 46,
        w: 264,
        h: 160,
        padding: 10,
        color: 4,
        border: CARD_BORDER,
        content: lines.join('\n'),
      },
      footer(statusLine(opts, false)),
    ],
    menu: homeMenu(opts),
  }
}

/** "◇  Wallets  $1,749" when Trust Wallet / Gram Wallet balances are known. */
export function walletsLine(w?: WalletsResponse): string | undefined {
  if (w?.usd === undefined) return undefined
  return `◇  Wallets  ${fmtUsd(w.usd, 0)}${w.network === 'demo' ? '  demo' : ''}`
}

export const MARKET_ROWS = 3

/** Market list in the style of the G2 stocks widget: trend, name, sparkline, price and change. */
export function marketsLayout(state: AccountState, selected: number, opts: HomeOptions): Layout {
  const items = itemsOf(state)
  const start = Math.floor(selected / MARKET_ROWS) * MARKET_ROWS
  const pages = Math.max(1, Math.ceil(items.length / MARKET_ROWS))
  const boxes: Box[] = [
    ...header(
      `MARKETS  ·  ${networkLabel(state)}`,
      `${opts.telegram.inbox ? `● ${opts.telegram.inbox}  ·  ` : ''}${pages > 1 ? `${pager(start / MARKET_ROWS, pages)}  ·  ` : ''}${opts.clock}`,
      4,
    ),
  ]
  // Always three rows, so moving the selection only changes text and pixels (no page rebuild).
  for (let k = 0; k < MARKET_ROWS; k++) {
    const i = start + k
    const coin = items[i]?.coin
    const q = coin ? state.market.find(m => m.coin === coin) : undefined
    const p = coin ? state.positions.find(x => x.coin === coin) : undefined
    const price = p?.mark ?? q?.price ?? 0
    const change = q?.changePct ?? 0
    const trend = trendOf(change)
    const sel = i === selected
    const y = 44 + k * 68
    // Size is on the details page; the row keeps side and PnL so it fits one line.
    const sub = p ? `${p.size > 0 ? 'LONG' : 'SHORT'} ${fmtSigned(p.pnl)}` : (COIN_NAMES[coin ?? ''] ?? '')
    boxes.push(
      {
        kind: 'text',
        id: 3 + k,
        name: `name${k}`,
        x: 8,
        y,
        w: 168,
        h: 66,
        padding: 2,
        color: 4,
        content: coin ? `${sel ? '▶' : '   '} ${TREND_GLYPH[trend]}  ${coin}\n    ${short(sub, 14)}` : '',
      },
      {
        kind: 'image',
        id: 10 + k,
        name: `spark${k}`,
        x: 180,
        y: y + 6,
        w: 200,
        h: 52,
        spec: {
          type: 'spark',
          closes: coin ? (opts.closesOf?.(coin) ?? (q ? [price / (1 + change / 100), price] : [])) : [],
          trend,
          bright: sel,
        },
      },
      {
        kind: 'text',
        id: 6 + k,
        name: `price${k}`,
        x: 390,
        y,
        w: 178,
        h: 66,
        padding: 2,
        color: 4,
        content: coin ? `${fmtPrice(price)}\n${fmtPct(change)}` : '',
      },
    )
  }
  return { name: 'markets', boxes, menu: homeMenu(opts) }
}
