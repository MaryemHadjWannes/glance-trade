import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { AccountState } from '@hl-glance/shared'
import { parseIntent } from '../src/domain/intent'
import { toEnglish } from '../src/domain/i18n'
import { answerQuestion } from '../src/domain/answer'

const ask = (text: string) => parseIntent(toEnglish(text))

const state: AccountState = {
  network: 'paper',
  accountValue: 10_412.5,
  totalPnl: 412.5,
  available: 8_100,
  marginUsed: 2_312.5,
  realizedPnl: -12.4,
  fees: 6.75,
  positions: [
    {
      coin: 'ETH',
      size: 1.2,
      entry: 3000,
      mark: 3300,
      pnl: 360,
      pnlPct: 50,
      leverage: 5,
      liq: 2450,
      funding: -1.2,
    },
    { coin: 'SOL', size: -10, entry: 150, mark: 144.75, pnl: 52.5, pnlPct: 17.5, leverage: 5, liq: 178 },
  ],
  market: [
    { coin: 'ETH', price: 3300, changePct: 2.4, funding: 0.0000125 },
    { coin: 'BTC', price: 96934, changePct: -0.8, funding: -0.00001 },
    { coin: 'SOL', price: 144.75, changePct: 0.1 },
  ],
} as AccountState

describe('questions by voice', () => {
  test('recognizes account questions in English and French', () => {
    for (const q of [
      'how much is in my account',
      "what's my balance",
      'combien sur mon compte',
      'quel est mon solde',
    ]) {
      assert.deepEqual(ask(q), { kind: 'ask', topic: 'account' }, q)
    }
  })

  test('recognizes market and position questions', () => {
    assert.deepEqual(ask('what is the eth price'), { kind: 'ask', topic: 'price', coin: 'ETH' })
    assert.deepEqual(ask('prix du bitcoin'), { kind: 'ask', topic: 'price', coin: 'BTC' })
    assert.deepEqual(ask("what's my pnl"), { kind: 'ask', topic: 'pnl' })
    assert.deepEqual(ask('mes gains'), { kind: 'ask', topic: 'pnl' })
    assert.deepEqual(ask('how is my eth position'), { kind: 'ask', topic: 'position', coin: 'ETH' })
    assert.deepEqual(ask('where is my liquidation'), { kind: 'ask', topic: 'liq' })
    assert.deepEqual(ask('sol funding'), { kind: 'ask', topic: 'funding', coin: 'SOL' })
    assert.deepEqual(ask('what fees did i pay'), { kind: 'ask', topic: 'fees' })
    assert.deepEqual(ask('price?'), { kind: 'ask', topic: 'price' })
  })

  test('orders stay orders', () => {
    assert.equal(ask('long 0.1 eth').kind, 'open')
    assert.equal(ask('close half').kind, 'close')
    assert.equal(ask('solde ma position eth').kind, 'close')
    assert.equal(ask('take profit at 4000').kind, 'protect')
    assert.equal(ask('stop at breakeven').kind, 'protect')
    assert.equal(ask('eth news').kind, 'news')
  })

  test('answers from the live account', () => {
    const a = (q: string, sel?: string) => answerQuestion(ask(q) as never, state, sel)
    assert.equal(
      a('how much is in my account'),
      'Your account is worth $10,413. Available $8,100, margin used $2,313. Unrealized PnL +$412.50 on 2 positions.',
    )
    assert.match(
      a("what's my pnl"),
      /^Unrealized PnL \+\$412\.50 on 2 positions\. Best ETH \+\$360\.00, worst SOL \+\$52\.50\./,
    )
    assert.match(
      a('how is my eth position'),
      /ETH: long 1\.2 at 3,000, now 3,300\. PnL \+\$360\.00 \(ROE \+50\.0%\), liquidation ~2,450\./,
    )
    assert.match(a('price?', 'BTC'), /^BTC is 96,934, -0\.8% in 24 h\. Funding -8\.8% a year\.$/)
    assert.match(a('where is my liquidation'), /^SOL liquidation ~178/)
    assert.match(a('eth funding'), /longs pay shorts\. Your ETH position paid \$1\.20\./)
    assert.equal(a('my positions'), '2 open: ETH long 1.2 +$360.00, SOL short 10 +$52.50.')
    assert.match(a('what is the btc price'), /BTC is/)
  })

  test('Whisper-style French: curly apostrophes, elisions, "my"', () => {
    assert.deepEqual(ask('Combien j’ai sur mon compte ?'), { kind: 'ask', topic: 'account' })
    assert.deepEqual(ask("Quel est le prix de l'Ethereum ?"), { kind: 'ask', topic: 'price', coin: 'ETH' })
    assert.deepEqual(ask("Le funding de l'ETH ?"), { kind: 'ask', topic: 'funding', coin: 'ETH' })
    assert.deepEqual(ask('Où est ma liquidation ?'), { kind: 'ask', topic: 'liq' })
    assert.deepEqual(ask('Mets un stop au prix d’entrée'), { kind: 'protect', sl: 'breakeven' })
  })

  test('what a word means, in English and French', () => {
    for (const q of ['what does stop mean', 'what is a stop?', "C'est quoi un stop ?"]) {
      assert.deepEqual(ask(q), { kind: 'ask', topic: 'define', term: 'stop' }, q)
    }
    assert.deepEqual(ask('explain funding'), { kind: 'ask', topic: 'define', term: 'funding' })
    assert.deepEqual(ask("c'est quoi le levier"), { kind: 'ask', topic: 'define', term: 'leverage' })
    // With a coin or "my", it is about your numbers.
    assert.equal((ask("what's the eth funding") as { topic: string }).topic, 'funding')
    assert.equal((ask('where is my liquidation') as { topic: string }).topic, 'liq')
    assert.match(answerQuestion(ask('what is a stop') as never, state), /^Stop \(SL\): Stop-loss/)
  })
})
