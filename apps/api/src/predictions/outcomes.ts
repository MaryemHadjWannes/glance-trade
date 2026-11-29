// Hyperliquid outcome markets (HIP-4), read-only: native YES/NO prediction markets priced
// 0–1, on the same public info API as the rest of the app (no key, no wallet). Live on
// mainnet since May 2026 and on testnet. Bets placed from the glasses stay paper bets (bets.ts).
//
//   POST {api}/info {"type":"outcomeMeta"}   markets: outcome id, name, description, sides
//   POST {api}/info {"type":"allMids"}       mids, with "#<10 × outcome + side>" for outcomes
//   POST {api}/info {"type":"candleSnapshot", "req": {"coin": "#<enc>", ...}}   24 h history
//
// Recurring markets describe themselves in `description`, as key:value pairs:
//   class:priceBinary|underlying:BTC|expiry:20261124-0600|targetPrice:80930|period:1d
//   perp:BTC|priceDescription:…|threshold:79000|time:20261124-0800      (deployer template)
import type { OddsMarket } from '@hl-glance/shared'
import type { OddsSource } from './polymarket'

export const HL_INFO = {
  mainnet: 'https://api.hyperliquid.xyz/info',
  testnet: 'https://api.hyperliquid-testnet.xyz/info',
} as const

/** Outcome ids are prefixed so they never collide with Polymarket ids in saved bets. */
export const OUTCOME_ID = /^h\d{1,10}$/

/** The coin of one side: YES is side 0, NO side 1. */
export const sideCoin = (outcome: number, side: 0 | 1) => `#${10 * outcome + side}`

type Fetch = typeof fetch

type RawOutcome = { outcome?: unknown; name?: unknown; description?: unknown }
type RawQuestion = { name?: unknown; namedOutcomes?: unknown }
export type OutcomeMeta = { outcomes?: RawOutcome[]; questions?: RawQuestion[] }

/** "a:1|b:2" → { a: '1', b: '2' } */
export function fields(description: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of description.split('|')) {
    const i = part.indexOf(':')
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim()
  }
  return out
}

/** "20261124-0600" (UTC) → ISO time, or undefined. */
export function expiryIso(v: string | undefined): string | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(v ?? '')
  if (!m) return undefined
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function price(v: string): string {
  const n = Number(v)
  if (!Number.isFinite(n)) return v
  return n >= 1000 ? Math.round(n).toLocaleString('en-US') : String(n)
}

/** Short enough for two lines on the glasses: "BTC above $80,930 · Nov 24 06:00 UTC?" */
function priceQuestion(coin: string, target: string, iso: string | undefined): string {
  const when = iso
    ? ` · ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))} ${iso.slice(11, 16)} UTC`
    : ''
  return `${coin} above $${price(target)}${when}?`
}

const human = (name: unknown): name is string =>
  typeof name === 'string' && !!name.trim() && name !== 'Recurring' && !name.startsWith('template:')

/** Outcome as question text and expiry; undefined when it cannot be put in words. */
export function describe(
  o: RawOutcome,
  questionOf?: string,
): { question: string; endDate?: string } | undefined {
  const f = fields(typeof o.description === 'string' ? o.description : '')
  if (f.class === 'priceBinary' && f.underlying && f.targetPrice) {
    const endDate = expiryIso(f.expiry)
    return { question: priceQuestion(f.underlying, f.targetPrice, endDate), ...(endDate && { endDate }) }
  }
  if (f.perp && f.threshold) {
    const endDate = expiryIso(f.time)
    return { question: priceQuestion(f.perp, f.threshold, endDate), ...(endDate && { endDate }) }
  }
  const endDate = expiryIso(f.expiry ?? f.time)
  // Multi-answer questions: "Fed decision in December: Cut 25 bps".
  if (questionOf && human(o.name)) {
    return { question: `${questionOf}: ${o.name.trim()}`, ...(endDate && { endDate }) }
  }
  if (human(o.name)) return { question: o.name.trim(), ...(endDate && { endDate }) }
  return undefined
}

