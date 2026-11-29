import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { createPaperProvider, PAPER_START_USD } from '../src/providers/paper'
import { memoryKv, Store } from '../src/store'
import { handle } from '../src/index'

// Stand-in for Hyperliquid's public info API.
function fakeInfo(prices: Record<string, number>) {
  const coins = Object.keys(prices)
  return {
    metaAndAssetCtxs: async () =>
      [
        { universe: coins.map(name => ({ name, szDecimals: 4 })) },
        coins.map(c => ({ markPx: String(prices[c]), prevDayPx: String(prices[c] * 0.98) })),
      ] as never,
    candleSnapshot: async () => [{ c: '1' }, { c: '2' }] as never,
  }
}

describe('paper trading provider', () => {
  test('starts with $10,000, no positions, live prices', async () => {
    const p = createPaperProvider({
      store: new Store(memoryKv()),
      info: fakeInfo({ ETH: 3000, BTC: 90000, SOL: 150 }),
    })
    const s = await p.getState()
    assert.equal(s.network, 'paper')
    assert.equal(s.accountValue, PAPER_START_USD)
    assert.deepEqual(s.positions, [])
    assert.equal(s.market.length, 3)
    assert.equal(Math.round(s.market[0].changePct * 100) / 100, 2.04)
  })

  test('fills at the live price and keeps the account in the store', async () => {
    const store = new Store(memoryKv())
    const prices = { ETH: 3000, BTC: 90000, SOL: 150 }
    const base = { coin: 'ETH', refPrice: 0, label: '', detail: '' }
    const p = createPaperProvider({ store, info: fakeInfo(prices) })
    const res = await p.placeOrder({ ...base, isBuy: true, size: 0.1, reduceOnly: false })
    assert.deepEqual(res, { ok: true, message: 'Paper fill 0.1 ETH @ 3000' })

    prices.ETH = 3100 // the market moves
    const again = createPaperProvider({ store, info: fakeInfo(prices) }) // new request, same store
    const s = await again.getState()
    assert.equal(s.positions[0].pnl.toFixed(2), '10.00')
    await again.placeOrder({ ...base, isBuy: false, size: 0.1, reduceOnly: true })
    // +$10 on the trade, minus Hyperliquid's 0.045 % taker fee on both fills.
    const state = await again.getState()
    assert.equal(
      state.accountValue.toFixed(2),
      (10_010 - 0.1 * 3000 * 0.00045 - 0.1 * 3100 * 0.00045).toFixed(2),
    )
    assert.equal(state.fills?.length, 2)
    assert.equal(state.fills?.[0].closedPnl.toFixed(2), '10.00')
  })

  test('PAPER=1 needs no wallet', async () => {
    const res = await handle(new Request('https://api.test/api/health'), { PAPER: '1' })
    assert.deepEqual(await res.json(), { ok: true, network: 'paper' })
  })
})

describe('paper account realism', () => {
  const ctxInfo = (prices: Record<string, number>, funding = 0.0001) => {
    const coins = Object.keys(prices)
    return {
      metaAndAssetCtxs: async () =>
        [
          { universe: coins.map(name => ({ name, szDecimals: 2, maxLeverage: 25 })) },
          coins.map(c => ({
            markPx: String(prices[c]),
            prevDayPx: String(prices[c] * 0.95),
            funding: String(funding),
            openInterest: '1000',
            dayNtlVlm: '5000000',
          })),
        ] as never,
      candleSnapshot: async () => [] as never,
    }
  }

  test('markets carry funding, open interest, volume and max leverage', async () => {
    const p = createPaperProvider({ store: new Store(memoryKv()), info: ctxInfo({ ETH: 3000, HYPE: 30 }) })
    const eth = (await p.getState()).market.find(m => m.coin === 'ETH')!
    assert.deepEqual(
      { funding: eth.funding, oi: eth.openInterestUsd, vol: eth.volumeUsd, max: eth.maxLeverage },
      { funding: 0.0001, oi: 3_000_000, vol: 5_000_000, max: 25 },
    )
  })

  test("demo account: positions opened 24 h ago at yesterday's price, funding accrued, liq estimated", async () => {
    let now = 1_800_000_000_000
    const p = createPaperProvider({
      store: new Store(memoryKv()),
      info: ctxInfo({ ETH: 3000, BTC: 90000, SOL: 150, HYPE: 30 }),
      now: () => now,
    })
    const res = await p.reset!(true)
    assert.match(res.message, /4 positions/)
    const s = await p.getState()
    const eth = s.positions.find(x => x.coin === 'ETH')!
    assert.equal(eth.entry, 2850) // yesterday's price
    assert.equal(eth.leverage, 10)
    // Long 0.7 ETH at a +0.01 %/h rate for 24 h pays funding.
    assert.equal(eth.funding!.toFixed(2), (-0.7 * 3000 * 0.0001 * 24).toFixed(2))
    // Isolated 10x, maintenance 2 % at 25x max: liq = 2850 × 0.9 / 0.98.
    assert.equal(eth.liq!.toFixed(1), ((2850 * 0.9) / 0.98).toFixed(1))
    const sol = s.positions.find(x => x.coin === 'SOL')!
    assert.ok(sol.size < 0 && sol.funding! > 0) // shorts receive positive funding
    assert.equal(s.fills?.length, 4)
    assert.ok(s.marginUsed! > 0 && s.available! < s.accountValue)
    assert.ok(s.fees! > 0)
    // Funding keeps accruing between reads, without writes.
    now += 3_600_000
    const later = (await p.getState()).positions.find(x => x.coin === 'ETH')!
    assert.ok(later.funding! < eth.funding!)

    await p.reset!(false)
    assert.deepEqual((await p.getState()).positions, [])
  })
})
