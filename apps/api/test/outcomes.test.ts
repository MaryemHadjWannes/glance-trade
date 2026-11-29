import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { OddsResponse } from '@hl-glance/shared'
import { handle } from '../src/index'
import {
  createAutoOdds,
  createHyperliquidOutcomes,
  describe as describeOutcome,
  expiryIso,
  HL_INFO,
  matches,
  parseOutcomes,
} from '../src/predictions/outcomes'
import { createPolymarket } from '../src/predictions/polymarket'
import { parseBetPlan } from '../src/requests'
import { createMockProvider } from '../src/providers/mock'
import { memoryKv, Store } from '../src/store'

const NOW = Date.parse('2026-11-23T20:00:00Z')

// Shapes from the outcomeMeta and allMids docs (Chainstack, QuickNode, GoldRush).
const META = {
  outcomes: [
    {
      outcome: 33246,
      name: 'Recurring',
      description: 'class:priceBinary|underlying:BTC|expiry:20261124-0600|targetPrice:73567|period:1d',
      sideSpecs: [{ name: 'Yes' }, { name: 'No' }],
      quoteToken: 'USDC',
    },
    {
      outcome: 26822,
      name: 'template:binaryPrice',
      description:
        'perp:ETH|priceDescription:the Pyth ETH/USD price|seconds:90|threshold:2900|time:20261125-0800',
      sideSpecs: [{ name: 'template:Yes' }, { name: 'template:No' }],
      quoteToken: 'USDC',
      venue: 'skew',
    },
    // Expired: left out.
    {
      outcome: 100,
      name: 'Recurring',
      description: 'class:priceBinary|underlying:BTC|expiry:20261120-0600|targetPrice:70000|period:1d',
    },
    // Part of a question with named answers.
    { outcome: 501, name: 'Cut 25 bps', description: 'expiry:20261210-1900' },
    // No price: left out.
    { outcome: 777, name: 'Will it snow in Dubai?', description: '' },
    // Nameless bucket: cannot be put in words.
    { outcome: 900, name: 'Recurring', description: 'class:priceBucket|underlying:BTC' },
  ],
  questions: [{ question: 1, name: 'Fed decision in December', namedOutcomes: [501], fallbackOutcome: 502 }],
}
const MIDS = {
  BTC: '91000',
  '#332460': '0.62',
  '#268221': '0.71',
  '#1000': '0.5',
  '#5010': '0.88',
  '#9000': '0.4',
}

describe('Hyperliquid outcome markets (HIP-4)', () => {
  test('descriptions become short questions', () => {
    assert.equal(expiryIso('20261124-0600'), '2026-11-24T06:00:00Z')
    assert.equal(expiryIso('soon'), undefined)
    assert.deepEqual(describeOutcome(META.outcomes[0]!), {
      question: 'BTC above $73,567 · Nov 24 06:00 UTC?',
      endDate: '2026-11-24T06:00:00Z',
    })
    assert.equal(describeOutcome(META.outcomes[1]!)?.question, 'ETH above $2,900 · Nov 25 08:00 UTC?')
    assert.equal(describeOutcome(META.outcomes[5]!), undefined)
  })

  test('live YES prices, soonest first; expired, unpriced and nameless markets left out', () => {
    const markets = parseOutcomes(META, MIDS, NOW)
    assert.deepEqual(
      markets.map(m => [m.id, m.yes]),
      [
        ['h33246', 0.62],
        ['h26822', 1 - 0.71], // YES from the NO mid
        ['h501', 0.88],
      ],
    )
    assert.equal(markets[2]!.question, 'Fed decision in December: Cut 25 bps')
    for (const m of markets) assert.ok(m.question.length <= 40, m.question)
  })

  test('spoken coin names find the tickers', () => {
    assert.ok(matches('BTC above $73,567 · Nov 24 06:00 UTC?', 'bitcoin'))
    assert.ok(matches('ETH above $2,900 · Nov 25 08:00 UTC?', 'ethereum'))
    assert.ok(!matches('ETH above $2,900 · Nov 25 08:00 UTC?', 'bitcoin'))
  })

  test('reads outcomeMeta, allMids and the YES candles from the info API', async () => {
    const calls: string[] = []
    const f = (async (url: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(String(url), HL_INFO.testnet)
      const body = JSON.parse(String(init?.body)) as { type: string; req?: { coin: string } }
      calls.push(body.type + (body.req ? ` ${body.req.coin}` : ''))
      const out =
        body.type === 'outcomeMeta'
          ? META
          : body.type === 'allMids'
            ? MIDS
            : [{ c: '0.55' }, { c: '0.60' }, { c: '0.62' }]
      return new Response(JSON.stringify(out))
    }) as typeof fetch
    const hl = createHyperliquidOutcomes(f, { network: 'testnet', now: () => NOW })
    assert.equal(hl.name, 'hyperliquid')
    assert.deepEqual(
      (await hl.list('btc')).map(m => m.id),
      ['h33246'],
    )
    const m = await hl.get('h501')
    assert.equal(m?.yes, 0.88)
    assert.equal(await hl.get('512345'), undefined)
    assert.deepEqual(await hl.history(m!), [0.55, 0.6, 0.62])
    assert.ok(calls.includes('candleSnapshot #5010'))
  })

  test('outcome ids pass bet validation', () => {
    const plan = parseBetPlan({ bet: { marketId: 'h33246', side: 'yes', usd: 10, price: 0.62 } }.bet)
    assert.equal(plan.marketId, 'h33246')
  })
})

describe('auto: Polymarket, else Hyperliquid outcomes', () => {
  const hlFetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const type = (JSON.parse(String(init?.body)) as { type: string }).type
    return new Response(JSON.stringify(type === 'outcomeMeta' ? META : type === 'allMids' ? MIDS : []))
  }) as typeof fetch

  test('falls back when Polymarket is unreachable, and routes ids to their source', async () => {
    let polyCalls = 0
    const unreachable = (async () => {
      polyCalls++
      throw new TypeError('fetch failed')
    }) as typeof fetch
    const auto = createAutoOdds(
      createPolymarket(unreachable),
      createHyperliquidOutcomes(hlFetch, { now: () => Date.now() }),
    )
    const markets = await auto.list()
    assert.equal(auto.name, 'hyperliquid')
    assert.ok(markets.length > 0)
    await auto.list()
    assert.equal(polyCalls, 1, 'Polymarket is not retried for a few minutes')
    assert.ok(await auto.get(markets[0]!.id))
  })

  test('GET /api/odds with ODDS_SOURCE=hyperliquid', async () => {
    const res = await handle(
      new Request('https://api.test/api/odds', { headers: { 'x-app-token': 's' } }),
      { PAPER: '1', APP_TOKEN: 's', ODDS_SOURCE: 'hyperliquid' },
      { provider: createMockProvider(), store: new Store(memoryKv()), fetch: hlFetch },
    )
    const odds = (await res.json()) as OddsResponse
    assert.equal(odds.source, 'hyperliquid')
    assert.ok(odds.markets.every(m => m.id.startsWith('h')))
  })
})
