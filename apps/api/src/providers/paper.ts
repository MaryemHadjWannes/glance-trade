// Paper trading on live Hyperliquid data: free, no wallet, no deposit.
//
// Everything the glasses show comes from Hyperliquid's public info API (mainnet by
// default): prices, 24 h change, candles, funding rates, open interest, volume and
// max leverage. Only the orders are simulated: they fill instantly at the live mark
// in a $10,000 account, with Hyperliquid's taker fee and funding from the live rate.
import type { AccountState, Fill, OrderPlan, OrderResult, Protection, Quote } from '@hl-glance/shared'
import { HttpTransport, InfoClient } from '@nktkas/hyperliquid'
import type { MarketInfo } from '../domain/plan'
import type { Store } from '../store'
import { Book, TAKER_FEE, type BookPosition, type MarketCtx } from './book'
import { marketCoins, type Provider } from './provider'

export const PAPER_START_USD = 10_000
const BOOK_KEY = 'paper:book'

type Saved = { realized: number; positions: BookPosition[]; fees?: number; fills?: Fill[] }

export type PaperConfig = {
  /** Read prices from testnet instead of mainnet. */
  testnetData?: boolean
  /** Keeps the paper account across requests (KV in production). */
  store: Store
  /** For tests: replaces the Hyperliquid info client. */
  info?: Pick<InfoClient, 'metaAndAssetCtxs' | 'candleSnapshot'>
  now?: () => number
}

type LiveMarket = {
  price: number
  prev: number
  szDecimals: number
  maxLeverage: number
  funding: number
  openInterestUsd: number
  volumeUsd: number
}

/** Demo account: positions opened 24 h ago at yesterday's price, so PnL and funding look lived-in. */
export const DEMO: { coin: string; usd: number; leverage: number; long: boolean }[] = [
  { coin: 'ETH', usd: 2_000, leverage: 10, long: true },
  { coin: 'BTC', usd: 1_500, leverage: 20, long: true },
  { coin: 'SOL', usd: 1_200, leverage: 5, long: false },
  { coin: 'HYPE', usd: 1_000, leverage: 5, long: true },
]

/** Opens the DEMO positions 24 h ago at yesterday's price, with the opening fills and fees. */
export function seedDemo(
  book: Book,
  marketOf: (coin: string) => { price: number; prev: number; szDecimals: number } | undefined,
  now: number,
): void {
  const opened = now - 24 * 3_600_000
  for (const d of DEMO) {
    const m = marketOf(d.coin)
    if (!m) continue
    const entry = m.prev || m.price
    const size = Number((d.usd / entry).toFixed(m.szDecimals))
    if (!size) continue
    book.positions.push({
      coin: d.coin,
      size: d.long ? size : -size,
      entry,
      leverage: d.leverage,
      funding: 0,
      fundedAt: opened,
    })
    const fee = size * entry * TAKER_FEE
    book.realized -= fee
    book.fees += fee
    book.fills.unshift({
      coin: d.coin,
      side: d.long ? 'buy' : 'sell',
      size,
      price: entry,
      closedPnl: 0,
      fee,
      at: opened,
    })
  }
}

