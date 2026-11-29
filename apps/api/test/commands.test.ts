import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { channelKey, coinsIn, parseCommand } from '../src/telegram/commands'

describe('Telegram command parser', () => {
  test('start with and without a code', () => {
    assert.deepEqual(parseCommand('/start 482913'), { type: 'start', code: '482913' })
    assert.deepEqual(parseCommand('/start'), { type: 'start', code: undefined })
    assert.deepEqual(parseCommand('/start hello'), { type: 'start', code: undefined })
  })

  test('commands addressed to the bot in a group', () => {
    assert.deepEqual(parseCommand('/propose@GlanceTradeBot close half ETH'), {
      type: 'propose',
      text: 'close half ETH',
    })
  })

  test('alerts in several spellings', () => {
    const want = { type: 'alert', coin: 'ETH', above: true, price: 3400 }
    assert.deepEqual(parseCommand('/alert ETH > 3400'), want)
    assert.deepEqual(parseCommand('/alert eth above 3,400'), want)
    assert.deepEqual(parseCommand('/alert ETH>3.4k'), want)
    assert.deepEqual(parseCommand('/alert BTC below 90000'), {
      type: 'alert',
      coin: 'BTC',
      above: false,
      price: 90000,
    })
  })

  test('bad input falls back to help or is ignored', () => {
    assert.deepEqual(parseCommand('/alert ETH soon'), { type: 'help' })
    assert.deepEqual(parseCommand('/propose'), { type: 'help' })
    assert.deepEqual(parseCommand('/whatever'), { type: 'help' })
    assert.deepEqual(parseCommand(''), { type: 'ignore' })
    assert.deepEqual(parseCommand('/watch not a channel!'), { type: 'help' })
    assert.deepEqual(parseCommand('/filter some'), { type: 'help' })
  })

  test('forwarded posts become notes, whatever they say', () => {
    assert.deepEqual(parseCommand('/propose buy', true), { type: 'forward', text: '/propose buy' })
  })

  test('plain text is chat, kept for the glasses and the digest', () => {
    assert.deepEqual(parseCommand('gm everyone'), { type: 'chat', text: 'gm everyone' })
  })

  test('digest, channels and filter commands', () => {
    assert.deepEqual(parseCommand('/digest'), { type: 'digest' })
    assert.deepEqual(parseCommand('/watch @CryptoNews'), { type: 'watch', channel: 'cryptonews' })
    assert.deepEqual(parseCommand('/unwatch https://t.me/CryptoNews'), {
      type: 'unwatch',
      channel: 'cryptonews',
    })
    assert.deepEqual(parseCommand('/watch -1001234567890'), { type: 'watch', channel: '-1001234567890' })
    assert.deepEqual(parseCommand('/channels'), { type: 'channels' })
    assert.deepEqual(parseCommand('/filter coins'), { type: 'filter', mode: 'coins' })
  })

  test('coin mentions are whole words, any case, with $ or #', () => {
    assert.deepEqual(coinsIn('$eth looks weak, #SOL strong', ['ETH', 'SOL', 'BTC']), ['ETH', 'SOL'])
    assert.deepEqual(coinsIn('Bethany sold everything', ['ETH', 'SOL']), [])
    assert.equal(channelKey('bad name!'), undefined)
  })
})
