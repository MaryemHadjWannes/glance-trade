// Voice command → Intent.
//
// Rule-based on purpose: short fixed phrases are faster to say, predictable to
// confirm, and no model ever decides a trade.
//
//   "close half my eth"        → close ETH 50 %
//   "close" / "flat"           → close the selected market 100 %
//   "take profit 30% on sol"   → close SOL 30 %
//   "long 0.1 eth"             → open long 0.1 ETH
//   "short 200 dollars of sol" → open short $200 of SOL
//   "buy eth"                  → open long ETH, default size
//   "stop at breakeven"        → stop-loss at the entry price
//   "stop 3,300 target 3,600"  → stop-loss and take-profit triggers
//   "remove stop"              → clear both triggers
//   "share eth"                → post a picture of the position to Telegram
import { parseQuestion } from './answer'
import type { Intent } from '@hl-glance/shared'

/** Spoken names → Hyperliquid perp symbols. Includes common Whisper mishearings. */
const COIN_ALIASES: Record<string, string> = {
  eth: 'ETH',
  ether: 'ETH',
  ethereum: 'ETH',
  'e t h': 'ETH',
  btc: 'BTC',
  bitcoin: 'BTC',
  'b t c': 'BTC',
  sol: 'SOL',
  solana: 'SOL',
  soul: 'SOL',
  hype: 'HYPE',
  doge: 'DOGE',
  dogecoin: 'DOGE',
  xrp: 'XRP',
  ripple: 'XRP',
  sui: 'SUI',
  avax: 'AVAX',
  avalanche: 'AVAX',
  chainlink: 'LINK',
  bnb: 'BNB',
  arbitrum: 'ARB',
}
const ALIASES_LONGEST_FIRST = Object.keys(COIN_ALIASES).sort((a, b) => b.length - a.length)

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twenty: 20,
  fifty: 50,
  hundred: 100,
}

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/(\d),(\d{3})(?!\d)/g, '$1$2') // "3,300" → "3300"
    .replace(/[,!?]/g, ' ')
    .replace(/\.(?!\d)/g, ' ') // keep decimal points, drop sentence dots
    .replace(/\s+/g, ' ')
    .trim()
}

function findCoin(t: string): string | undefined {
  const hit = ALIASES_LONGEST_FIRST.find(alias => new RegExp(`(^|\\s)${alias}(\\s|$)`).test(t))
  return hit ? COIN_ALIASES[hit] : undefined
}

function findFraction(t: string): number {
  if (/\b(half|fifty percent)\b|50 ?%/.test(t)) return 0.5
  if (/\b(quarter|twenty five percent)\b|25 ?%/.test(t)) return 0.25
  if (/\bthird\b/.test(t)) return 1 / 3
  const pct = t.match(/(\d+(?:\.\d+)?) ?(%|percent)/)
  if (pct) return Math.min(Math.max(Number(pct[1]) / 100, 0), 1)
  return 1
}

function findNumber(t: string): number | undefined {
  const digits = t.match(/(\d+(?:\.\d+)?)/)
  if (digits) return Number(digits[1])
  const word = t.split(' ').find(w => w in WORD_NUMBERS)
  return word ? WORD_NUMBERS[word] : undefined
}

const ODDS_WORDS = /\b(odds|polymarket|prediction markets?|predictions?|chances?|probability|probabilities)\b/
const ODDS_FILLER =
  /\b(what|whats|what's|are|is|the|odds|of|on|for|that|will|polymarket|prediction|predictions|markets?|chances?|probability|probabilities|show|me|give|latest|current|today|now|a|an|my|in)\b/g
const BET_FILLER =
  /\$|\b(bet|wager|stake|put|yes|no|dollars?|usd|bucks|on|that|the|it|a|i|want|to|of|for|please)\b/g

/** Words left once the command words are gone: a search for Polymarket. */
function rest(t: string, filler: RegExp): string {
  return t.replace(filler, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
}

function parseBet(t: string): Extract<Intent, { kind: 'bet' }> | undefined {
  if (!/\b(bet|wager|stake)\b/.test(t)) return undefined
  const side = /\byes\b/.test(t) ? 'yes' : /\bno\b/.test(t) ? 'no' : undefined
  // The first number is the amount; later ones belong to the market ("bitcoin 150k").
  const n = t.match(/(\d+(?:\.\d+)?)/)
  const query = rest(n ? t.replace(n[1], ' ') : t, BET_FILLER)
  return {
    kind: 'bet',
    ...(side && { side }),
    ...(n && { usd: Number(n[1]) }),
    ...(query && { query }),
  }
}

const PRICE = '(\\d+(?:\\.\\d+)?)'

/** Stop-loss / take-profit phrases, or undefined if the text is not about triggers. */
function findProtection(t: string, coin: string | undefined): Intent | undefined {
  if (/\b(remove|cancel|clear|delete|no)\b.*\b(stops?|targets?|tp|sl|triggers?)\b/.test(t)) {
    return { kind: 'protect', ...(coin && { coin }), clear: true }
  }
  const out: Extract<Intent, { kind: 'protect' }> = { kind: 'protect', ...(coin && { coin }) }
  if (/\bbreak ?even\b/.test(t)) out.sl = 'breakeven'
  else {
    const sl = t.match(new RegExp(`\\b(?:stop(?: loss)?|sl)\\s+(?:at\\s+|to\\s+)?${PRICE}`))
    if (sl) out.sl = Number(sl[1])
  }
  const tp = t.match(
    new RegExp(`\\b(take profit|tp|target)\\s+(at\\s+|to\\s+)?${PRICE}(?!\\s?(?:%|percent))`),
  )
  // "take profit 30%" stays a partial close; a price needs "at", "tp"/"target", or a value above 100.
  if (tp && (tp[2] || tp[1] !== 'take profit' || Number(tp[3]) > 100)) out.tp = Number(tp[3])
  return out.sl !== undefined || out.tp !== undefined ? out : undefined
}

export function parseIntent(text: string): Intent {
  const t = normalize(text)
  if (!t) return { kind: 'unknown', text }
  const coin = findCoin(t)

  if (/\b(news|headlines?)\b/.test(t)) return { kind: 'news', ...(coin && { coin }) }

  // Polymarket: "bet 10 dollars on yes", "odds bitcoin 150k".
  const bet = parseBet(t)
  if (bet) return bet
  if (ODDS_WORDS.test(t)) {
    const query = rest(t, ODDS_FILLER)
    return { kind: 'odds', ...(query && { query }) }
  }

  const question = parseQuestion(t, coin)
  if (question) return question

  if (/\b(share|post|screenshot)\b/.test(t) && !/\b(long|short|buy|sell|close)\b/.test(t)) {
    return { kind: 'share', ...(coin && { coin }) }
  }
  const protect = findProtection(t, coin)
  if (protect) return protect

  if (/\b(close|exit|flat|flatten|take profit|cut)\b/.test(t)) {
    return { kind: 'close', coin, fraction: findFraction(t) }
  }

  const side = /\b(long|buy)\b/.test(t) ? 'long' : /\b(short|sell)\b/.test(t) ? 'short' : undefined
  if (side) {
    const n = findNumber(t)
    if (n === undefined) return { kind: 'open', side, coin }
    const isUsd = /\$|\b(dollars?|usd|bucks)\b/.test(t)
    return isUsd ? { kind: 'open', side, coin, usd: n } : { kind: 'open', side, coin, size: n }
  }

  return { kind: 'unknown', text }
}
