import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { parseIntent } from '../src/domain/intent'

describe('parseIntent', () => {
  test('close commands', () => {
    assert.deepEqual(parseIntent('Close half my ETH.'), { kind: 'close', coin: 'ETH', fraction: 0.5 })
    assert.deepEqual(parseIntent('close'), { kind: 'close', coin: undefined, fraction: 1 })
    assert.deepEqual(parseIntent('close a quarter of bitcoin'), {
      kind: 'close',
      coin: 'BTC',
      fraction: 0.25,
    })
    assert.deepEqual(parseIntent('take profit 30% on solana'), { kind: 'close', coin: 'SOL', fraction: 0.3 })
  })

  test('open commands', () => {
    assert.deepEqual(parseIntent('Long 0.1 ETH'), { kind: 'open', side: 'long', coin: 'ETH', size: 0.1 })
    assert.deepEqual(parseIntent('short 200 dollars of sol'), {
      kind: 'open',
      side: 'short',
      coin: 'SOL',
      usd: 200,
    })
    assert.deepEqual(parseIntent('buy ethereum'), { kind: 'open', side: 'long', coin: 'ETH' })
    assert.deepEqual(parseIntent('sell two sol'), { kind: 'open', side: 'short', coin: 'SOL', size: 2 })
  })

  test('common mishearings map to the right market', () => {
    assert.deepEqual(parseIntent('close soul'), { kind: 'close', coin: 'SOL', fraction: 1 })
  })

  test('anything else is unknown', () => {
    assert.equal(parseIntent('what is the weather').kind, 'unknown')
    assert.equal(parseIntent('   ').kind, 'unknown')
  })
})

describe('parseIntent: stops, targets, share', () => {
  test('stop and target phrases', () => {
    assert.deepEqual(parseIntent('stop at breakeven'), { kind: 'protect', sl: 'breakeven' })
    assert.deepEqual(parseIntent('move my stop to break even on ETH'), {
      kind: 'protect',
      coin: 'ETH',
      sl: 'breakeven',
    })
    assert.deepEqual(parseIntent('stop 3,300 target 3,600'), { kind: 'protect', sl: 3300, tp: 3600 })
    assert.deepEqual(parseIntent('take profit at 3600'), { kind: 'protect', tp: 3600 })
    assert.deepEqual(parseIntent('tp 200 sol'), { kind: 'protect', coin: 'SOL', tp: 200 })
    assert.deepEqual(parseIntent('cancel the stops on eth'), { kind: 'protect', coin: 'ETH', clear: true })
  })

  test('"take profit 30%" stays a partial close', () => {
    assert.deepEqual(parseIntent('take profit 30% on sol'), { kind: 'close', coin: 'SOL', fraction: 0.3 })
  })

  test('share', () => {
    assert.deepEqual(parseIntent('share eth'), { kind: 'share', coin: 'ETH' })
    assert.deepEqual(parseIntent('post my SOL'), { kind: 'share', coin: 'SOL' })
    assert.equal(parseIntent('close half').kind, 'close')
  })
})

describe('parseIntent: more markets', () => {
  test('HYPE and other liquid perps by name', () => {
    assert.deepEqual(parseIntent('long 50 dollars of hype'), {
      kind: 'open',
      side: 'long',
      coin: 'HYPE',
      usd: 50,
    })
    assert.equal((parseIntent('short dogecoin') as { coin?: string }).coin, 'DOGE')
    assert.equal((parseIntent('share avalanche') as { coin?: string }).coin, 'AVAX')
  })
})

describe('parseIntent: news', () => {
  test('"news" and "news on ETH"', () => {
    assert.deepEqual(parseIntent('news'), { kind: 'news' })
    assert.deepEqual(parseIntent('any news on ethereum?'), { kind: 'news', coin: 'ETH' })
    assert.deepEqual(parseIntent('headlines BTC'), { kind: 'news', coin: 'BTC' })
  })
})
