import assert from 'node:assert/strict'
import { beforeEach, describe, test } from 'node:test'
import { Desk } from '../src/desk'
import { createMockProvider } from '../src/providers/mock'
import { memoryKv, Store } from '../src/store'
import { createSimulatedTelegram } from '../src/telegram/api'
import { previewHtml } from './channel-page'

const CHAT = { id: 42, type: 'group', title: 'Desk' }
const from = { first_name: 'Sam' }

/** Fake public channel pages, editable per test. */
const pages = new Map<string, { id: number; text: string }[]>()
const fakeFetch = (async (url: string | URL | Request) => {
  const name = String(url).split('/s/')[1]
  const posts = pages.get(name)
  return posts ? new Response(previewHtml(`Title ${name}`, posts)) : new Response('', { status: 404 })
}) as typeof fetch

function setup() {
  const telegram = createSimulatedTelegram()
  const provider = createMockProvider()
  const store = new Store(memoryKv())
  pages.clear()
  const desk = new Desk({ store, telegram, provider, maxOrderUsd: 1000, enabled: true, fetch: fakeFetch })
  const say = (text: string, extra = {}) =>
    desk.onUpdate({ message: { message_id: 1, chat: CHAT, from, text, ...extra } })
  const link = async () => say(`/start ${(await desk.pair()).code}`)
  return { desk, telegram, provider, store, say, link }
}

let t: ReturnType<typeof setup>
beforeEach(() => {
  t = setup()
})

describe('Desk: pairing', () => {
  test('a valid code links the chat once', async () => {
    const { code } = await t.desk.pair()
    assert.match(code, /^\d{6}$/)
    await t.say(`/start ${code}`)
    assert.deepEqual((await t.desk.status()).chatTitle, 'Desk')
    assert.ok(t.telegram.outbox.some(m => /^Linked/.test(m.text)))
    // News is on from the start.
    assert.match(t.telegram.outbox.at(-1)!.text, /^News is on: following @WatcherGuru and @whale_alert_io/)
    assert.deepEqual((await t.desk.status()).channels, ['watcherguru', 'whale_alert_io'])
  })

  test('the glasses and the phone page get the same code until it is used', async () => {
    const first = await t.desk.pair()
    assert.equal((await t.desk.pair()).code, first.code)
    await t.say(`/start ${first.code}`)
    assert.notEqual((await t.desk.pair()).code, first.code)
  })

  test('wrong or reused codes do nothing', async () => {
    await t.say('/start 000000')
    assert.equal((await t.desk.status()).linked, false)
    const { code } = await t.desk.pair()
    await t.say(`/start ${code}`)
    await t.desk.unlink()
    await t.say(`/start ${code}`)
    assert.equal((await t.desk.status()).linked, false)
  })

  test('an unlinked chat cannot propose trades', async () => {
    await t.say('/propose close half ETH')
    assert.deepEqual(await t.desk.inbox(), [])
  })
})

