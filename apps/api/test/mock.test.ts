import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { parseIntent } from '../src/domain/intent'
import { planOrder } from '../src/domain/plan'
import { createMockProvider } from '../src/providers/mock'

describe('mock provider', () => {
  test('close half, then the rest', async () => {
    const p = createMockProvider()
    const ctx = async () => ({
      positions: (await p.getState()).positions,
      market: await p.getMarketInfo(),
      selectedCoin: 'ETH',
    })
    const eth = async () => (await p.getState()).positions.find(x => x.coin === 'ETH')

    assert.equal((await eth())?.size, 0.1)
    await p.placeOrder(planOrder(parseIntent('close half'), await ctx()).plan!)
    assert.equal((await eth())?.size, 0.05)
    await p.placeOrder(planOrder(parseIntent('close'), await ctx()).plan!)
    assert.equal(await eth(), undefined)
  })

  test('opens a new position', async () => {
    const p = createMockProvider()
    const plan = planOrder(parseIntent('long 0.001 btc'), {
      positions: [],
      market: await p.getMarketInfo(),
    }).plan!
    assert.equal((await p.placeOrder(plan)).ok, true)
    assert.equal((await p.getState()).positions.find(x => x.coin === 'BTC')?.size, 0.001)
  })

  test('24 h of 15-minute candles ending at the current price', async () => {
    const p = createMockProvider()
    const closes = await p.getCandles('ETH')
    assert.equal(closes.length, 96)
    const { ETH } = await p.getMarketInfo()
    assert.ok(Math.abs(closes.at(-1)! - ETH.price) < 1e-6)
  })
})

describe('mock provider: stops and targets', () => {
  test('a stop above the price closes a short on the next check', async () => {
    const p = createMockProvider()
    const before = await p.getState()
    const sol = before.positions.find(x => x.coin === 'SOL')!
    assert.ok(sol.liq && sol.liq > sol.entry) // short: liquidation above entry
    const res = await p.setProtection('SOL', { sl: sol.mark * 0.99 })
    assert.equal(res.ok, true)
    assert.equal((await p.getState()).positions.find(x => x.coin === 'SOL')?.sl, sol.mark * 0.99)
    const fired = await p.checkTriggers!()
    assert.deepEqual(
      fired.map(f => [f.coin, f.kind]),
      [['SOL', 'sl']],
    )
    assert.equal(
      (await p.getState()).positions.some(x => x.coin === 'SOL'),
      false,
    )
  })

  test('clear removes both', async () => {
    const p = createMockProvider()
    await p.setProtection('ETH', { sl: 3000, tp: 4000 })
    await p.setProtection('ETH', { clear: true })
    const eth = (await p.getState()).positions.find(x => x.coin === 'ETH')!
    assert.equal(eth.sl, undefined)
    assert.equal(eth.tp, undefined)
    assert.deepEqual(await p.checkTriggers!(), [])
  })
})
