// Simulated account: cash, positions, fees, funding and fills, filled at a given price.
// Shared by the offline mock and the paper-trading provider (live prices).
//
// It follows Hyperliquid's rules closely enough for a realistic demo:
//   - taker fee 0.045 % on every fill;
//   - funding from the live hourly rate (longs pay when positive), accrued continuously;
//   - maintenance margin = half the initial margin at max leverage, used for the liquidation estimate.
import type { Fill, OrderPlan, OrderResult, Position, Protection } from '@hl-glance/shared'
import type { TriggerFill } from './provider'

export type BookPosition = {
  coin: string
  size: number
  entry: number
  leverage: number
  tp?: number
  sl?: number
  /** Funding settled so far, USD (negative = paid). */
  funding?: number
  /** When funding was last settled (ms). */
  fundedAt?: number
}

/** Hyperliquid base taker fee. */
export const TAKER_FEE = 0.00045
export const DEFAULT_LEVERAGE = 5
const FILLS_MAX = 20

export type MarketCtx = {
  /** Hourly funding rate of a coin. */
  rateOf?: (coin: string) => number
  maxLeverageOf?: (coin: string) => number
  now?: number
}

/** Isolated-margin liquidation: equity left equals the maintenance margin. */
export function estimateLiq(p: Pick<BookPosition, 'size' | 'entry' | 'leverage'>, maxLeverage = 50): number {
  const s = Math.sign(p.size)
  const mmr = 1 / (2 * maxLeverage)
  return (p.entry * (1 - s / p.leverage)) / (1 - s * mmr)
}

export class Book {
  constructor(
    /** Cash balance, USD (start capital + realized PnL − fees ± settled funding). */
    public realized: number,
    readonly positions: BookPosition[] = [],
    public fees = 0,
    readonly fills: Fill[] = [],
  ) {}

  /** Funding accrued since the last settlement, USD (negative = to pay). */
  private pendingFunding(p: BookPosition, mark: number, ctx: MarketCtx): number {
    const rate = ctx.rateOf?.(p.coin) ?? 0
    const now = ctx.now ?? Date.now()
    if (!rate || !p.fundedAt || now <= p.fundedAt) return 0
    return -p.size * mark * rate * ((now - p.fundedAt) / 3_600_000)
  }

  /** Positions valued at the given marks, with margin, liquidation and funding. */
  valued(markOf: (coin: string) => number, ctx: MarketCtx = {}): Position[] {
    return this.positions.map(p => {
      const mark = markOf(p.coin) || p.entry
      const funding = (p.funding ?? 0) + this.pendingFunding(p, mark, ctx)
      const pnl = (mark - p.entry) * p.size
      const notional = Math.abs(p.size) * mark
      const margin = (Math.abs(p.size) * p.entry) / p.leverage
      return {
        coin: p.coin,
        size: p.size,
        entry: p.entry,
        leverage: p.leverage,
        ...(p.tp !== undefined && { tp: p.tp }),
        ...(p.sl !== undefined && { sl: p.sl }),
        mark,
        pnl,
        pnlPct: (pnl / margin) * 100,
        liq: estimateLiq(p, ctx.maxLeverageOf?.(p.coin)),
        notional,
        margin,
        funding,
      }
    })
  }

  /** Moves accrued funding into the cash balance (before any change to a position). */
  settleFunding(markOf: (coin: string) => number, ctx: MarketCtx = {}): void {
    const now = ctx.now ?? Date.now()
    for (const p of this.positions) {
      const due = this.pendingFunding(p, markOf(p.coin) || p.entry, ctx)
      p.funding = (p.funding ?? 0) + due
      this.realized += due
      p.fundedAt = now
    }
  }

  setProtection(coin: string, protection: Protection): OrderResult {
    const p = this.positions.find(x => x.coin === coin)
    if (!p) return { ok: false, message: `No open ${coin} position` }
    if (protection.clear) {
      delete p.tp
      delete p.sl
      return { ok: true, message: `${coin} stop and target removed` }
    }
    if (protection.sl !== undefined) p.sl = protection.sl
    if (protection.tp !== undefined) p.tp = protection.tp
    const parts = [p.sl !== undefined && `stop ${p.sl}`, p.tp !== undefined && `target ${p.tp}`].filter(
      Boolean,
    )
    return { ok: true, message: `${coin} ${parts.join(' · ')} set` }
  }

  /** Closes every position whose stop or target was crossed, at the current mark. */
  checkTriggers(markOf: (coin: string) => number, label = 'Filled', ctx: MarketCtx = {}): TriggerFill[] {
    const fired: TriggerFill[] = []
    for (const p of [...this.positions]) {
      const mark = markOf(p.coin)
      if (!mark) continue
      const long = p.size > 0
      const kind =
        p.sl !== undefined && (long ? mark <= p.sl : mark >= p.sl)
          ? 'sl'
          : p.tp !== undefined && (long ? mark >= p.tp : mark <= p.tp)
            ? 'tp'
            : undefined
      if (!kind) continue
      const size = Math.abs(p.size)
      const res = this.fill(
        { coin: p.coin, isBuy: !long, size, reduceOnly: true, refPrice: mark, label: '', detail: '' },
        mark,
        label,
        ctx,
        markOf,
      )
      fired.push({ coin: p.coin, kind, price: mark, message: res.message })
    }
    return fired
  }

  fill(
    plan: OrderPlan,
    px: number,
    label = 'Filled',
    ctx: MarketCtx = {},
    markOf: (coin: string) => number = () => px,
  ): OrderResult {
    const now = ctx.now ?? Date.now()
    this.settleFunding(coin => (coin === plan.coin ? px : markOf(coin)), ctx)
    const positions = this.positions
    const delta = plan.isBuy ? plan.size : -plan.size
    const i = positions.findIndex(p => p.coin === plan.coin)
    let closedPnl = 0

    if (i < 0) {
      if (plan.reduceOnly) return { ok: false, message: 'Reduce-only: no open position' }
      positions.push({
        coin: plan.coin,
        size: delta,
        entry: px,
        leverage: DEFAULT_LEVERAGE,
        funding: 0,
        fundedAt: now,
      })
    } else {
      const p = positions[i]
      const next = Number((p.size + delta).toFixed(8))
      const reducing = Math.sign(delta) !== Math.sign(p.size)
      if (reducing) {
        const closed = Math.min(Math.abs(delta), Math.abs(p.size))
        closedPnl = (px - p.entry) * closed * Math.sign(p.size)
        this.realized += closedPnl
        if (next === 0) positions.splice(i, 1)
        else if (Math.sign(next) === Math.sign(p.size)) p.size = next
        else if (plan.reduceOnly)
          positions.splice(i, 1) // reduce-only never flips
        else positions[i] = { ...p, size: next, entry: px, funding: 0, fundedAt: now }
      } else {
        p.entry = (p.entry * p.size + px * delta) / next
        p.size = next
      }
    }

    const fee = plan.size * px * TAKER_FEE
    this.realized -= fee
    this.fees += fee
    this.fills.unshift({
      coin: plan.coin,
      side: plan.isBuy ? 'buy' : 'sell',
      size: plan.size,
      price: px,
      closedPnl,
      fee,
      at: now,
    })
    this.fills.splice(FILLS_MAX)
    return { ok: true, message: `${label} ${plan.size} ${plan.coin} @ ${+px.toPrecision(6)}` }
  }
}
