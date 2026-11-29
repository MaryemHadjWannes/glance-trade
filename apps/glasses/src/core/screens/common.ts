// Screen layouts for the 576 × 288 glasses display, in the native Even G2 style:
// a dim header line, one dot-matrix number, one thin rounded card, a dim hint line.
//
// One thing per glance. Black is see-through on G2, so every lit pixel covers the
// wearer's view: a few words and one big number. The rest is on demand (swipe for
// the next market, the contextual menu for everything else).
//
//   header  y 0–38      context (dim) · counter or timer (dim)
//   hero    y 40–176    dot-matrix number (image, 288 wide, centred)
//   card    y 184–240   one or two lines in a rounded border
//   footer  y 250–288   gesture hints, dim
//
// Shared building blocks: menu ids, views, header / footer / card boxes, text helpers.
import type { AccountState, Position } from '@hl-glance/shared'
import type { Brightness, Layout, MenuItem, TextBox, Trend } from '../../display/layout'

export type Item = { coin: string; hasPosition: boolean }

/** Contextual-menu action ids (stable, non-zero). */
export const MenuAction = {
  ToggleChart: 1,
  Account: 2,
  Refresh: 3,
  ShowHints: 4,
  Markets: 5,
  Cancel: 6,
  Inbox: 7,
  LinkTelegram: 8,
  Digest: 9,
  Reply: 10,
  Share: 11,
  Focus: 12,
  Details: 13,
  Fills: 14,
  Language: 15,
  Ask: 16,
  View: 17,
  Words: 18,
  Wallets: 19,
  Bets: 20,
} as const

/** Home has three views: a calm dashboard, a market list, and one market in full. */
export const VIEWS = { glance: 'Glance', markets: 'Markets', odds: 'Odds', position: 'Position' } as const

export type HomeView = keyof typeof VIEWS

/** Voice languages: speech-to-text is told which one to expect. English is the default. */
export const VOICE_LANGUAGES = { en: 'English', fr: 'French' } as const

export type VoiceLanguage = keyof typeof VOICE_LANGUAGES

/** What the menu needs to know about Telegram. */
/** `inbox`: unread items; `total`: everything still in the inbox. */
export type TelegramInfo = {
  enabled: boolean
  linked: boolean
  chatTitle?: string
  inbox: number
  total?: number
}

/** Positions first, then watchlist markets without a position. */
export function itemsOf(state: AccountState): Item[] {
  const items: Item[] = state.positions.map(p => ({ coin: p.coin, hasPosition: true }))
  for (const q of state.market) {
    if (!items.some(i => i.coin === q.coin)) items.push({ coin: q.coin, hasPosition: false })
  }
  return items
}

// ---- building blocks ----

export const HERO = { x: 144, y: 40, w: 288, h: 136 } as const

export const HERO_SHORT = { x: 144, y: 40, w: 288, h: 124 } as const

export const CARD_BORDER = { width: 1, color: 9, radius: 8 } as const

/** The left header box captures input on every screen (one capture box per page). */
/** `rightW`: width of the right part, for a longer status ("● 2 new · DEMO"). */
export function header(left: string, right = '', leftColor: Brightness = 2, rightW = 156): TextBox[] {
  return [
    {
      kind: 'text',
      id: 1,
      name: 'hdrL',
      x: 0,
      y: 0,
      w: 576 - rightW,
      h: 38,
      padding: 5,
      color: leftColor,
      content: left,
      capture: true,
    },
    {
      kind: 'text',
      id: 2,
      name: 'hdrR',
      x: 576 - rightW,
      y: 0,
      w: rightW,
      h: 38,
      padding: 5,
      color: 2,
      content: right,
    },
  ]
}

export function footer(text: string, color: Brightness = 2): TextBox {
  return {
    kind: 'text',
    id: 9,
    name: 'footer',
    x: 0,
    y: 250,
    w: 576,
    h: 38,
    padding: 5,
    color,
    content: text,
  }
}

/** Thin rounded card. One line: h 56. Two lines: tall = true. */
export function card(
  content: string,
  opts: { tall?: boolean; color?: Brightness; id?: number; y?: number } = {},
): TextBox {
  const tall = opts.tall ?? false
  return {
    kind: 'text',
    id: opts.id ?? 3,
    name: 'card',
    x: 16,
    y: opts.y ?? (tall ? 170 : 184),
    w: 544,
    h: tall ? 76 : 56,
    padding: 8,
    border: CARD_BORDER,
    color: opts.color ?? 4,
    content,
  }
}

