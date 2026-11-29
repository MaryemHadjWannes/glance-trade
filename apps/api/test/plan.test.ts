import type { Position } from '@hl-glance/shared'
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { parseIntent } from '../src/domain/intent'
import { planOrder, roundSize } from '../src/domain/plan'
import { formatPerpPrice, marketLimitPrice } from '../src/providers/provider'

const positions: Position[] = [
  { coin: 'ETH', size: 0.1, entry: 3374, mark: 3412, pnl: 3.8, pnlPct: 5.6, leverage: 5 },
  { coin: 'SOL', size: -4, entry: 185, mark: 182, pnl: 12, pnlPct: 4.8, leverage: 3 },
]
const market = {
  ETH: { price: 3412.5, szDecimals: 4 },
  BTC: { price: 97120, szDecimals: 5 },
  SOL: { price: 182.3, szDecimals: 2 },
}
const plan = (text: string, selectedCoin?: string) =>
  planOrder(parseIntent(text), { selectedCoin, positions, market })

describe('planOrder', () => {
  test('close half of the selected market', () => {
    const p = plan('close half', 'ETH').plan!
    assert.equal(p.size, 0.05)
    assert.equal(p.isBuy, false)
    assert.equal(p.reduceOnly, true)
    assert.equal(p.label, 'Close 0.05 ETH (50%) @ market?')
  })

  test('closing a short buys back', () => {
    const { plan: p } = plan('close sol')
    assert.equal(p?.isBuy, true)
    assert.equal(p?.size, 4)
  })

  test('opening uses the default size or a USD amount', () => {
    assert.equal(plan('long eth').plan?.size, 0.0293)
    assert.match(plan('long eth').plan!.detail, /default size/)
    assert.equal(plan('short 200 dollars of sol').plan?.size, 1.09)
  })

  test('explains what is wrong', () => {
    assert.match(plan('close btc').error!, /No open BTC/)
    assert.match(plan('close').error!, /Which market/)
    assert.match(plan('long 0.001 sol').error!, /too small/)
    assert.match(plan('long 0.0001 btc').error!, /Minimum order/)
    assert.match(plan('order pizza').error!, /Didn't get/)
  })
})

describe('rounding', () => {
  test('sizes round down to the asset step', () => {
    assert.equal(roundSize(0.123456, 4), 0.1234)
    assert.equal(roundSize(0.15, 2), 0.15) // no float drift
  })

  test('perp prices: 5 significant figures, max 6 − szDecimals decimals', () => {
    assert.equal(formatPerpPrice(3583.125, 4), '3583.1')
    assert.equal(formatPerpPrice(0.0123456, 0), '0.012346')
    assert.equal(marketLimitPrice(100, true, 2), '105')
    assert.equal(marketLimitPrice(100, false, 2), '95')
  })
})

describe('planOrder: stops and targets', () => {
  test('breakeven stop on a long uses the entry price and shows the outcome', () => {
    const r = plan('stop at breakeven', 'ETH')
    assert.equal(r.error, undefined)
    assert.deepEqual(r.plan?.protect, { sl: 3374, tp: undefined })
    assert.equal(r.plan?.label, 'Set ETH stop 3,374 (breakeven)?')
    assert.equal(r.plan?.detail, 'If hit: stop +$0.00')
  })

  test('stop + target on a short, sides checked', () => {
    const r = plan('stop 190 target 170 sol')
    assert.deepEqual(r.plan?.protect, { sl: 190, tp: 170 })
    assert.equal(r.plan?.isBuy, true)
    assert.match(r.plan!.detail, /stop -\$20\.00 · target \+\$60\.00/)
    assert.match(plan('stop 3500', 'ETH').error!, /below 3,412/)
    assert.match(plan('target 190 sol').error!, /below 182/)
  })

  test('needs a position; clear needs something to clear', () => {
    assert.match(plan('stop 90000 btc').error!, /No open BTC position/)
    assert.match(plan('remove stop', 'ETH').error!, /No stop or target/)
  })
})

describe('planOrder: sizes people actually say', () => {
  const capped = (text: string, selectedCoin?: string) =>
    planOrder(parseIntent(text), { selectedCoin, positions, market, maxOrderUsd: 1000 })

  test('"long 100" on BTC means $100, not 100 BTC', () => {
    const r = capped('long 100', 'BTC')
    assert.equal(r.plan?.size, 0.00102)
    assert.equal(r.plan?.detail, '~ $99.06')
  })

  test('a coin amount over the cap gets a size that fits', () => {
    assert.equal(
      capped('long 0.1', 'BTC').error,
      '0.1 BTC is $9,712, above your $1,000 limit. Try "long 0.00926 BTC" or "long $500"',
    )
  })

  test('small coin amounts stay coin amounts', () => {
    assert.equal(capped('long 2 sol').plan?.size, 2)
  })
})
