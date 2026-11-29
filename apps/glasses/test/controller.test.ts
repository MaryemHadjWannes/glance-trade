import assert from 'node:assert/strict'
import type { HomeView } from '../src/core/screens'
import { describe, test } from 'node:test'
import type { InboxItem } from '@hl-glance/shared'
import {
  type ControllerDeps,
  CONFIRM_TIMEOUT_MS,
  Controller,
  GUIDE_KEY,
  VIEW_KEY,
  MAX_LISTEN_MS,
  PROPOSAL_TIMEOUT_MS,
  type Store,
} from '../src/core/controller'
import { MenuAction } from '../src/core/screens'
import { structureOf, validate, type ImageSpec, type Layout, type TextBox } from '../src/display/layout'
import { createFakeApi } from './fake-api'

const settle = () => new Promise<void>(r => setTimeout(r, 0))

/** Menu label without its icon: "◆  Account" → "Account". */
const label = (m: { name: string }) => m.name.replace(/^[^\p{L}\d"]+\s+/u, '')

function setup(store?: Store) {
  return setupWith({ store })
}

/** A store where the first-run gesture guide was already seen (most tests start on home). */
function seenGuide(): Store {
  const m = new Map<string, string>([
    [GUIDE_KEY, '1'],
    [VIEW_KEY, 'position'],
  ])
  return { get: k => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }
}

function setupWith(opts: { store?: Store; shareCard?: ControllerDeps['shareCard'] }) {
  const store = opts.store ?? seenGuide()
  const fake = createFakeApi()
  const frames: Layout[] = []
  const mic: boolean[] = []
  let now = 1_000_000
  const timers: (() => void)[] = []
  const c = new Controller({
    api: fake.api,
    render: l => frames.push(l),
    mic: on => mic.push(on),
    store,
    now: () => now,
    shareCard: opts.shareCard,
    // Tests pick the first view through the store; the app itself always opens on Glance.
    startView: (store.get(VIEW_KEY) ?? undefined) as HomeView | undefined,
    schedule: fn => void timers.push(fn),
  })
  const last = () => frames.at(-1)!
  const box = (name: string) =>
    (last().boxes.find(b => b.name === name) as TextBox | undefined)?.content ?? ''
  /** The result screen splits its card into message and stat; "card" reads both. */
  const text = (name: string) =>
    name === 'card' && last().name === 'result'
      ? [box('message'), box('stat')].filter(Boolean).join('\n')
      : box(name)
  const image = (): ImageSpec | undefined => {
    const b = last().boxes.find(x => x.kind === 'image')
    return b?.kind === 'image' ? b.spec : undefined
  }
  /** Runs the scheduled typing steps, like time passing. */
  const runTimers = () => {
    while (timers.length) timers.shift()!()
  }
  return {
    c,
    fake,
    frames,
    mic,
    last,
    text,
    image,
    runTimers,
    advance: (ms: number) => (now += ms),
    now: () => now,
  }
}

const MESSAGE: InboxItem = {
  id: '66666666-6666-4666-8666-666666666666',
  kind: 'message',
  at: 1_000_000,
  from: 'Sam',
  chat: 'Desk',
  text: 'SOL looks heavy, should we trim?',
  coins: ['SOL'],
  replyable: true,
}

const PROPOSAL: InboxItem = {
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'proposal',
  at: 1_000_000,
  from: 'Sam',
  text: 'close half ETH',
  plan: {
    coin: 'ETH',
    isBuy: false,
    size: 0.05,
    reduceOnly: true,
    refPrice: 3412.5,
    label: 'Close 0.05 ETH (50%) @ market?',
    detail: '~ $170.63 · PnL +$1.92',
    cloid: '0x0123456789abcdef0123456789abcdef',
  },
}
const ALERT: InboxItem = {
  id: '22222222-2222-4222-8222-222222222222',
  kind: 'alert',
  at: 1_000_000,
  coin: 'SOL',
  title: 'SOL above 180 ▲',
  body: 'SHORT 4 · +$11.20 · now 182.3',
}

describe('home', () => {
  test('one market per glance: dot-matrix PnL and one card line', async () => {
    const { c, text, image, last } = setup()
    await c.refresh()
    assert.equal(text('hdrL'), 'ETH-PERP · DEMO')
    assert.equal(text('hdrR'), '◆ ◇ ◇')
    assert.deepEqual(image(), {
      type: 'dots',
      label: 'UNREALIZED PNL',
      value: '+$3.83',
      sub: '+5.7%',
      trend: 'up',
    })
    assert.match(text('card'), /^↗ {2}3,412\.5 {3}\+2\.4% +LONG 0\.1 · 5x · \+\$3\.83$/)
    assert.equal(
      last().boxes.find(b => b.name === 'card')?.kind === 'text' &&
        !!(last().boxes.find(b => b.name === 'card') as TextBox).border,
      true,
    )
  })

  test('swipe goes to the next market without rebuilding the page', async () => {
    const { c, frames, text } = setup()
    await c.refresh()
    c.onSwipe(1) // the first gesture also hides the hints (one structural change)
    const structure = structureOf(frames.at(-1)!)
    c.onSwipe(1)
    assert.equal(text('hdrL'), 'BTC-PERP · DEMO')
    assert.equal(structureOf(frames.at(-1)!), structure)
    c.onSwipe(1)
    assert.equal(c.selectedCoin, 'ETH') // wraps around: ETH → SOL → BTC → ETH
  })

  test('first launch shows the gesture guide once; the last market is remembered', async () => {
    const saved = new Map<string, string>()
    const store: Store = { get: k => saved.get(k) ?? null, set: (k, v) => void saved.set(k, v) }
    const first = setup(store)
    await first.c.refresh()
    assert.equal(first.last().name, 'guide')
    assert.equal(first.text('hdrR'), '◆ ◇ ◇ ◇')
    assert.deepEqual(first.image(), { type: 'gesture', gesture: 'tap' })
    first.c.onTap()
    first.c.onTap()
    first.c.onTap()
    assert.equal(first.text('footer'), 'tap: start')
    first.c.onTap()
    // New users land on Glance: date, big clock, account card; the clock is not repeated below.
    assert.equal(first.last().name, 'glance')
    assert.match(first.text('hdrL'), /^\w{3} \d{1,2} \w{3}$/)
    assert.equal(first.image()?.type, 'clock')
    assert.equal(first.text('footer'), 'Telegram · Desk')
    first.c.onSwipe(1) // → market list
    assert.equal(first.last().name, 'markets')
    first.c.onSwipe(1) // → next market

    // Next launch: back on Glance (the home screen), the market choice kept.
    const second = setup(store)
    await second.c.refresh()
    assert.equal(second.last().name, 'glance')
    assert.equal(second.c.selectedCoin, 'SOL')
    second.c.onMenu(MenuAction.ShowHints)
    assert.equal(second.last().name, 'guide')
    assert.equal(second.c.onDoubleTap(), 'back') // skip
    assert.equal(second.last().name, 'glance')
  })

  test('focus mode: messages wait, trade proposals still open', async () => {
    const { c, fake, last, text } = setup()
    await c.refresh()
    c.onMenu(MenuAction.Focus)
    assert.match(text('footer'), /focus$/)
    fake.push(MESSAGE)
    await c.refresh()
    assert.equal(last().name, 'home')
    fake.push(PROPOSAL)
    await c.refresh()
    assert.equal(last().name, 'confirm')
  })

  test('channel news never opens by itself', async () => {
    const { c, fake, last } = setup()
    await c.refresh()
    fake.push({ ...MESSAGE, id: '77777777-7777-4777-8777-777777777777', replyable: false, quiet: true })
    await c.refresh()
    assert.equal(last().name, 'home')
  })

  test('offline: a readable message instead of a black screen', async () => {
    const c = new Controller({
      api: { ...createFakeApi().api, state: () => Promise.reject(new Error('No connection')) },
      render: () => {},
      mic: () => {},
    })
    await c.refresh()
    const footer = c.layout().boxes.find(b => b.name === 'footer') as TextBox
    assert.match(footer.content, /Can't reach the server · No connection/)
  })
})

describe('contextual menu', () => {
  test('browsing screens keep a menu (regression: Account had none)', async () => {
    const { c, last } = setup()
    await c.refresh()
    assert.deepEqual(last().menu.map(label), [
      'Ask or trade',
      'View: Glance',
      'Details',
      'Show chart',
      'Inbox',
      'News digest',
      'Share to Telegram',
      'Trading account',
      'Voice: English',
      'Help',
    ])
    c.onMenu(MenuAction.Account)
    assert.equal(last().name, 'account')
    assert.deepEqual(last().menu.map(label), [
      'Back to markets',
      'On-chain wallets',
      'Recent fills',
      'Voice: English',
      'Focus mode: off',
      'Words explained',
      'Refresh',
      'Gesture guide',
    ])
    c.onMenu(MenuAction.Markets)
    assert.equal(last().name, 'home')
  })

  test('chart toggle', async () => {
    const { c, image, last } = setup()
    await c.refresh()
    c.onMenu(MenuAction.ToggleChart)
    await settle()
    const spec = image()
    assert.equal(spec?.type, 'chart')
    assert.equal(spec?.type === 'chart' && spec.closes.length, 96)
    assert.equal(label(last().menu.find(m => m.id === MenuAction.ToggleChart)!), 'Hide chart')
  })

  test('opening the menu cancels the listening its "tap" started', async () => {
    const { c, mic, last } = setup()
    await c.refresh()
    c.onTap()
    c.onMenuOpen()
    assert.deepEqual(mic, [true, false])
    assert.equal(last().name, 'home')
  })
})

describe('voice → confirm → order', () => {
  test('tap, speak, tap, confirm: the order is sent and posted to Telegram', async () => {
    const { c, fake, mic, last, text } = setup()
    await c.refresh()
    c.onTap()
    assert.equal(last().name, 'listening')
    assert.ok(last().boxes.some(b => b.kind === 'image' && b.spec.type === 'wave'))
    c.onPcm(new Uint8Array(32_000))
    c.onTap()
    await settle()
    assert.deepEqual(mic, [true, false])
    assert.equal(last().name, 'confirm')
    assert.equal(text('hdrL'), 'I heard: "close half"')
    assert.equal(text('card'), 'CLOSE  ·  Close 0.05 ETH\n~ $170.63 · PnL +$1.92')
    assert.match(text('yes'), />\s+YES/)
    c.onTap()
    await settle()
    assert.equal(last().name, 'result')
    assert.match(text('card'), /Filled 0\.05 ETH/)
    assert.equal(text('footer'), 'Posted to Desk')
    assert.equal(fake.orders.length, 1)
  })

  test('NO, double-tap, menu and timeout all cancel without sending', async () => {
    const { c, fake, text, advance } = setup()
    await c.refresh()

    await c.handleCommand('close eth')
    c.onSwipe(1)
    assert.match(text('no'), />\s+NO/)
    c.onTap()
    assert.match(text('card'), /Cancelled/)

    await c.handleCommand('close eth')
    assert.equal(c.onDoubleTap(), 'back')

    await c.handleCommand('close eth')
    c.onMenu(MenuAction.Cancel)

    await c.handleCommand('close eth')
    assert.equal(text('hdrR'), '15s')
    advance(CONFIRM_TIMEOUT_MS)
    c.tick()
    assert.match(text('card'), /Timed out/)

    assert.equal(fake.orders.length, 0)
  })

  test('listening stops by itself after 6 s', async () => {
    const { c, mic, text, advance } = setup()
    await c.refresh()
    c.onTap()
    advance(MAX_LISTEN_MS)
    c.tick()
    await settle()
    assert.deepEqual(mic, [true, false])
    assert.match(text('card'), /Didn't hear anything/)
  })

  test('an unknown command explains itself', async () => {
    const { c, text } = setup()
    await c.refresh()
    await c.handleCommand('order pizza')
    assert.equal(text('hdrL'), '○  Not done')
    assert.match(text('card'), /Didn't get/)
  })
})

describe('Telegram', () => {
  test('a proposal from the chat opens as a confirm screen and is approved with one tap', async () => {
    const { c, fake, last, text } = setup()
    await c.refresh()
    fake.push(PROPOSAL)
    await c.refresh()
    assert.equal(last().name, 'confirm')
    assert.equal(text('hdrL'), 'Sam proposes · Desk')
    assert.equal(text('hdrR'), '30s')
    c.onTap()
    await settle()
    assert.deepEqual(
      fake.orders.map(o => o.proposalId),
      [PROPOSAL.id],
    )
    assert.equal(text('footer'), 'Posted to Desk')
  })

  test('an approved proposal shows no voice time, even after a cancelled voice turn', async () => {
    const { c, fake, last, text, advance } = setup()
    await c.refresh()
    fake.setHeard('close half')
    c.onTap()
    c.onPcm(new Uint8Array(3200))
    advance(1500)
    await c.stopListening()
    assert.equal(last().name, 'confirm')
    c.onDoubleTap() // cancel the spoken order
    await settle()
    fake.push(PROPOSAL)
    await c.refresh()
    c.onTap()
    await settle()
    assert.equal(last().name, 'result')
    assert.doesNotMatch(text('card'), /voice/)
  })

  test('a chat linked since the last check: share re-reads the status instead of refusing', async () => {
    const shareCard = () => ({ base64: 'iVBORw0KGgo=', caption: 'card' })
    const { c, fake, text } = setupWith({ shareCard })
    fake.telegram.linked = false
    await c.refresh()
    fake.telegram.linked = true // linked by the first message, between two status checks
    await c.handleCommand('share')
    assert.equal(fake.shares.length, 1)
    assert.equal(text('footer'), 'Posted to Desk')
  })

  test('NO rejects the proposal and tells the chat; timeout leaves it pending', async () => {
    const first = setup()
    await first.c.refresh()
    first.fake.push(PROPOSAL)
    await first.c.refresh()
    first.c.onSwipe(1)
    first.c.onTap()
    await settle()
    assert.deepEqual(first.fake.acks, [{ id: PROPOSAL.id, action: 'reject' }])
    assert.match(first.text('card'), /Sam was told in Telegram/)

    const second = setup()
    await second.c.refresh()
    second.fake.push(PROPOSAL)
    await second.c.refresh()
    second.advance(PROPOSAL_TIMEOUT_MS)
    second.c.tick()
    assert.equal(second.last().name, 'home')
    assert.deepEqual(second.fake.acks, [])
    assert.equal(second.fake.orders.length, 0)
  })

  test('an alert jumps to its market; tap speaks, double-tap dismisses', async () => {
    const { c, fake, last, text, mic } = setup()
    await c.refresh()
    fake.push(ALERT)
    await c.refresh()
    assert.equal(last().name, 'alert')
    assert.equal(text('hdrL'), 'ALERT · Desk')
    assert.equal(text('card'), 'SOL above 180 ▲\nSHORT 4 · +$11.20 · now 182.3')
    assert.equal(c.selectedCoin, 'SOL')
    c.onTap()
    assert.equal(last().name, 'listening')
    c.onDoubleTap()
    fake.push({ ...ALERT, id: '33333333-3333-4333-8333-333333333333' })
    await c.refresh()
    assert.equal(c.onDoubleTap(), 'back')
    await settle()
    assert.deepEqual(
      fake.acks.map(a => a.action),
      ['dismiss'],
    )
    assert.deepEqual(mic, [true, false])
  })

  test('an item is shown once by itself, then stays in the inbox', async () => {
    const { c, fake, last } = setup()
    await c.refresh()
    fake.push(ALERT)
    await c.refresh()
    c.onMenu(MenuAction.Markets)
    await c.refresh()
    assert.equal(last().name, 'home')
    // Seen once: read, so no "new" in the header, but still in the inbox.
    assert.doesNotMatch((last().boxes.find(b => b.name === 'hdrR') as TextBox).content, /new/)
    assert.ok(last().menu.some(m => label(m) === 'Inbox (1)'))
    c.onMenu(MenuAction.Inbox)
    assert.equal(last().name, 'alert')
    assert.match((last().boxes.find(b => b.name === 'hdrR') as TextBox).content, /^○ /)
  })

  test('a drafted message is answered with two taps: draft, then SEND', async () => {
    const { c, fake, last, text, mic } = setup()
    await c.refresh()
    fake.push({ ...MESSAGE, draft: { text: 'No SOL position right now.', ai: true } })
    await c.refresh()
    assert.equal(last().name, 'message')
    assert.equal(text('draft'), 'AI DRAFT  ·  Mentions SOL\nNo SOL position right now.')
    assert.match(text('footer'), /^tap: send draft/)
    // Speaking your own reply stays one menu away.
    assert.ok(last().menu.map(label).includes('Reply by voice'))

    c.onTap()
    assert.equal(last().name, 'reply')
    assert.equal(text('card'), '"No SOL position right now."')
    c.onTap()
    await settle()
    assert.deepEqual(fake.replies, [{ text: 'No SOL position right now.', itemId: MESSAGE.id }])
    assert.deepEqual(mic, [])
  })

  test('a chat message is answered by voice: tap, speak, SEND, quoted in the chat', async () => {
    const { c, fake, last, text, mic } = setup()
    await c.refresh()
    fake.push(MESSAGE)
    await c.refresh()
    assert.equal(last().name, 'message')
    assert.equal(text('hdrL'), 'Sam · Desk')
    assert.equal(text('tags'), 'Mentions SOL')
    assert.match(text('footer'), /^tap: speak reply/)
    assert.deepEqual(last().menu.map(label), ['Got it', 'On it', 'Not now', 'Back to markets', 'Dismiss'])

    fake.setHeard('trimming half now')
    c.onTap() // tap = speak the reply right away
    c.onPcm(new Uint8Array(3200))
    await c.stopListening()
    assert.equal(last().name, 'reply')
    assert.equal(text('hdrL'), 'Reply to Sam')
    assert.equal(text('card'), '"trimming half now"')
    c.onTap()
    await settle()
    assert.deepEqual(fake.replies, [{ text: 'trimming half now', itemId: MESSAGE.id }])
    assert.equal(last().name, 'result')
    assert.equal(text('footer'), 'Posted to Desk')
    assert.deepEqual(mic, [true, false])
  })

  test('a reply can be cancelled (NO, double-tap, timeout) and is never sent', async () => {
    const { c, fake, last, advance } = setup()
    await c.refresh()
    fake.push(MESSAGE)
    await c.refresh()
    await c.handleCommand('typed on the phone') // companion text box while a message is open
    assert.equal(last().name, 'reply')
    c.onSwipe(1)
    c.onTap()
    assert.equal(last().name, 'result')
    await c.handleCommand('again')
    c.onMenu(MenuAction.Inbox)
    await c.handleCommand('again')
    assert.equal(last().name, 'reply')
    assert.equal(c.onDoubleTap(), 'back')
    c.onMenu(MenuAction.Inbox)
    await c.handleCommand('late')
    advance(CONFIRM_TIMEOUT_MS + 1)
    c.tick()
    assert.equal(last().name, 'result')
    assert.deepEqual(fake.replies, [])
  })

  test('channel posts cannot be answered: tap speaks a trade instead', async () => {
    const { c, fake, last, text } = setup()
    await c.refresh()
    fake.push({
      ...MESSAGE,
      id: '55555555-5555-4555-8555-555555555555',
      from: 'Crypto News',
      chat: 'Crypto News',
      replyable: false,
    })
    await c.refresh()
    assert.equal(text('hdrL'), 'Crypto News')
    assert.match(text('footer'), /^tap: speak/)
    assert.ok(!last().menu.some(m => label(m) === 'Reply by voice'))
    c.onTap()
    assert.equal(last().name, 'listening')
  })

  test('the digest is a list: swipe moves through posts, the selected one shows in full', async () => {
    const { c, last, text } = setup()
    await c.refresh()
    assert.ok(last().menu.some(m => m.id === MenuAction.Digest))
    c.onMenu(MenuAction.Digest)
    await settle()
    assert.equal(last().name, 'digest')
    assert.equal(text('hdrL'), 'DIGEST · 4 in 6 h  ·  ETH 2')
    // ● unread, ○ read: the selected post counts as read.
    assert.equal(text('hdrR'), '◆ ◇ ◇ ◇')
    assert.match(text('row0'), /^○ .*Sam {2}ETH {2}· {2}ETH looks weak$/)
    assert.match(text('row1'), /^● /)
    assert.equal(text('detail'), 'Desk: ETH looks weak')
    c.onSwipe(1)
    assert.equal(text('hdrR'), '◇ ◆ ◇ ◇')
    // Links and emoji never reach the display.
    assert.equal(text('detail'), 'Crypto News: BTC ETF inflows')
    c.onSwipe(1)
    c.onSwipe(1)
    assert.equal(text('hdrR'), '◇ ◇ ◇ ◆')
    assert.match(text('row0'), /^○ /)
    assert.match(text('row2'), /lunch\?$/) // window scrolled to keep the selection in view
    assert.deepEqual(validate(last()), [])
    c.onTap()
    assert.equal(last().name, 'home')
  })

  test('quick replies are in the message menu: picking one sends it as is', async () => {
    const { c, fake, last } = setup()
    await c.refresh()
    fake.push(MESSAGE)
    await c.refresh()
    const onIt = last().menu.find(m => label(m) === 'On it')!
    c.onMenu(onIt.id)
    await settle()
    assert.deepEqual(fake.replies, [{ text: 'On it', itemId: MESSAGE.id }])
    assert.equal(last().name, 'result')
  })

  test('a message naming a coin you hold offers "Share X card" first, which posts the picture', async () => {
    const shareCard = (i: { coin: string; position?: { pnl: number } }) => ({
      base64: 'iVBORw0KGgo=',
      caption: `${i.coin} ${i.position ? 'open' : 'none'}`,
    })
    const { c, fake, last } = setupWith({ shareCard })
    await c.refresh()
    fake.push({ ...MESSAGE, text: 'ETH looks weak', coins: ['ETH'] })
    await c.refresh()
    const first = last().menu[0]
    assert.equal(label(first), 'Share ETH card')
    c.onMenu(first.id)
    await settle()
    assert.deepEqual(fake.shares, [{ coin: 'ETH', image: 'iVBORw0KGgo=', caption: 'ETH open' }])
    assert.equal(last().name, 'result')
  })

  test('"share" by voice or menu draws the card of the selected market; needs a linked chat', async () => {
    const shareCard = () => ({ base64: 'iVBORw0KGgo=', caption: 'card' })
    const { c, fake, last, text, advance } = setupWith({ shareCard })
    await c.refresh()
    await c.handleCommand('share')
    assert.equal(fake.shares.length, 1)
    assert.equal(text('footer'), 'Posted to Desk')
    c.onMenu(MenuAction.Markets)
    c.onMenu(MenuAction.Share)
    await settle()
    assert.equal(fake.shares.length, 2)
    fake.telegram.linked = false
    advance(31_000) // Telegram status is re-read every 30 s
    await c.refresh()
    c.onMenu(MenuAction.Markets)
    await c.handleCommand('share')
    assert.equal(last().name, 'result')
    assert.match(text('card'), /Link Telegram first/)
  })

  test('a breakeven stop: confirm shows the plan, YES sets it, the result shows the speed', async () => {
    const { c, fake, last, text, advance } = setup()
    await c.refresh()
    fake.setHeard('stop at breakeven')
    c.onTap()
    c.onPcm(new Uint8Array(3200))
    advance(1500)
    await c.stopListening()
    assert.equal(last().name, 'confirm')
    advance(2000)
    c.onTap()
    await settle()
    assert.ok(fake.orders.at(-1)!.plan.protect)
    assert.equal(last().name, 'result')
    assert.match(text('card'), /stop .* set\nvoice → set 2\.0 s$/)
  })

  test('pairing shows the code, then confirms when the chat is linked', async () => {
    const { c, fake, last, text } = setup()
    fake.telegram.linked = false
    await c.refresh()
    assert.ok(last().menu.some(m => label(m) === 'Link Telegram'))
    c.onMenu(MenuAction.LinkTelegram)
    await settle()
    assert.equal(last().name, 'pair')
    assert.equal(text('card'), 'Send to @GlanceTradeBot in Telegram:\n/start 482913')
    fake.telegram.linked = true
    await c.refresh()
    assert.equal(last().name, 'result')
    assert.match(text('card'), /Telegram linked: Desk/)
  })
})

test('double-tap exits only from home; elsewhere it goes back', async () => {
  const { c, mic, last } = setup()
  await c.refresh()
  assert.equal(c.onDoubleTap(), 'exit')
  c.onTap()
  assert.equal(c.onDoubleTap(), 'back')
  assert.deepEqual(mic, [true, false])
  assert.equal(last().name, 'home')
})

test('every screen respects the G2 container and menu limits', async () => {
  const { c, fake, frames } = setup()
  await c.refresh()
  c.onMenu(MenuAction.ToggleChart)
  c.onMenu(MenuAction.Account)
  c.onTap() // back home
  c.onTap() // listen
  c.onPcm(new Uint8Array(3200))
  c.onTap()
  await settle()
  c.onTap() // confirm YES
  await settle()
  fake.push(ALERT)
  fake.push({
    id: '44444444-4444-4444-8444-444444444444',
    kind: 'note',
    at: 1_000_000,
    from: 'Crypto News',
    text: 'ETH ETFs see record inflows',
  })
  c.onMenu(MenuAction.Markets)
  await c.refresh()
  c.onSwipe(1)
  fake.push(PROPOSAL)
  c.onMenu(MenuAction.Markets)
  await c.refresh()
  fake.push(MESSAGE)
  c.onMenu(MenuAction.Markets)
  await c.refresh()
  c.onTap() // listening for a reply
  c.onDoubleTap()
  c.onMenu(MenuAction.Inbox)
  await c.handleCommand('on it')
  c.onMenu(MenuAction.Digest)
  await settle()
  c.onMenu(MenuAction.ShowHints)
  c.onTap()
  c.onDoubleTap()
  fake.telegram.linked = false
  c.onMenu(MenuAction.LinkTelegram)
  await settle()
  const seen = new Set(frames.map(f => f.name))
  for (const name of [
    'home',
    'account',
    'listening',
    'thinking',
    'confirm',
    'result',
    'alert',
    'note',
    'message',
    'reply',
    'digest',
    'guide',
    'pair',
  ])
    assert.ok(seen.has(name), name)
  for (const f of frames) assert.deepEqual(validate(f), [], f.name)
})

test('a position with a stop and target: two-line card, shorter hero, levels on the chart; all within G2 limits', async () => {
  const { c, fake, last, text, image } = setup()
  fake.positions[0].sl = 3374
  fake.positions[0].tp = 3600
  fake.positions[0].liq = 2699
  await c.refresh()
  c.onMenu(MenuAction.Markets)
  assert.deepEqual(validate(last()), [])
  assert.match(text('card'), /\nSL 3,374 {2}· {2}TP 3,600 +liq ~2,699$/)
  c.onMenu(MenuAction.ToggleChart)
  await settle()
  const chart = image()
  assert.ok(chart?.type === 'chart')
  // A breakeven stop hides the entry line it sits on.
  assert.deepEqual(chart.type === 'chart' && chart.levels?.map(l => l.label), ['SL', 'TP'])
  assert.deepEqual(validate(last()), [])
})

test('details, fills, chart stats and account show the full trading data within G2 limits', async () => {
  const { c, last, text } = setup()
  await c.refresh()
  c.onMenu(MenuAction.Details)
  assert.equal(last().name, 'details')
  assert.equal(text('hdrL'), 'ETH-PERP · LONG 0.1 · 5x')
  assert.equal(text('hdrR'), 'ROE +5.7%')
  assert.equal(text('left'), 'Entry  3,374.2\nSize  $341\nPnL  +$3.83\nFunding  -$0.42')
  assert.equal(text('right'), 'Mark  3,412.5\nMargin  $67\nLiq  ~2,730.1\nSL — · TP —')
  assert.equal(text('info'), 'Funding +11.0% APR  ·  OI $1.9B  ·  24 h +2.4%')
  assert.deepEqual(validate(last()), [])
  c.onSwipe(1) // SOL
  c.onSwipe(1) // BTC: no position, market data instead
  assert.equal(text('hdrL'), 'BTC-PERP · MARKET')
  assert.deepEqual(validate(last()), [])

  c.onMenu(MenuAction.Fills)
  assert.equal(text('hdrR'), 'fees $1.20')
  const fills = text('card').split('\n')
  assert.match(fills[0], /BUY {2}0\.1 ETH @ 3,374\.2 +fee \$0\.15$/)
  assert.match(fills[1], /SELL 0\.01 BTC @ 96,200 +\+\$12\.40$/)
  assert.deepEqual(validate(last()), [])

  c.onMenu(MenuAction.Markets)
  c.onSwipe(1) // back to ETH
  c.onMenu(MenuAction.ToggleChart)
  await settle()
  assert.match(text('card'), /^Funding \+11\.0% APR +OI \$1\.9B · Vol \$2\.4B$/)

  c.onMenu(MenuAction.Account)
  assert.match(text('card'), /^Available \$9,707 +Margin \$308\nRealized \+\$12\.40 +Fees \$1\.20$/)
  assert.deepEqual(validate(last()), [])
})

test('"news ETH" by voice opens the news list for that coin', async () => {
  const { c, last, text } = setup()
  await c.refresh()
  await c.handleCommand('news eth')
  await settle()
  assert.equal(last().name, 'digest')
  assert.match(text('hdrL'), /^NEWS · ETH · 4 in 6 h$/)
  assert.deepEqual(validate(last()), [])
})

test('voice language: English by default, French from the menu, sent to speech-to-text and remembered', async () => {
  const store = seenGuide()
  const { c, fake, last, text } = setup(store)
  await c.refresh()
  c.onMenu(MenuAction.Account)
  c.onMenu(MenuAction.Language)
  assert.ok(last().menu.some(m => label(m) === 'Voice: French'))
  c.onMenu(MenuAction.Markets)
  assert.match(text('footer'), /voice FR$/)
  c.onTap()
  assert.match(text('card'), /combien sur mon compte/)
  c.onPcm(new Uint8Array(3200))
  await c.stopListening()
  assert.equal(fake.sttLangs.at(-1), 'fr')
  assert.equal(store.get('hl-glance:voice-language'), 'fr')
})

test('Arabic text (not in the G2 font) shows as [Arabic], French accents stay', async () => {
  const { c, fake, text } = setup()
  await c.refresh()
  fake.push({
    ...MESSAGE,
    id: '88888888-8888-4888-8888-888888888888',
    text: 'أغلق النصف ETH',
    coins: ['ETH'],
  })
  await c.refresh()
  assert.equal(text('card'), '[Arabic] ETH')
  fake.push({ ...MESSAGE, id: '99999999-9999-4999-8999-999999999999', text: 'Ferme la moitié', coins: [] })
  c.onMenu(MenuAction.Markets)
  await c.refresh()
  assert.equal(text('card'), 'Ferme la moitié')
})

describe('questions', () => {
  test('the answer types out live, then tap asks again', async () => {
    const { c, last, text, runTimers, frames } = setup()
    await c.refresh()
    await c.handleCommand('how much is in my account')
    assert.equal(last().name, 'answer')
    assert.equal(text('question'), '"how much is in my account"')
    assert.equal(text('answer'), ' _')
    assert.match(text('hdrR'), /live/)
    const before = frames.length
    runTimers()
    // Several partial frames, words never cut for long, then the full answer without cursor.
    const partial = frames
      .slice(before, -1)
      .map(f => (f.boxes.find(b => b.name === 'answer') as TextBox).content)
    assert.ok(partial.length >= 5, `typed in ${partial.length} steps`)
    assert.ok(partial.every(t => t.endsWith(' _')))
    assert.equal(text('answer'), 'Your account is worth $10,413.\nAvailable $8,100, margin used $2,313.')
    assert.equal(text('footer'), 'tap: ask again  ·  double-tap: back')
    c.onTap()
    assert.equal(last().name, 'listening')
  })

  test('tap while typing shows the whole answer; double-tap goes back', async () => {
    const { c, last, text } = setup()
    await c.refresh()
    await c.handleCommand('how much is in my account')
    c.onTap()
    assert.match(text('answer'), /margin used \$2,313\.$/)
    assert.equal(c.onDoubleTap(), 'back')
    assert.equal(last().name, c.state ? 'home' : 'loading')
  })
})

describe('menu on every screen', () => {
  type Ctx = ReturnType<typeof setupWith>
  const withView = (view: string): Store => {
    const m = new Map<string, string>([
      [GUIDE_KEY, '1'],
      [VIEW_KEY, view],
    ])
    return { get: k => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }
  }
  const card: ControllerDeps['shareCard'] = () => ({ base64: 'AAAA', caption: 'ETH' })
  /** How to reach each screen from a fresh start. */
  const routes: Record<string, { view?: string; go: (x: Ctx) => Promise<void> | void }> = {
    glance: { view: 'glance', go: () => {} },
    markets: { view: 'markets', go: () => {} },
    home: { go: () => {} },
    account: { go: x => x.c.onMenu(MenuAction.Account) },
    details: { go: x => x.c.onMenu(MenuAction.Details) },
    fills: { go: x => x.c.onMenu(MenuAction.Fills) },
    digest: { go: async x => (x.c.onMenu(MenuAction.Digest), await settle()) },
    guide: { go: x => x.c.onMenu(MenuAction.ShowHints) },
    words: { go: x => x.c.onMenu(MenuAction.Words) },
    odds: { view: 'odds', go: () => settle() },
    betConfirm: { view: 'odds', go: async x => (await settle(), await x.c.handleCommand('bet 10 on yes')) },
    wallets: {
      go: async x => (x.c.onMenu(MenuAction.Account), x.c.onMenu(MenuAction.Wallets), await settle()),
    },
    listening: { go: x => x.c.onTap() },
    answer: { go: x => x.c.handleCommand('how much is in my account') },
    confirm: { go: x => x.c.handleCommand('close half') },
    alert: { go: async x => (x.fake.push(ALERT), await x.c.refresh()) },
    message: { go: async x => (x.fake.push(MESSAGE), await x.c.refresh()) },
    proposal: { go: async x => (x.fake.push(PROPOSAL), await x.c.refresh()) },
    reply: {
      go: async x => {
        x.fake.push(MESSAGE)
        await x.c.refresh()
        await x.c.handleCommand('on my way')
      },
    },
    pair: {
      go: async x => ((x.fake.telegram.linked = false), x.c.onMenu(MenuAction.LinkTelegram), await settle()),
    },
  }

  for (const [name, route] of Object.entries(routes)) {
    test(`${name}: every menu item works and every frame is valid`, async () => {
      const open = async () => {
        const x = setupWith({ store: withView(route.view ?? 'position'), shareCard: card })
        await x.c.refresh()
        await route.go(x)
        return x
      }
      const first = await open()
      const menu = first.last().menu
      assert.ok(menu.length > 0, `${name} has a menu`)
      for (const item of menu) {
        const x = await open()
        x.c.onMenuOpen()
        x.c.onMenu(item.id)
        await settle()
        x.runTimers()
        x.c.tick()
        for (const f of x.frames) assert.deepEqual(validate(f), [], `${name} → ${item.name}: ${f.name}`)
        assert.ok(x.last().boxes.length > 0, `${name} → ${item.name}`)
      }
    })
  }

  test('switching views keeps the page valid; the market list swipes without rebuilding', async () => {
    const x = setupWith({ store: withView('glance') })
    await x.c.refresh()
    assert.equal(x.last().name, 'glance')
    x.c.onMenu(MenuAction.View)
    assert.equal(x.last().name, 'markets')
    await settle()
    const rows = x.last().boxes.filter(b => b.kind === 'image')
    assert.equal(rows.length, 3)
    assert.ok(rows.every(b => b.kind === 'image' && b.spec.type === 'spark' && b.spec.closes.length > 2))
    assert.match(x.text('name0'), /^▶ [↗→↘] {2}ETH/)
    const structure = structureOf(x.last())
    x.c.onSwipe(1)
    assert.equal(structureOf(x.last()), structure)
    assert.match(x.text('name1'), /^▶ /)
    x.c.onMenu(MenuAction.Details)
    assert.equal(x.last().name, 'details')
    x.c.onTap()
    assert.equal(x.last().name, 'markets')
    // A tap in the list opens the selected market (no microphone); there a tap speaks.
    x.c.onTap()
    assert.equal(x.last().name, 'home')
    assert.equal(x.c.selectedCoin, 'SOL')
    assert.deepEqual(x.mic, [])
    x.c.onTap()
    assert.equal(x.last().name, 'listening')
    x.c.onDoubleTap()
    x.c.onMenu(MenuAction.View) // position → glance
    assert.equal(x.last().name, 'glance')
    x.c.onMenu(MenuAction.View)
    x.c.onMenu(MenuAction.View)
    assert.equal(x.last().name, 'odds')
    x.c.onMenu(MenuAction.View)
    x.c.onMenu(MenuAction.View)
    assert.equal(x.last().name, 'glance')
    assert.match(x.text('portfolio'), /^◆ {2}\$/)
    for (const f of x.frames) assert.deepEqual(validate(f), [], f.name)
  })
})

describe('words, help and examples', () => {
  test('words: one term per page, swipe and tap move, page dots show where you are', async () => {
    const { c, last, text } = setup()
    await c.refresh()
    c.onMenu(MenuAction.Details)
    assert.ok(last().menu.some(m => label(m) === 'Words explained'))
    c.onMenu(MenuAction.Words)
    assert.equal(last().name, 'words')
    assert.equal(text('term'), '◆  Long')
    assert.match(text('hdrR'), /^◆( ◇){4}$/)
    c.onSwipe(1)
    assert.equal(text('term'), '◆  Short')
    c.onTap()
    assert.equal(text('term'), '◆  PnL')
    assert.deepEqual(validate(last()), [])
    assert.equal(c.onDoubleTap(), 'back')
  })

  test('listening shows one example at a time, a question first, and the voice language', async () => {
    const { c, text, advance } = setup()
    await c.refresh()
    c.onTap()
    assert.match(text('card'), /Ask {2}"how much is in my account\?"/)
    assert.match(text('hdrR'), /^English/)
    advance(3000)
    c.tick()
    assert.match(text('card'), /Trade {2}"close half"/)
  })

  test('the result keeps a small mark beside the message', async () => {
    const { c, last, fake } = setup()
    await c.refresh()
    fake.setHeard('close half')
    c.onTap()
    c.onPcm(new Uint8Array(3200))
    await c.stopListening()
    c.onTap()
    await settle()
    assert.equal(last().name, 'result')
    const icon = last().boxes.find(b => b.name === 'icon')!
    assert.ok(icon.w <= 104 && icon.h <= 104)
    assert.deepEqual(validate(last()), [])
  })
})

describe('Polymarket odds, paper bets and wallets', () => {
  const withView = (view: string): Store => {
    const m = new Map<string, string>([
      [GUIDE_KEY, '1'],
      [VIEW_KEY, view],
    ])
    return { get: k => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }
  }

  test('"odds" opens the Odds view: question, 24 h line, YES %, swipe selects', async () => {
    const x = setupWith({ store: withView('position') })
    await x.c.refresh()
    await x.c.handleCommand('odds')
    await settle()
    assert.equal(x.last().name, 'odds')
    assert.match(x.text('hdrL'), /^POLYMARKET {2}· {2}DEMO$/)
    assert.match(x.text('name0'), /^▶ Bitcoin above \$100k\n/)
    assert.equal(x.text('odds0'), '62% YES\n↗ +3 pts')
    assert.equal(x.text('odds2'), '41% YES\n↘ -6 pts')
    const spark = x.last().boxes.find(b => b.name === 'spark0')
    assert.ok(spark?.kind === 'image' && spark.spec.type === 'spark' && spark.spec.bright)
    const structure = structureOf(x.last())
    x.c.onSwipe(1)
    assert.match(x.text('name1'), /^▶ Fed cuts/)
    assert.equal(structureOf(x.last()), structure)
    for (const f of x.frames) assert.deepEqual(validate(f), [], f.name)
  })

  test('search by voice: "odds on fed"', async () => {
    const x = setupWith({ store: withView('glance') })
    await x.c.refresh()
    await x.c.handleCommand('odds on fed')
    assert.deepEqual(x.fake.oddsQueries.at(-1), 'fed')
    assert.match(x.text('name0'), /Fed cuts/)
  })

  test('bet on the selected market by voice, one tap to confirm, then it shows on the row', async () => {
    const x = setupWith({ store: withView('odds') })
    await x.c.refresh()
    await settle()
    x.c.onSwipe(1) // Fed cuts rates
    // While listening on the Odds view, the examples are about betting.
    x.c.onTap()
    assert.match(x.text('card'), /Bet {2}"bet 10 dollars on yes"/)
    x.c.onDoubleTap()
    await x.c.handleCommand('bet 10 on yes')
    assert.equal(x.fake.planCalls.at(-1)?.selectedMarket, '2')
    assert.equal(x.last().name, 'betConfirm')
    assert.match(
      x.text('card'),
      /^Bet \$10 on YES {2}· {2}Fed cuts rates in December\?\n\$0\.78 a share · pays \$12\.82 if YES$/,
    )
    assert.equal(x.text('note'), 'paper bet')
    x.c.onTap()
    await settle()
    assert.equal(x.last().name, 'result')
    assert.match(x.text('card'), /^Paper bet: \$10 on YES/)
    assert.equal(x.fake.bets.length, 1)
    x.c.onTap() // home
    assert.equal(x.last().name, 'odds')
    assert.match(x.text('odds1'), /● YES \+\$0\.00/)
    x.c.onMenu(MenuAction.Bets)
    x.runTimers()
    assert.match(x.text('answer'), /^1 paper bet: \$10\.00 staked/)
  })

  test('a bet can be cancelled or time out', async () => {
    const x = setupWith({ store: withView('odds') })
    await x.c.refresh()
    await settle()
    await x.c.handleCommand('bet 5 on no')
    x.c.onSwipe(1) // NO selected
    x.c.onTap()
    assert.match(x.text('card'), /Cancelled\. No bet placed\./)
    await x.c.handleCommand('bet 5 on no')
    x.advance(60_000)
    x.c.tick()
    assert.match(x.text('card'), /Timed out/)
    assert.equal(x.fake.bets.length, 0)
  })

  test('wallets: Glance shows the total; the Wallets page shows both, read-only', async () => {
    const x = setupWith({ store: withView('glance') })
    await x.c.refresh()
    await settle()
    assert.match(x.text('portfolio'), /◇ {2}Wallets {2}\$1,749$/)
    x.c.onMenu(MenuAction.Account)
    x.c.onMenu(MenuAction.Wallets)
    await settle()
    assert.equal(x.last().name, 'wallets')
    assert.equal(
      x.text('left'),
      'TRUST WALLET\nArbitrum Sepolia\n0x5A1c…7e2B\n0.42 ETH  ·  150 USDC\n~$1,582',
    )
    assert.equal(x.text('right'), 'GRAM WALLET\nTON testnet\nUQBx4f…k9Qa\n120 GRAM\n~$167')
    assert.match(x.text('info'), /^Read-only {2}· {2}public addresses {2}· {2}testnet$/)
    assert.deepEqual(validate(x.last()), [])
    // Wallets ↔ account both ways: the menu, and a tap back.
    assert.equal(label(x.last().menu[0]), 'Trading account')
    x.c.onTap()
    assert.equal(x.last().name, 'account')
    x.c.onMenu(MenuAction.Wallets)
    x.c.onMenu(MenuAction.Account)
    assert.equal(x.last().name, 'account')
  })

  test('Odds down: the view says so and retries, never "Loading…" forever', async () => {
    const x = setupWith({ store: withView('odds') })
    const ok = x.fake.api.odds
    x.fake.api.odds = async () => {
      throw new Error('HTTP 500')
    }
    await x.c.refresh()
    await settle()
    assert.equal(x.text('name0'), '   Odds unreachable.\n   Retrying…')
    x.fake.api.odds = ok
    x.advance(6_000)
    await x.c.refresh()
    await settle()
    assert.match(x.text('name0'), /^▶ Bitcoin/)
  })
})
