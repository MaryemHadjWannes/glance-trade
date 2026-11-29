// Polymarket, read-only: live odds from the public Gamma API (no key, no wallet) and the
// YES price history from the CLOB API. Bets placed from the glasses are paper bets (bets.ts).
//
//   GET https://gamma-api.polymarket.com/markets?closed=false&order=volume24hr&ascending=false
//   GET https://gamma-api.polymarket.com/public-search?q=bitcoin&events_status=active
//   GET https://gamma-api.polymarket.com/markets/{id}
//   GET https://clob.polymarket.com/prices-history?market={token}&interval=1d&fidelity=60
import type { OddsMarket } from '@hl-glance/shared'

export const GAMMA = 'https://gamma-api.polymarket.com'
export const CLOB = 'https://clob.polymarket.com'

type Fetch = typeof fetch

/** Odds source: live Polymarket, Hyperliquid outcome markets (outcomes.ts), or the offline demo. */
export interface OddsSource {
  readonly name: 'polymarket' | 'hyperliquid' | 'demo'
  /** Most traded open yes/no markets, or the best matches for a search. */
  list(query?: string): Promise<OddsMarket[]>
  get(id: string): Promise<OddsMarket | undefined>
  /** YES price over the last 24 h, oldest first. */
  history(market: OddsMarket): Promise<number[]>
}

/** Gamma returns arrays as JSON strings: "[\"Yes\", \"No\"]". */
function jsonArray(v: unknown): unknown[] {
  if (Array.isArray(v)) return v
  if (typeof v !== 'string') return []
  try {
    const a = JSON.parse(v) as unknown
    return Array.isArray(a) ? a : []
  } catch {
    return []
  }
}

const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN)

/** A Gamma market as OddsMarket; undefined for closed, settled or non yes/no markets. */
export function parseMarket(raw: Record<string, unknown>): OddsMarket | undefined {
  const outcomes = jsonArray(raw.outcomes).map(o => String(o).toLowerCase())
  const prices = jsonArray(raw.outcomePrices).map(num)
  if (outcomes[0] !== 'yes' || outcomes[1] !== 'no') return undefined
  if (raw.closed === true || raw.active === false) return undefined
  const yes = prices[0]
  // Nearly settled markets (99.9 % YES) are the most traded but say nothing at a glance.
  if (!(yes >= 0.03 && yes <= 0.97)) return undefined
  const question = typeof raw.question === 'string' ? raw.question.trim() : ''
  if (!question || raw.id === undefined) return undefined
  const change = num(raw.oneDayPriceChange)
  const volume = num(raw.volume24hr)
  const token = jsonArray(raw.clobTokenIds)[0]
  return {
    id: String(raw.id),
    question,
    yes,
    ...(Number.isFinite(change) && { change24h: change }),
    ...(Number.isFinite(volume) && { volume24h: volume }),
    ...(typeof raw.endDate === 'string' && { endDate: raw.endDate }),
    ...(typeof raw.slug === 'string' && { slug: raw.slug }),
    ...(typeof token === 'string' && token && { token }),
  }
}

/** Coin tickers said by voice become the words Polymarket questions use. */
const SEARCH_WORDS: Record<string, string> = {
  btc: 'bitcoin',
  eth: 'ethereum',
  sol: 'solana',
  hype: 'hyperliquid',
  doge: 'dogecoin',
  fed: 'fed rates',
}

export function searchText(query: string): string {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map(w => SEARCH_WORDS[w] ?? w)
    .join(' ')
    .slice(0, 80)
}

/** A trading app: crypto questions come first, then the rest by 24 h volume. */
const CRYPTO =
  /\b(bitcoin|btc|ethereum|eth|solana|sol|crypto|hyperliquid|hype|xrp|doge|dogecoin|stablecoin|etf|coinbase|binance|microstrategy|fed|rates?)\b/i

export function rank(markets: OddsMarket[], limit: number): OddsMarket[] {
  const score = (m: OddsMarket) => (CRYPTO.test(m.question) ? 1 : 0)
  return [...markets]
    .sort((a, b) => score(b) - score(a) || (b.volume24h ?? 0) - (a.volume24h ?? 0))
    .slice(0, limit)
}