/** Outcome markets with a live YES price, soonest first. Settled and expired ones are left out. */
export function parseOutcomes(meta: OutcomeMeta, mids: Record<string, string>, now: number): OddsMarket[] {
  const questionOf = new Map<number, string>()
  for (const q of meta.questions ?? []) {
    if (!human(q.name) || !Array.isArray(q.namedOutcomes)) continue
    for (const id of q.namedOutcomes) if (typeof id === 'number') questionOf.set(id, q.name.trim())
  }
  const all: OddsMarket[] = []
  for (const o of meta.outcomes ?? []) {
    if (typeof o.outcome !== 'number' || !Number.isInteger(o.outcome) || o.outcome < 0) continue
    const d = describe(o, questionOf.get(o.outcome))
    if (!d) continue
    if (d.endDate && Date.parse(d.endDate) <= now) continue
    // YES mid, or 1 − NO mid: the two books mirror each other around 1.
    const yesMid = Number(mids[sideCoin(o.outcome, 0)])
    const noMid = Number(mids[sideCoin(o.outcome, 1)])
    const yes =
      Number.isFinite(yesMid) && yesMid > 0 ? yesMid : Number.isFinite(noMid) && noMid > 0 ? 1 - noMid : NaN
    if (!(yes > 0 && yes < 1)) continue
    all.push({ id: `h${o.outcome}`, question: d.question, yes, ...(d.endDate && { endDate: d.endDate }) })
  }
  // Nearly settled markets say nothing at a glance; keep them only if nothing else is open.
  const open = all.filter(m => m.yes >= 0.03 && m.yes <= 0.97)
  const list = open.length ? open : all
  return list.sort(
    (a, b) => (a.endDate ? Date.parse(a.endDate) : Infinity) - (b.endDate ? Date.parse(b.endDate) : Infinity),
  )
}

/** Spoken coin names match the tickers the questions use. */
const ALIASES: Record<string, string> = {
  bitcoin: 'btc',
  ethereum: 'eth',
  ether: 'eth',
  solana: 'sol',
  hyperliquid: 'hype',
  dogecoin: 'doge',
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map(w => ALIASES[w] ?? w)

export function matches(question: string, query: string): boolean {
  const have = new Set(words(question))
  const want = words(query).filter(w => w.length > 2 || /^\d/.test(w))
  return want.length > 0 && want.every(w => have.has(w) || [...have].some(h => h.startsWith(w)))
}

export function createHyperliquidOutcomes(
  f: Fetch = fetch,
  opts: { network?: 'mainnet' | 'testnet'; limit?: number; now?: () => number } = {},
): OddsSource {
  const url = HL_INFO[opts.network ?? 'mainnet']
  const limit = opts.limit ?? 6
  const now = opts.now ?? Date.now
  const post = async <T>(body: unknown): Promise<T> => {
    const res = await f(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`Hyperliquid outcomes ${res.status}`)
    return res.json() as Promise<T>
  }
  const all = async () => {
    const [meta, mids] = await Promise.all([
      post<OutcomeMeta>({ type: 'outcomeMeta' }),
      post<Record<string, string>>({ type: 'allMids' }),
    ])
    return parseOutcomes(meta ?? {}, mids ?? {}, now())
  }
  return {
    name: 'hyperliquid',
    async list(query) {
      const markets = await all()
      const hits = query?.trim() ? markets.filter(m => matches(m.question, query)) : markets
      return hits.slice(0, limit)
    },
    async get(id) {
      if (!OUTCOME_ID.test(id)) return undefined
      return (await all()).find(m => m.id === id)
    },
    async history(market) {
      if (!OUTCOME_ID.test(market.id)) return []
      const t = now()
      const candles = await post<{ c?: string }[]>({
        type: 'candleSnapshot',
        req: {
          coin: sideCoin(Number(market.id.slice(1)), 0),
          interval: '1h',
          startTime: t - 86_400_000,
          endTime: t,
        },
      })
      return (Array.isArray(candles) ? candles : []).map(c => Number(c.c)).filter(p => p > 0 && p < 1)
    },
  }
}

/** Polymarket where it can be reached, Hyperliquid outcomes where it cannot. */
export function createAutoOdds(primary: OddsSource, fallback: OddsSource, retryMs = 5 * 60_000): OddsSource {
  let failedAt = -Infinity
  let used: OddsSource['name'] = primary.name
  const bySource = (id: string) => (OUTCOME_ID.test(id) ? fallback : primary)
  return {
    get name() {
      return used
    },
    async list(query) {
      if (Date.now() - failedAt > retryMs) {
        try {
          const markets = await primary.list(query)
          used = primary.name
          return markets
        } catch (err) {
          failedAt = Date.now()
          console.warn(
            `${primary.name} unreachable, using ${fallback.name}:`,
            err instanceof Error ? err.message : err,
          )
        }
      }
      used = fallback.name
      return fallback.list(query)
    },
    get: id => bySource(id).get(id),
    history: m => bySource(m.id).history(m),
  }
}