export function createPaperProvider(cfg: PaperConfig): Provider {
  const info = cfg.info ?? new InfoClient({ transport: new HttpTransport({ isTestnet: !!cfg.testnetData }) })
  const now = cfg.now ?? Date.now

  async function loadBook(): Promise<Book> {
    const saved = await cfg.store.get<Saved>(BOOK_KEY)
    return new Book(
      saved?.realized ?? PAPER_START_USD,
      saved?.positions ?? [],
      saved?.fees ?? 0,
      saved?.fills ?? [],
    )
  }
  const saveBook = (book: Book) =>
    cfg.store.put(BOOK_KEY, {
      realized: book.realized,
      positions: book.positions,
      fees: book.fees,
      fills: book.fills,
    } satisfies Saved)

  async function loadMarkets(): Promise<Map<string, LiveMarket>> {
    const [meta, ctxs] = await info.metaAndAssetCtxs()
    const byCoin = new Map<string, LiveMarket>()
    meta.universe.forEach((u, i) => {
      const c = ctxs[i]
      if (!c) return
      const price = Number(c.markPx)
      byCoin.set(u.name, {
        price,
        prev: Number(c.prevDayPx),
        szDecimals: u.szDecimals,
        maxLeverage: u.maxLeverage,
        funding: Number(c.funding),
        openInterestUsd: Number(c.openInterest) * price,
        volumeUsd: Number(c.dayNtlVlm),
      })
    })
    return byCoin
  }

  const ctxOf = (markets: Map<string, LiveMarket>): MarketCtx => ({
    rateOf: coin => markets.get(coin)?.funding ?? 0,
    maxLeverageOf: coin => markets.get(coin)?.maxLeverage ?? 50,
    now: now(),
  })

  return {
    async getMarketInfo() {
      const out: Record<string, MarketInfo> = {}
      for (const [coin, m] of await loadMarkets()) out[coin] = { price: m.price, szDecimals: m.szDecimals }
      return out
    },

    async getCandles(coin) {
      const endTime = now()
      const candles = await info.candleSnapshot({
        coin,
        interval: '15m',
        startTime: endTime - 24 * 3_600_000,
        endTime,
      })
      return candles.map(c => Number(c.c))
    },

    async getState(): Promise<AccountState> {
      const [markets, book] = await Promise.all([loadMarkets(), loadBook()])
      const positions = book.valued(coin => markets.get(coin)?.price ?? 0, ctxOf(markets))
      const totalPnl = positions.reduce((sum, p) => sum + p.pnl, 0)
      const pendingFunding =
        positions.reduce((sum, p) => sum + (p.funding ?? 0), 0) -
        book.positions.reduce((sum, p) => sum + (p.funding ?? 0), 0)
      const accountValue = book.realized + totalPnl + pendingFunding
      const marginUsed = positions.reduce((sum, p) => sum + (p.margin ?? 0), 0)
      return {
        network: 'paper',
        accountValue,
        totalPnl,
        positions,
        market: marketCoins(positions).flatMap((coin): Quote[] => {
          const m = markets.get(coin)
          return m
            ? [
                {
                  coin,
                  price: m.price,
                  changePct: m.prev ? ((m.price - m.prev) / m.prev) * 100 : 0,
                  funding: m.funding,
                  openInterestUsd: m.openInterestUsd,
                  volumeUsd: m.volumeUsd,
                  maxLeverage: m.maxLeverage,
                },
              ]
            : []
        }),
        time: now(),
        marginUsed,
        available: Math.max(0, accountValue - marginUsed),
        realizedPnl: book.realized - PAPER_START_USD + pendingFunding,
        fees: book.fees,
        fills: book.fills,
      }
    },

    async setProtection(coin: string, protection: Protection): Promise<OrderResult> {
      const book = await loadBook()
      const result = book.setProtection(coin, protection)
      if (result.ok) await saveBook(book)
      return result
    },

    async checkTriggers() {
      const book = await loadBook()
      if (!book.positions.some(p => p.sl !== undefined || p.tp !== undefined)) return []
      const markets = await loadMarkets()
      const markOf = (coin: string) => markets.get(coin)?.price ?? 0
      const fired = book.checkTriggers(markOf, 'Paper fill', ctxOf(markets))
      if (fired.length) await saveBook(book)
      return fired
    },

    async placeOrder(plan: OrderPlan): Promise<OrderResult> {
      const markets = await loadMarkets()
      const px = markets.get(plan.coin)?.price
      if (!px) return { ok: false, message: `${plan.coin} not found` }
      const book = await loadBook()
      const result = book.fill(plan, px, 'Paper fill', ctxOf(markets), coin => markets.get(coin)?.price ?? 0)
      if (result.ok) await saveBook(book)
      return result
    },

    async reset(demo: boolean): Promise<OrderResult> {
      const book = new Book(PAPER_START_USD)
      if (demo) {
        const markets = await loadMarkets()
        seedDemo(book, coin => markets.get(coin), now())
      }
      await saveBook(book)
      return {
        ok: true,
        message: demo
          ? `Demo account: ${book.positions.length} positions opened 24 h ago at yesterday's prices`
          : `Paper account reset to $${PAPER_START_USD.toLocaleString('en-US')}`,
      }
    },
  }
}