export function createPolymarket(f: Fetch = fetch, limit = 6): OddsSource {
  const getJson = async (url: string): Promise<unknown> => {
    const res = await f(url, {
      headers: { accept: 'application/json', 'user-agent': 'hyperliquid-glance' },
    })
    if (!res.ok) throw new Error(`Polymarket ${res.status}`)
    return res.json()
  }
  const parseAll = (raws: unknown[]): OddsMarket[] =>
    raws
      .map(r => (r && typeof r === 'object' ? parseMarket(r as Record<string, unknown>) : undefined))
      .filter((m): m is OddsMarket => !!m)
  const pick = (raws: unknown[]) => rank(parseAll(raws), limit)
  return {
    name: 'polymarket',
    async list(query) {
      if (!query?.trim()) {
        const raws = await getJson(`${GAMMA}/markets?closed=false&order=volume24hr&ascending=false&limit=200`)
        return pick(Array.isArray(raws) ? raws : [])
      }
      const q = encodeURIComponent(searchText(query))
      const res = (await getJson(`${GAMMA}/public-search?q=${q}&events_status=active&limit_per_type=10`)) as {
        events?: { markets?: unknown[] }[]
      }
      return pick((res.events ?? []).flatMap(e => e.markets ?? []))
    },
    async get(id) {
      if (!/^\d{1,12}$/.test(id)) return undefined
      const raw = await getJson(`${GAMMA}/markets/${id}`)
      return raw && typeof raw === 'object' ? parseMarket(raw as Record<string, unknown>) : undefined
    },
    async history(market) {
      if (!market.token || !/^\d{1,100}$/.test(market.token)) return []
      const res = (await getJson(
        `${CLOB}/prices-history?market=${market.token}&interval=1d&fidelity=60`,
      )) as {
        history?: { t: number; p: number }[]
      }
      return (res.history ?? []).map(h => h.p).filter(p => Number.isFinite(p))
    },
  }
}

/** Offline demo markets (MOCK=1): the YES prices drift slowly so the screen looks live. */
export function createDemoOdds(now: () => number = Date.now): OddsSource {
  const base: (OddsMarket & { drift: number })[] = [
    {
      id: '900001',
      question: 'Bitcoin above $100k on Dec 31?',
      yes: 0.62,
      drift: 0.04,
      volume24h: 2_400_000,
    },
    {
      id: '900002',
      question: 'Ethereum above $4,000 on Dec 31?',
      yes: 0.41,
      drift: 0.05,
      volume24h: 1_100_000,
    },
    { id: '900003', question: 'Fed cuts rates in December?', yes: 0.78, drift: 0.02, volume24h: 3_900_000 },
    { id: '900004', question: 'Solana above $200 on Dec 31?', yes: 0.33, drift: 0.03, volume24h: 640_000 },
    {
      id: '900005',
      question: 'Hyperliquid volume record in December?',
      yes: 0.55,
      drift: 0.06,
      volume24h: 280_000,
    },
  ]
  // Two slow waves (about 30 h and 9 h) look like a market drifting, not a sine.
  const at = (m: (typeof base)[number], t: number) => {
    const h = t / 3_600_000 + Number(m.id)
    const move = m.drift * (Math.sin(h / 4.8) + 0.35 * Math.sin(h / 1.4 + 1))
    return Math.min(0.97, Math.max(0.03, m.yes + move))
  }
  const live = (m: (typeof base)[number]): OddsMarket => {
    const t = now()
    const yes = at(m, t)
    return {
      id: m.id,
      question: m.question,
      yes,
      change24h: yes - at(m, t - 86_400_000),
      volume24h: m.volume24h,
      endDate: '2026-12-31T23:59:00Z',
    }
  }
  return {
    name: 'demo',
    async list(query) {
      const words = query
        ? searchText(query)
            .split(' ')
            .filter(w => w.length > 2)
        : []
      const hits = base.filter(m => words.every(w => m.question.toLowerCase().includes(w)))
      return (words.length ? hits : base).map(live)
    },
    async get(id) {
      const m = base.find(x => x.id === id)
      return m && live(m)
    },
    async history(market) {
      const m = base.find(x => x.id === market.id)
      if (!m) return []
      const t = now()
      return Array.from({ length: 25 }, (_, i) => at(m, t - (24 - i) * 3_600_000))
    },
  }
}
