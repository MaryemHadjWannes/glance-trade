import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { toEnglish } from '../src/domain/i18n'
import { parseIntent } from '../src/domain/intent'

const intent = (t: string) => parseIntent(toEnglish(t))

describe('French voice commands', () => {
  test('close, open, sizes with a decimal comma and spaced thousands', () => {
    assert.deepEqual(intent('Ferme la moitié de mon ETH'), { kind: 'close', coin: 'ETH', fraction: 0.5 })
    assert.deepEqual(intent('Achète 0,1 ETH'), { kind: 'open', side: 'long', coin: 'ETH', size: 0.1 })
    assert.deepEqual(intent('vends 200 dollars de SOL'), {
      kind: 'open',
      side: 'short',
      coin: 'SOL',
      usd: 200,
    })
    assert.deepEqual(intent('stop à 3 300 objectif 3 600'), { kind: 'protect', sl: 3300, tp: 3600 })
  })

  test('stops, news, share', () => {
    assert.deepEqual(intent('stop au point mort'), { kind: 'protect', sl: 'breakeven' })
    assert.deepEqual(intent('supprime le stop'), { kind: 'protect', clear: true })
    assert.deepEqual(intent('actus sur ETH'), { kind: 'news', coin: 'ETH' })
    assert.deepEqual(intent('partage mon BTC'), { kind: 'share', coin: 'BTC' })
  })
})

describe('English is untouched', () => {
  test('same text in, same text out', () => {
    for (const t of ['close half', 'long 0.1 eth', 'stop 3,300 target 3,600', 'share'])
      assert.equal(toEnglish(t), t)
  })
})
