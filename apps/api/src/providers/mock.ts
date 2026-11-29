// Offline provider for local development, demos and tests.
// Deterministic (seeded): prices drift slightly on each read, orders fill instantly.
import type { AccountState, OrderPlan, OrderResult, Protection } from '@hl-glance/shared'
import type { MarketInfo } from '../domain/plan'
import { Book } from './book'
import { seedDemo } from './paper'
import { marketCoins, type Provider } from './provider'

type MockMarket = {
  price: number
  prevDayPrice: number
  szDecimals: number
  maxLeverage: number
  funding: number
  openInterestUsd: number
  volumeUsd: number
}

const CANDLES_PER_DAY = 96 // 15-minute candles

function seededRandom(seed: number): () => number {
  let state = seed % 2147483647 || 1
  return () => {
    state = (state * 16807) % 2147483647
    return (state - 1) / 2147483646
  }
}

export function createMockProvider(seed = 1): Provider {
  const random = seededRandom(seed)
  const markets: Record<string, MockMarket> = {
    ETH: {
      price: 3412.5,
      prevDayPrice: 3332.1,
      szDecimals: 4,
      maxLeverage: 25,
      funding: 0.0000125,
      openInterestUsd: 1.9e9,
      volumeUsd: 2.4e9,
    },
    BTC: {
      price: 97120,
      prevDayPrice: 97905,
      szDecimals: 5,
      maxLeverage: 40,
      funding: 0.0000094,
      openInterestUsd: 3.6e9,
      volumeUsd: 4.1e9,
    },
    SOL: {
      price: 182.3,
      prevDayPrice: 173.4,
      szDecimals: 2,
      maxLeverage: 20,
      funding: -0.0000061,
      openInterestUsd: 6.2e8,
      volumeUsd: 7.5e8,
    },
    HYPE: {
      price: 31.42,
      prevDayPrice: 30.08,
      szDecimals: 2,
      maxLeverage: 10,
      funding: 0.0000231,
      openInterestUsd: 9.1e8,
      volumeUsd: 3.3e8,
    },
  }
  const book = new Book(10_000, [
    { coin: 'ETH', size: 0.1, entry: 3374.2, leverage: 5 },
    { coin: 'SOL', size: -4, entry: 185.1, leverage: 3 },
  ])

  const ctx = () => ({
    rateOf: (coin: string) => markets[coin]?.funding ?? 0,
    maxLeverageOf: (coin: string) => markets[coin]?.maxLeverage ?? 50,
  })

  const drift = () => {
    for (const m of Object.values(markets)) m.price *= 1 + (random() - 0.5) * 0.002
  }

  /** A per-coin random walk from yesterday's price, bent to end at today's price. */
  const candles = (coin: string): number[] => {
    const m = markets[coin]
    const rand = seededRandom([...coin].reduce((a, c) => a + c.charCodeAt(0), 7))
    const walk = [m.prevDayPrice]
    for (let i = 1; i < CANDLES_PER_DAY; i++) walk.push(walk[i - 1] * (1 + (rand() - 0.5) * 0.008))
    const bend = m.price / walk[walk.length - 1]
    return walk.map((v, i) => v * (1 + (bend - 1) * (i / (CANDLES_PER_DAY - 1))))
  }

  return {
    async getCandles(coin) {
      return markets[coin] ? candles(coin) : []
    },

    async getMarketInfo() {
      const out: Record<string, MarketInfo> = {}
      for (const [coin, m] of Object.entries(markets))
        out[coin] = { price: m.price, szDecimals: m.szDecimals }
      return out
    },

    async getState(): Promise<AccountState> {
      drift()
      const open = book.valued(coin => markets[coin]?.price ?? 0, ctx())
      const totalPnl = open.reduce((sum, p) => sum + p.pnl, 0)
      const marginUsed = open.reduce((sum, p) => sum + (p.margin ?? 0), 0)
      const accountValue = book.realized + totalPnl
      return {
        network: 'mock',
        accountValue,
        totalPnl,
        positions: open,
        market: marketCoins(open).flatMap(coin => {
          const m = markets[coin]
          if (!m) return []
          return [
            {
              coin,
              price: m.price,
              changePct: ((m.price - m.prevDayPrice) / m.prevDayPrice) * 100,
              funding: m.funding,
              openInterestUsd: m.openInterestUsd,
              volumeUsd: m.volumeUsd,
              maxLeverage: m.maxLeverage,
            },
          ]
        }),
        time: Date.now(),
        marginUsed,
        available: Math.max(0, accountValue - marginUsed),
        realizedPnl: book.realized - 10_000,
        fees: book.fees,
        fills: book.fills,
      }
    },

    async setProtection(coin: string, protection: Protection): Promise<OrderResult> {
      return book.setProtection(coin, protection)
    },

    async checkTriggers() {
      return book.checkTriggers(coin => markets[coin]?.price ?? 0, 'Filled', ctx())
    },

    async reset(demo: boolean): Promise<OrderResult> {
      book.positions.splice(0)
      book.fills.splice(0)
      book.realized = 10_000
      book.fees = 0
      if (demo) {
        seedDemo(
          book,
          coin => {
            const m = markets[coin]
            return m && { price: m.price, prev: m.prevDayPrice, szDecimals: m.szDecimals }
          },
          Date.now(),
        )
      }
      return {
        ok: true,
        message: demo ? `Demo account: ${book.positions.length} positions` : 'Demo account reset to $10,000',
      }
    },

    async placeOrder(plan: OrderPlan): Promise<OrderResult> {
      const px = markets[plan.coin]?.price
      if (!px) return { ok: false, message: `${plan.coin} not found` }
      return book.fill(plan, px, 'Filled', ctx(), coin => markets[coin]?.price ?? 0)
    },
  }
}
