// Request validation: everything the glasses send is checked here before it reaches a provider.
import type { BetPlan, OrderPlan, Protection } from '@hl-glance/shared'
import { HttpError } from './http'
import { isCloid } from './orders'
import { MIN_BET_USD } from './predictions/bets'

/** Short cause for the glasses (a line of ~36 characters). */
export function oddsError(err: unknown): string {
  const msg = String(err instanceof Error ? err.message : err)
  return /Hyperliquid/.test(msg) ? 'Hyperliquid outcomes unreachable' : 'Polymarket unreachable'
}

/** Polymarket ids are digits; Hyperliquid outcome ids are "h" + digits. */
export const MARKET_ID = /^h?\d{1,12}$/

export function parseBetPlan(raw: unknown): BetPlan {
  const b = (raw ?? {}) as Partial<BetPlan>
  if (
    typeof b.marketId !== 'string' ||
    !MARKET_ID.test(b.marketId) ||
    (b.side !== 'yes' && b.side !== 'no') ||
    typeof b.usd !== 'number' ||
    !(b.usd >= MIN_BET_USD) ||
    typeof b.price !== 'number' ||
    !(b.price > 0 && b.price < 1)
  ) {
    throw new HttpError(400, 'Invalid bet')
  }
  return {
    marketId: b.marketId,
    side: b.side,
    usd: b.usd,
    price: b.price,
    question: '',
    shares: b.usd / b.price,
    label: '',
    detail: '',
  }
}

export const COIN = /^[A-Z0-9]{1,12}$/

export function parsePlan(body: Record<string, unknown>): OrderPlan {
  const p = body.plan as Partial<OrderPlan> | undefined
  if (
    !p ||
    typeof p.coin !== 'string' ||
    !COIN.test(p.coin) ||
    typeof p.isBuy !== 'boolean' ||
    typeof p.reduceOnly !== 'boolean' ||
    typeof p.size !== 'number' ||
    !(p.size > 0)
  ) {
    throw new HttpError(400, 'Invalid order plan')
  }
  return {
    coin: p.coin,
    isBuy: p.isBuy,
    size: p.size,
    reduceOnly: p.reduceOnly,
    refPrice: 0,
    label: '',
    detail: '',
    cloid: isCloid(p.cloid) ? p.cloid : undefined,
    protect: parseProtection(p.protect),
  }
}

export function parseProtection(raw: unknown): Protection | undefined {
  if (raw === undefined) return undefined
  const r = raw as Record<string, unknown>
  const price = (v: unknown) => (typeof v === 'number' && v > 0 && Number.isFinite(v) ? v : undefined)
  const out: Protection = { tp: price(r?.tp), sl: price(r?.sl), clear: r?.clear === true || undefined }
  if (!out.clear && out.tp === undefined && out.sl === undefined)
    throw new HttpError(400, 'Invalid stop or target')
  return out
}

export const ID = /^[0-9a-f-]{36}$/