/** Approximate centring for the proportional firmware font (~9.5 px per char). */
export function center(text: string, width = 576): string {
  const pad = Math.max(0, Math.floor((width / 9.5 - text.length) / 2))
  return ' '.repeat(pad) + text
}

/** Puts `right` at the end of a line of roughly `chars` characters. */
export function spread(left: string, right: string, chars = 54): string {
  return left + ' '.repeat(Math.max(2, chars - left.length - right.length)) + right
}

export const networkLabel = (s: AccountState) =>
  ({ mock: 'DEMO', paper: 'PAPER', testnet: 'TESTNET' })[s.network]

export const sideLabel = (p: Position) => `${p.size > 0 ? 'LONG' : 'SHORT'} ${Math.abs(p.size)}`

/** Page dots: ◆ where you are, ◇ the others. Long lists get 5 dots, filled in proportion. */
export function pager(i: number, n: number): string {
  if (n <= 1) return ''
  const slots = Math.min(n, 5)
  const at = n <= 5 ? i : Math.min(slots - 1, Math.floor((i / (n - 1)) * (slots - 1) + 0.5))
  return Array.from({ length: slots }, (_, k) => (k === at ? '◆' : '◇')).join(' ')
}

/** Moves under half a percent read as stable, like the G2 stocks widget. */
export const trendOf = (changePct: number): Trend =>
  changePct >= 0.5 ? 'up' : changePct <= -0.5 ? 'down' : 'flat'

export const TREND_GLYPH: Record<Trend, string> = { up: '↗', flat: '→', down: '↘' }

export const COIN_NAMES: Record<string, string> = {
  BTC: 'Bitcoin',
  ETH: 'Ethereum',
  SOL: 'Solana',
  HYPE: 'Hyperliquid',
  DOGE: 'Dogecoin',
  XRP: 'Ripple',
  SUI: 'Sui',
  AVAX: 'Avalanche',
  LINK: 'Chainlink',
  BNB: 'BNB',
  ARB: 'Arbitrum',
}

/** Telegram text for the display: no emoji (not in the G2 font), no links, one line. */
export const glassText = (t: string) =>
  t
    // The G2 font has no Arabic letters: say so instead of showing blanks.
    .replace(/[\u0600-\u06FF][\u0600-\u06FF\s،؟]*/g, '[Arabic] ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, '')
    .replace(/\s+/g, ' ')
    .trim()

/** Cuts with an ellipsis so the reader sees the text was shortened. */
export const short = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t)

export function ago(ms: number): string {
  const m = Math.floor(ms / 60_000)
  return m < 1 ? 'now' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h`
}

/** "62%" for a 0.62 YES price. */
export const pctOf = (p: number) => `${Math.round(p * 100)}%`

/** "+3 pts" for a 0.03 move of the YES price. */
export const pts = (d: number) => `${d >= 0 ? '+' : '-'}${Math.abs(Math.round(d * 100))} pts`

/** Question on two lines of about `width` characters, the second cut with "…". */
export function twoLines(text: string, width: number): string {
  const words = text.split(' ')
  let first = ''
  while (words.length && (first + ' ' + words[0]).trim().length <= width)
    first = `${first} ${words.shift()}`.trim()
  const rest = words.join(' ')
  return rest ? `${first}\n    ${short(rest, width - 2)}` : first
}

/** 0.42, 150, 1,204: wallet amounts without trailing zeros. */
export function fmtAmount(n: number): string {
  return n >= 1000
    ? Math.round(n).toLocaleString('en-US')
    : String(n >= 100 ? Math.round(n) : Number(n.toPrecision(3)))
}

/** Menu label with an icon from the G2 font (tested glyphs only). */
export const mi = (id: number, icon: string, name: string): MenuItem => ({ id, name: `${icon}  ${name}` })

export function loadingLayout(message = 'Connecting…'): Layout {
  return {
    name: 'loading',
    boxes: [
      ...header('GLANCE TRADE'),
      { kind: 'image', id: 4, name: 'logo', ...HERO, spec: { type: 'logo', label: 'FOR EVEN G2' } },
      card(center('Your positions at a glance · voice · Telegram', 544), { color: 2 }),
      footer(center(message), 3),
    ],
    menu: [mi(MenuAction.Refresh, '◇', 'Retry')],
  }
}
