// Intent → concrete OrderPlan, using live positions and market metadata.
import type { Intent, OrderPlan, Position } from '@hl-glance/shared'

export type MarketInfo = { price: number; szDecimals: number }

export const DEFAULT_OPEN_USD = 100
/** Hyperliquid rejects orders below $10 notional. */
export const MIN_NOTIONAL_USD = 10

export type PlanContext = {
  selectedCoin?: string
  positions: Position[]
  market: Record<string, MarketInfo>
  /** The server's size cap for new orders, used to read "long 100" as dollars and to suggest a size. */
  maxOrderUsd?: number
}

export type PlanResult = { plan: OrderPlan; error?: undefined } | { plan?: undefined; error: string }

/** Rounds down to the asset's size step (never sends more than asked). */
export function roundSize(size: number, szDecimals: number): number {
  const f = 10 ** szDecimals
  return Math.floor(size * f + 1e-9) / f
}

export function fmtUsd(n: number): string {
  const a = Math.abs(n)
  const s = a >= 1000 ? a.toLocaleString('en-US', { maximumFractionDigits: 0 }) : a.toFixed(2)
  return `${n < 0 ? '-' : ''}$${s}`
}

export const fmtSigned = (n: number): string => `${n >= 0 ? '+' : '-'}${fmtUsd(Math.abs(n))}`

/** Price as people say it: 3,412.5 · 182.30 · 0.4321 */
export function fmtPx(n: number): string {
  const d = n >= 1000 ? 1 : n >= 10 ? 2 : 4
  return n.toLocaleString('en-US', { minimumFractionDigits: n >= 1000 ? 0 : d, maximumFractionDigits: d })
}

function planProtect(intent: Extract<Intent, { kind: 'protect' }>, pos: Position, m: MarketInfo): PlanResult {
  const coin = pos.coin
  const long = pos.size > 0
  const size = Math.abs(pos.size)
  const base = { coin, isBuy: !long, size, reduceOnly: true, refPrice: m.price }
  if (intent.clear) {
    if (pos.sl === undefined && pos.tp === undefined) return { error: `No stop or target on ${coin}` }
    return {
      plan: {
        ...base,
        protect: { clear: true },
        label: `Remove ${coin} stop and target?`,
        detail: `${long ? 'Long' : 'Short'} ${size} ${coin} stays open`,
      },
    }
  }
  const sl = intent.sl === 'breakeven' ? pos.entry : intent.sl
  const tp = intent.tp
  // A stop sits on the losing side of the price, a target on the winning side.
  if (sl !== undefined && (long ? sl >= m.price : sl <= m.price)) {
    return {
      error: `Stop must be ${long ? 'below' : 'above'} ${fmtPx(m.price)} for a ${long ? 'long' : 'short'}`,
    }
  }
  if (tp !== undefined && (long ? tp <= m.price : tp >= m.price)) {
    return {
      error: `Target must be ${long ? 'above' : 'below'} ${fmtPx(m.price)} for a ${long ? 'long' : 'short'}`,
    }
  }
  const pnlAt = (px: number) => (px - pos.entry) * pos.size
  const parts = [
    sl !== undefined && `stop ${fmtPx(sl)}${intent.sl === 'breakeven' ? ' (breakeven)' : ''}`,
    tp !== undefined && `target ${fmtPx(tp)}`,
  ].filter(Boolean)
  const outcomes = [
    sl !== undefined && `stop ${fmtSigned(pnlAt(sl))}`,
    tp !== undefined && `target ${fmtSigned(pnlAt(tp))}`,
  ].filter(Boolean)
  return {
    plan: {
      ...base,
      protect: { sl, tp },
      label: `Set ${coin} ${parts.join(' + ')}?`,
      detail: `If hit: ${outcomes.join(' · ')}`,
    },
  }
}

export function planOrder(intent: Intent, ctx: PlanContext): PlanResult {
  if (intent.kind === 'unknown') return { error: `Didn't get "${intent.text}". Try "close half"` }
  if (intent.kind === 'share') return { error: 'Sharing is done on the phone' }
  if (intent.kind === 'news') return { error: 'News opens on the glasses' }
  if (intent.kind === 'ask') return { error: 'Questions are answered, not traded' }
  if (intent.kind === 'odds' || intent.kind === 'bet')
    return { error: 'Prediction markets are planned separately' }

  const coin = intent.coin ?? ctx.selectedCoin
  if (!coin) return { error: 'Which market? Say e.g. "close ETH"' }
  const m = ctx.market[coin]
  if (!m) return { error: `${coin} is not available` }

  if (intent.kind === 'protect') {
    const pos = ctx.positions.find(p => p.coin === coin)
    if (!pos || pos.size === 0) {
      const example = coin === 'BTC' ? '0.001' : coin === 'ETH' ? '0.1' : '1'
      return { error: `No open ${coin} position. Open one first: "long ${example} ${coin}"` }
    }
    return planProtect(intent, pos, m)
  }

  if (intent.kind === 'close') {
    const pos = ctx.positions.find(p => p.coin === coin)
    if (!pos || pos.size === 0) return { error: `No open ${coin} position` }
    const size = roundSize(Math.abs(pos.size) * intent.fraction, m.szDecimals)
    if (size <= 0) return { error: 'Size too small' }
    const pnlPart = pos.pnl * (size / Math.abs(pos.size))
    const pct = intent.fraction === 1 ? '' : ` (${Math.round(intent.fraction * 100)}%)`
    return {
      plan: {
        coin,
        isBuy: pos.size < 0,
        size,
        reduceOnly: true,
        refPrice: m.price,
        label: `Close ${size} ${coin}${pct} @ market?`,
        detail: `~ ${fmtUsd(size * m.price)} · PnL ${fmtSigned(pnlPart)}`,
      },
    }
  }

  // "long 100" on BTC can't mean 100 BTC: a bare number of 10 or more whose coin amount
  // is over the cap is read as dollars (the listening screen suggests "long 200").
  const cap = ctx.maxOrderUsd ?? Infinity
  const asDollars = intent.size !== undefined && intent.size >= 10 && intent.size * m.price > cap
  const usd = asDollars ? intent.size : intent.usd
  const rawSize = asDollars ? usd! / m.price : (intent.size ?? (usd ?? DEFAULT_OPEN_USD) / m.price)
  const size = roundSize(rawSize, m.szDecimals)
  if (size * m.price > cap) {
    const fit = roundSize((cap * 0.9) / m.price, m.szDecimals)
    return {
      error: `${size} ${coin} is ${fmtUsd(size * m.price)}, above your ${fmtUsd(cap)} limit. Try "long ${fit} ${coin}" or "long $${Math.round(cap / 2)}"`,
    }
  }
  if (size <= 0) return { error: 'Size too small' }
  const notional = size * m.price
  if (notional < MIN_NOTIONAL_USD) return { error: `Minimum order is $${MIN_NOTIONAL_USD}` }
  const defaulted = intent.size === undefined && intent.usd === undefined && !asDollars
  return {
    plan: {
      coin,
      isBuy: intent.side === 'long',
      size,
      reduceOnly: false,
      refPrice: m.price,
      label: `${intent.side === 'long' ? 'Long' : 'Short'} ${size} ${coin} @ market?`,
      detail: `~ ${fmtUsd(notional)}${defaulted ? ' (default size)' : ''}`,
    },
  }
}
