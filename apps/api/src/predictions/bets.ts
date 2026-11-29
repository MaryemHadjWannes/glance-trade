// Paper bets on Polymarket markets: no wallet, no money. A share pays $1 if its side wins;
// a bet is valued at the live price of that side.
import type { Bet, BetPlan, BetResult, BetSide, OddsMarket } from '@hl-glance/shared'
import type { Store } from '../store'
import type { OddsSource } from './polymarket'

const KEY = 'bets:v1'
const MAX_BETS = 20
/** If the odds moved more than this between the plan and the tap, ask again. */
export const MAX_PRICE_MOVE = 0.05
export const MIN_BET_USD = 1

export const sidePrice = (m: OddsMarket, side: BetSide) => (side === 'yes' ? m.yes : 1 - m.yes)
/** "$0.46": the G2 font has no ¢ sign. */
const cents = (p: number) => `$${p.toFixed(2)}`
const usd = (n: number) => `$${n.toFixed(2)}`

export function planBet(
  m: OddsMarket,
  side: BetSide,
  amount: number,
  maxUsd: number,
): BetPlan | { error: string } {
  if (!(amount >= MIN_BET_USD)) return { error: `Say an amount, like "bet 10 dollars on ${side}"` }
  if (amount > maxUsd) return { error: `$${amount} is above your $${maxUsd} limit` }
  const price = sidePrice(m, side)
  const shares = amount / price
  return {
    marketId: m.id,
    question: m.question,
    side,
    usd: amount,
    price,
    shares,
    label: `Bet $${amount} on ${side.toUpperCase()}`,
    detail: `${cents(price)} a share · pays ${usd(shares)} if ${side.toUpperCase()}`,
  }
}

export class Bets {
  constructor(
    private readonly store: Store,
    private readonly odds: OddsSource,
    private readonly now: () => number = Date.now,
  ) {}

  async list(): Promise<Bet[]> {
    return (await this.store.get<Bet[]>(KEY)) ?? []
  }

  /** Bets with live value and PnL; a market that cannot be read keeps its last value. */
  async valued(): Promise<Bet[]> {
    const bets = await this.list()
    const markets = new Map<string, OddsMarket | undefined>()
    for (const id of new Set(bets.map(b => b.marketId))) {
      markets.set(id, await this.odds.get(id).catch(() => undefined))
    }
    return bets.map(b => {
      const m = markets.get(b.marketId)
      if (!m) return b
      const now = sidePrice(m, b.side)
      const value = b.shares * now
      return { ...b, now, value, pnl: value - b.usd }
    })
  }

  /** Places the paper bet at the live price, unless the odds moved too much since the plan. */
  async place(plan: BetPlan): Promise<BetResult> {
    const m = await this.odds.get(plan.marketId)
    if (!m) return { ok: false, message: 'This market is closed or unavailable' }
    const price = sidePrice(m, plan.side)
    if (Math.abs(price - plan.price) > MAX_PRICE_MOVE) {
      return {
        ok: false,
        message: `Odds moved from ${cents(plan.price)} to ${cents(price)}. Ask again.`,
      }
    }
    const bet: Bet = {
      id: crypto.randomUUID(),
      marketId: m.id,
      question: m.question,
      side: plan.side,
      usd: plan.usd,
      price,
      shares: plan.usd / price,
      at: this.now(),
    }
    await this.store.put(KEY, [bet, ...(await this.list())].slice(0, MAX_BETS))
    return {
      ok: true,
      message: `Paper bet: $${plan.usd} on ${plan.side.toUpperCase()} at ${cents(price)} · pays ${usd(bet.shares)}`,
      bet,
    }
  }

  async clear(): Promise<void> {
    await this.store.delete(KEY)
  }
}
