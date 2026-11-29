// Order execution shared by the glasses (POST /api/order) and Telegram approvals.
// Every order goes through the same safety checks: known market, USD cap,
// server-side price and a client order id that is never sent twice.
import type { OrderPlan, OrderResult } from '@hl-glance/shared'
import type { Provider } from './providers/provider'
import type { Store } from './store'

const CLOID = /^0x[0-9a-f]{32}$/
/** How long a client order id is remembered (seconds). */
const CLOID_TTL_S = 600

export class OrderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export function newCloid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return `0x${[...bytes].map(b => b.toString(16).padStart(2, '0')).join('')}`
}

export function isCloid(value: unknown): value is string {
  return typeof value === 'string' && CLOID.test(value)
}

type Deps = { provider: Provider; store: Store; maxOrderUsd: number }

type CloidRecord = { state: 'sending' } | { state: 'done'; result: OrderResult }

export async function executeOrder(plan: OrderPlan, deps: Deps): Promise<OrderResult> {
  const market = (await deps.provider.getMarketInfo())[plan.coin]
  if (!market) throw new OrderError(400, 'Unknown market')
  // The size cap stops oversized new risk. Closes, stops and targets only reduce a position,
  // so they are never blocked by it (you can always get out).
  if (!plan.protect && !plan.reduceOnly && plan.size * market.price > deps.maxOrderUsd) {
    throw new OrderError(400, `Order above the $${deps.maxOrderUsd} safety limit`)
  }

  const cloid = isCloid(plan.cloid) ? plan.cloid : newCloid()
  const key = `cloid:${cloid}`
  const seen = await deps.store.get<CloidRecord>(key)
  if (seen?.state === 'done') return seen.result
  if (seen?.state === 'sending') throw new OrderError(409, 'This order is already being sent')
  await deps.store.put(key, { state: 'sending' } satisfies CloidRecord, CLOID_TTL_S)

  // Always price from the server's own market data, never the client's.
  const result = plan.protect
    ? await deps.provider.setProtection(plan.coin, plan.protect)
    : await deps.provider.placeOrder({ ...plan, cloid, refPrice: market.price })
  await deps.store.put(key, { state: 'done', result } satisfies CloidRecord, CLOID_TTL_S)
  return result
}
