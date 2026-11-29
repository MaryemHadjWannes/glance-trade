// Parses Telegram messages into commands. Rule-based on purpose: commands never go to an AI
// model. Only reply drafts use one, and only in a chat that turned them on with /ai on.

export type Command =
  | { type: 'start'; code?: string }
  | { type: 'propose'; text: string }
  | { type: 'alert'; coin: string; above: boolean; price: number }
  | { type: 'alerts' }
  | { type: 'clear' }
  | { type: 'status' }
  | { type: 'help' }
  | { type: 'forward'; text: string }
  | { type: 'watch'; channel: string }
  | { type: 'unwatch'; channel: string }
  | { type: 'channels' }
  | { type: 'digest' }
  | { type: 'news' }
  | { type: 'filter'; mode: 'all' | 'coins' }
  | { type: 'ai'; on: boolean }
  /** Plain chat text: shown on the glasses (and kept for the digest). */
  | { type: 'chat'; text: string }
  | { type: 'ignore' }

const COIN = /^[A-Za-z0-9]{1,12}$/
const ABOVE = new Set(['>', '>=', 'above', 'over', 'up'])
const BELOW = new Set(['<', '<=', 'below', 'under', 'down'])

export const HELP = [
  'Glance Trade: your trades on Even G2 glasses (testnet).',
  '',
  '/propose close half ETH: ask the glasses wearer to approve a trade',
  '/alert ETH > 3400: price alert to this chat and the glasses',
  '/alerts: list alerts · /clear: remove all alerts',
  '/status: positions and account value',
  '/digest: what this chat and your channels said in the last 6 hours',
  '/news: suggested crypto news channels, one tap to watch',
  '/watch @channel: add any public channel to the digest',
  '/unwatch @channel · /channels: list watched channels',
  '/filter coins: only messages naming your coins reach the glasses · /filter all',
  '/ai on: AI drafts a reply to each message, sent with one tap on the glasses · /ai off',
  'Forward a post here to show it on the glasses. Replies spoken on the glasses come back here.',
].join('\n')

/** Coins every trader cares about, on top of their positions and alerts. */
export const MAJORS = ['BTC', 'ETH', 'SOL']

/** Which of `coins` a message names: "ETH", "eth", "$ETH", "#eth" (whole words only). */
export function coinsIn(text: string, coins: string[]): string[] {
  const words = new Set(
    text
      .toUpperCase()
      .split(/[^A-Z0-9]+/)
      .filter(Boolean),
  )
  return [...new Set(coins.map(c => c.toUpperCase()))].filter(c => words.has(c))
}

/** "@MyChannel", "t.me/MyChannel", "MyChannel" → "mychannel"; numeric ids are kept. */
export function channelKey(raw: string): string | undefined {
  const t = raw
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/^t\.me\//i, '')
    .replace(/^@/, '')
  if (/^-?\d{5,20}$/.test(t)) return t
  return /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(t) ? t.toLowerCase() : undefined
}

/** "1,234.5" or "3.4k" → number. */
function parsePrice(raw: string): number | undefined {
  const m = /^\$?([0-9][0-9,]*(?:\.[0-9]+)?)(k)?$/i.exec(raw)
  if (!m) return undefined
  const n = Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

function parseAlert(args: string): Command {
  // "ETH > 3400", "eth above 3,400", "ETH>3400"
  const parts = args
    .replace(/([<>]=?)/g, ' $1 ')
    .trim()
    .split(/\s+/)
  if (parts.length !== 3) return { type: 'help' }
  const [coin, op, raw] = parts
  const price = parsePrice(raw)
  const dir = op.toLowerCase()
  if (!COIN.test(coin) || price === undefined || (!ABOVE.has(dir) && !BELOW.has(dir))) return { type: 'help' }
  return { type: 'alert', coin: coin.toUpperCase(), above: ABOVE.has(dir), price }
}

export function parseCommand(text: string | undefined, forwarded = false): Command {
  const t = (text ?? '').trim()
  if (!t) return { type: 'ignore' }
  if (forwarded) return { type: 'forward', text: t }
  if (!t.startsWith('/')) return { type: 'chat', text: t }

  // "/propose@GlanceTradeBot close half" → name "propose", args "close half"
  const m = /^\/([a-z]+)(?:@\w+)?\s*([\s\S]*)$/i.exec(t)
  if (!m) return { type: 'ignore' }
  const [, name, rawArgs] = m
  const args = rawArgs.trim()

  switch (name.toLowerCase()) {
    case 'start':
      return { type: 'start', code: /^\d{4,8}$/.test(args) ? args : undefined }
    case 'propose':
      return args ? { type: 'propose', text: args.slice(0, 120) } : { type: 'help' }
    case 'alert':
      return parseAlert(args)
    case 'alerts':
      return { type: 'alerts' }
    case 'clear':
      return { type: 'clear' }
    case 'status':
      return { type: 'status' }
    case 'digest':
      return { type: 'digest' }
    case 'news':
      return { type: 'news' }
    case 'channels':
      return { type: 'channels' }
    case 'watch':
    case 'unwatch': {
      const channel = channelKey(args)
      if (!channel) return { type: 'help' }
      return { type: name.toLowerCase() as 'watch' | 'unwatch', channel }
    }
    case 'filter': {
      const mode = args.toLowerCase()
      return mode === 'all' || mode === 'coins' ? { type: 'filter', mode } : { type: 'help' }
    }
    case 'ai': {
      const mode = args.toLowerCase()
      return mode === 'on' || mode === 'off' ? { type: 'ai', on: mode === 'on' } : { type: 'help' }
    }
    default:
      return { type: 'help' }
  }
}