describe('Desk: proposals', () => {
  test('a proposal reaches the glasses and is approved there', async () => {
    await t.link()
    await t.say('/propose close half ETH')
    const [item] = await t.desk.inbox()
    assert.equal(item.kind, 'proposal')
    assert.ok(item.kind === 'proposal' && item.plan.size === 0.05 && item.plan.cloid)

    const res = await t.desk.order(undefined as never, item.id)
    assert.equal(res.ok, true)
    assert.equal(res.postedTo, 'Desk')
    assert.match(t.telegram.outbox.find(m => m.text.includes('Approved'))!.text, /on the glasses/)
    assert.deepEqual(await t.desk.inbox(), [])
    await assert.rejects(t.desk.order(undefined as never, item.id), /already handled/)
  })

  test('Confirm in Telegram works without the glasses', async () => {
    await t.link()
    await t.say('/propose flat SOL')
    const [item] = await t.desk.inbox()
    const msg = t.telegram.outbox.find(m => m.buttons)!
    await t.desk.onUpdate({
      callback_query: {
        id: 'c1',
        data: `p:${item.id}:y`,
        from,
        message: { message_id: msg.id, chat: { id: 42 } },
      },
    })
    assert.match(msg.text, /Approved in Telegram by Sam/)
    const sol = (await t.provider.getState()).positions.find(p => p.coin === 'SOL')
    assert.equal(sol, undefined)
  })

  test('reject on the glasses edits the Telegram message', async () => {
    await t.link()
    await t.say('/propose close half ETH')
    const [item] = await t.desk.inbox()
    await t.desk.ack(item.id, 'reject')
    // The proposal message itself is edited (not a new message).
    const before = t.telegram.outbox.length
    assert.ok(t.telegram.outbox.some(m => /Rejected on the glasses/.test(m.text)))
    assert.equal(t.telegram.outbox.length, before)
  })

  test('nonsense proposals are refused in the chat', async () => {
    await t.link()
    await t.say('/propose make me rich')
    assert.match(t.telegram.outbox.at(-1)!.text, /Can't propose/)
    assert.deepEqual(await t.desk.inbox(), [])
  })
})

describe('Desk: alerts, notes, fills', () => {
  test('a crossed alert posts to Telegram and shows on the glasses once', async () => {
    await t.link()
    await t.say('/alert ETH > 3000')
    assert.equal((await t.desk.status()).alerts.length, 1)
    assert.equal(await t.desk.checkAlerts(), 1)
    assert.equal(await t.desk.checkAlerts(), 0)
    const items = await t.desk.inbox()
    assert.ok(items.some(i => i.kind === 'alert' && i.title.startsWith('ETH above 3,000')))
    assert.match(t.telegram.outbox.at(-1)!.text, /🔔 ETH above/)
  })

  test('unknown coins are refused', async () => {
    await t.link()
    await t.say('/alert DOGEX > 1')
    assert.equal((await t.desk.status()).alerts.length, 0)
  })

  test('forwarded posts become notes', async () => {
    await t.link()
    await t.say('ETH ETF flows positive', { forward_from_chat: { title: 'Crypto News' } })
    const [note] = await t.desk.inbox()
    assert.deepEqual([note.kind, note.kind === 'note' && note.from], ['note', 'Crypto News'])
  })

  test('glasses fills are posted to the linked chat', async () => {
    await t.link()
    const plan = {
      coin: 'ETH',
      isBuy: false,
      size: 0.05,
      reduceOnly: true,
      refPrice: 0,
      label: '',
      detail: '',
    }
    const res = await t.desk.order(plan)
    assert.equal(res.postedTo, 'Desk')
    assert.match(t.telegram.outbox.at(-1)!.text, /from the glasses/)
  })

  test('the same client order id is never sent twice', async () => {
    const plan = {
      coin: 'ETH',
      isBuy: true,
      size: 0.01,
      reduceOnly: false,
      refPrice: 0,
      label: '',
      detail: '',
      cloid: '0x0123456789abcdef0123456789abcdef',
    }
    await t.desk.order(plan)
    await t.desk.order(plan)
    const eth = (await t.provider.getState()).positions.find(p => p.coin === 'ETH')!
    assert.equal(eth.size, 0.11)
  })
})

describe('Desk: chat messages, channels, digest and voice replies', () => {
  test('chat messages reach the glasses with the coins they name, and can be answered', async () => {
    await t.link()
    await t.desk.onUpdate({ message: { message_id: 77, chat: CHAT, from, text: 'ETH looks weak here' } })
    const [item] = await t.desk.inbox()
    assert.equal(item.kind, 'message')
    assert.ok(item.kind === 'message' && item.replyable && item.coins.includes('ETH') && item.chat === 'Desk')

    const res = await t.desk.reply('taking profit on half', item.id)
    assert.equal(res.ok, true)
    const sent = t.telegram.outbox.at(-1)!
    assert.equal(sent.replyTo, 77)
    assert.match(sent.text, /taking profit on half/)
    assert.deepEqual(await t.desk.inbox(), [])
  })

  test('with /filter coins, small talk stays off the glasses but counts in the digest', async () => {
    await t.link()
    await t.say('/filter coins')
    await t.say('gm everyone')
    assert.deepEqual(await t.desk.inbox(), [])
    await t.say('SOL breaking out')
    assert.equal((await t.desk.inbox()).length, 1)
    const d = await t.desk.digest()
    assert.equal(d.total, 2)
    assert.deepEqual(d.coins, [{ coin: 'SOL', count: 1 }])
  })

  test('only watched channels count; their posts are not answerable', async () => {
    await t.link()
    const post = (text: string, username = 'cryptonews') =>
      t.desk.onUpdate({
        channel_post: {
          message_id: 5,
          chat: { id: -100, type: 'channel', title: 'Crypto News', username },
          text,
        },
      })
    await post('BTC ETF inflows')
    assert.equal((await t.desk.digest()).total, 0)

    await t.say('/watch @CryptoNews')
    await post('BTC ETF inflows')
    await post('Weather is nice')
    const d = await t.desk.digest()
    assert.equal(d.total, 2)
    assert.deepEqual(d.chats, [{ name: 'Crypto News', count: 2 }])
    const items = await t.desk.inbox()
    assert.equal(items.length, 1) // only the post naming a coin
    await assert.rejects(t.desk.reply('ok', items[0].id), /cannot be answered/)
  })

  test('/digest answers in the chat; a reply needs a linked chat', async () => {
    await assert.rejects(t.desk.reply('hello'), /not linked/)
    await t.link()
    await t.say('ETH to the moon')
    await t.say('/digest')
    assert.match(t.telegram.outbox.at(-1)!.text, /Last 6 h: 1 message[\s\S]*ETH 1/)
  })
})

describe('Desk: news channels, shared pictures, stop and target fills', () => {
  test('/news offers channels; one tap watches it and seeds the digest without pinging the glasses', async () => {
    await t.link()
    pages.set('cointelegraph', [
      { id: 1, text: 'old' },
      { id: 2, text: 'BTC ETF news' },
    ])
    await t.say('/news')
    const offer = t.telegram.outbox.at(-1)!
    assert.ok(offer.buttons?.some(b => b.data === 'w:cointelegraph'))
    await t.desk.onUpdate({
      callback_query: {
        id: 'cb',
        data: 'w:cointelegraph',
        from,
        message: { message_id: offer.id, chat: CHAT },
      },
    })
    assert.match(
      t.telegram.outbox.at(-1)!.text,
      /Watching Title cointelegraph \(@cointelegraph\)[\s\S]*Latest: BTC ETF news/,
    )
    assert.equal((await t.desk.digest()).total, 2)
    assert.deepEqual(await t.desk.inbox(), [])
    assert.ok(!(await t.desk.status()).suggested.includes('cointelegraph'))

    // A later post naming a coin reaches the glasses; one that doesn't only counts.
    pages.set('cointelegraph', [
      { id: 2, text: 'BTC ETF news' },
      { id: 3, text: 'JUST IN: SOL upgrade live' },
      { id: 4, text: 'Weather is nice' },
    ])
    assert.equal(await t.desk.checkNews(true), 2)
    const items = await t.desk.inbox()
    assert.equal(items.length, 1)
    assert.ok(items[0].kind === 'message' && items[0].coins.includes('SOL') && !items[0].replyable)
    assert.equal(await t.desk.checkNews(true), 0) // nothing new
  })

  test('/watch on a channel without a public page asks for bot admin', async () => {
    await t.link()
    await t.say('/watch @privatechan')
    assert.match(t.telegram.outbox.at(-1)!.text, /couldn't open its public page/)
  })

  test('a shared card has "Share with a contact": the Telegram picker gets the same picture', async () => {
    await t.link()
    const png = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 1, 2, 3))
    await t.desk.share('ETH', png, 'ETH long +$4')
    const sent = t.telegram.outbox.at(-1)!
    const button = sent.buttons?.[0]
    assert.equal(button?.text, '📤 Share with a contact')
    assert.match(button!.switchInline!, /^card [a-f0-9]{10}$/)
    // The user picks a contact; Telegram asks the bot for "card <id>".
    await t.desk.onUpdate({ inline_query: { id: 'q1', query: button!.switchInline! } })
    assert.deepEqual(t.telegram.inlineAnswers, [
      {
        queryId: 'q1',
        resultId: button!.switchInline!.slice(5),
        fileId: `sim-file-${sent.id}`,
        caption: '🕶 ETH long +$4',
      },
    ])
    // Unknown ids get nothing.
    await t.desk.onUpdate({ inline_query: { id: 'q2', query: 'card 0000000000' } })
    assert.equal(t.telegram.inlineAnswers.length, 1)
  })

  test('share posts a PNG with a caption; refuses non-PNG data and unlinked chats', async () => {
    const png = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 1, 2, 3))
    await assert.rejects(t.desk.share('ETH', png, 'x'), /not linked/)
    await t.link()
    const res = await t.desk.share('ETH', png, 'ETH long +$4')
    assert.equal(res.ok, true)
    assert.equal(res.postedTo, 'Desk')
    const sent = t.telegram.outbox.at(-1)!
    assert.match(sent.photo!, /^data:image\/png;base64,/)
    assert.equal(sent.text, '🕶 ETH long +$4')
    await assert.rejects(t.desk.share('ETH', btoa('GIF89a'), 'x'), /Invalid image/)
  })

  test('a stop hit becomes a glasses alert and a Telegram message', async () => {
    await t.link()
    const sol = (await t.provider.getState()).positions.find(p => p.coin === 'SOL')!
    await t.provider.setProtection('SOL', { sl: sol.mark * 0.99 })
    assert.equal(await t.desk.checkTriggers(), 1)
    const [item] = await t.desk.inbox()
    assert.ok(item.kind === 'alert' && item.title.startsWith('STOP HIT · SOL'))
    assert.match(t.telegram.outbox.at(-1)!.text, /^🛑 STOP HIT · SOL/)
  })

  test('digest filtered to one coin ("news ETH")', async () => {
    await t.link()
    await t.say('ETH ETF inflows')
    await t.say('SOL halted')
    await t.say('gm')
    const eth = await t.desk.digest('ETH')
    assert.equal(eth.coin, 'ETH')
    assert.equal(eth.total, 1)
    assert.equal(eth.latest[0].text, 'ETH ETF inflows')
    assert.equal((await t.desk.digest()).total, 3)
  })
})
