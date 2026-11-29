// Market data + execution provider. Two implementations: Hyperliquid testnet and an offline mock.
import type { AccountState, OrderPlan, OrderResult, Protection } from '@hl-glance/shared'
import type { MarketInfo } from '../domain/plan'

export interface Provider {
  getState(): Promise<AccountState>
  getMarketInfo(): Promise<Record<string, MarketInfo>>
  /** Close prices, oldest first: last 24 h of 15-minute candles. */
  getCandles(coin: string): Promise<number[]>
  placeOrder(plan: OrderPlan): Promise<OrderResult>
  /** Sets (or clears) stop-loss / take-profit triggers on an open position. */
  setProtection(coin: string, protection: Protection): Promise<OrderResult>
  /**
   * Simulated accounts only: closes positions whose stop or target was crossed.
   * On testnet the exchange runs the triggers itself.
   */
  checkTriggers?(): Promise<TriggerFill[]>
  /** Simulated accounts only: back to the start capital, optionally with realistic demo positions. */
  reset?(demo: boolean): Promise<OrderResult>
}

export type TriggerFill = { coin: string; kind: 'sl' | 'tp'; price: number; message: string }

/** Markets shown even without an open position. */
export const WATCHLIST = ['ETH', 'BTC', 'SOL', 'HYPE'] as const

/** Markets shown on the glasses: the watchlist, then any other coin with an open position. */
export function marketCoins(positions: { coin: string }[]): string[] {
  return [...new Set<string>([...WATCHLIST, ...positions.map(p => p.coin)])]
}

/**
 * Hyperliquid perp price rule: at most 5 significant figures and at most
 * (6 − szDecimals) decimals. Integers are always valid.
 */
export function formatPerpPrice(price: number, szDecimals: number): string {
  if (Number.isInteger(price)) return String(price)
  const sig = Number(price.toPrecision(5))
  const maxDecimals = Math.max(0, 6 - szDecimals)
  return String(Number(sig.toFixed(maxDecimals)))
}

/** Max distance from the reference price for a "market" (IOC limit) order. */
export const SLIPPAGE = 0.05

export function marketLimitPrice(refPrice: number, isBuy: boolean, szDecimals: number): string {
  return formatPerpPrice(refPrice * (isBuy ? 1 + SLIPPAGE : 1 - SLIPPAGE), szDecimals)
}
