// The jury page: the real Controller drives a G2 "lens" and a Telegram-style desk chat,
// with the API running in the page (demo data, scripted voice). No glasses or server needed.
// Guided mode enables only the button the current step expects; Free play enables everything.
import './showcase.css'
import { HELP } from '../../../api/src/telegram/commands'
import { api, devTelegram, useLocalApi, type SimMessage } from '../api/client'
import { config } from '../config'
import { Controller, GUIDE_KEY, type Store } from '../core/controller'
import { DEMO_TOKEN, localApi, sayNext } from '../demo/local'
import { drawSpec } from '../display/draw'
import { imageKey, type Layout, type MenuItem } from '../display/layout'
import { renderShareCard } from '../display/share-card'
import { BrowserMic } from '../platform/browser-mic'

useLocalApi(localApi, DEMO_TOKEN)

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const esc = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const BRIGHTNESS = [0.3, 0.45, 0.62, 0.82, 1]
const SAM = 'Sam'

type Pad = 'up' | 'down' | 'tap' | 'double' | 'menu'
const PAD_LABEL: Record<Pad, string> = {
  tap: '● Tap',
  up: '▲ Swipe up',
  down: '▼ Swipe down',
  double: '●● Double',
  menu: '≡ Menu',
}

// ---------- the glasses ----------

const hud = $('hud')
const hudBox = $('hudBox')
const gmenu = $('gmenu')
const gclosed = $('gclosed')
const mic = $('mic')

/** Scales the 576 × 288 display to the lens. */
function fit(): void {
  const scale = hudBox.clientWidth / 576
  hud.style.transform = `scale(${scale})`
  hudBox.style.height = `${288 * scale}px`
}
new ResizeObserver(fit).observe(hudBox)

let menuItems: MenuItem[] = []
let paint = 0
let screen = ''
async function render(layout: Layout): Promise<void> {
  const token = ++paint
  menuItems = layout.menu
  if (layout.name !== screen) {
    screen = layout.name
    tour.screen(screen)
  }
  const parts = await Promise.all(
    layout.boxes.map(async b => {
      const box = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`
      if (b.kind === 'image') {
        const { previewUrl } = await drawSpec(b.spec, b.w, b.h, imageKey(b.spec))
        return `<img class="g-img" style="${box}" src="${previewUrl}" alt="" />`
      }
      const border = b.border?.width
        ? `border:${b.border.width}px solid rgba(60,250,68,${Math.max(0.15, b.border.color / 15)});border-radius:${b.border.radius}px;`
        : ''
      return `<div class="g-text" style="${box};${border}padding:${b.padding ?? 0}px;opacity:${BRIGHTNESS[b.color ?? 4]}">${esc(b.content)}</div>`
    }),
  )
  if (token === paint) hud.innerHTML = parts.join('')
}

const store: Store = {
  get: key => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(key, value)
    } catch {
      // Private mode: the tour still works, settings just don't persist.
    }
  },
}
// The tour replaces the first-launch hints.
store.set(GUIDE_KEY, '1')

const browserMic = new BrowserMic(pcm => controller.onPcm(pcm), true)
const controller = new Controller({
  api,
  store,
  render: layout => void render(layout),
  mic: on => {
    void (on ? browserMic.start() : browserMic.stop())
    mic.classList.toggle('on', on)
  },
  log: () => {},
  shareCard: renderShareCard,
})

// ---------- ring and touchpad ----------

let menuIndex = 0
function drawMenu(): void {
  gmenu.innerHTML = menuItems
    .map(
      (m, i) =>
        `<button type="button" data-menu="${m.id}" class="${i === menuIndex ? 'on' : ''}">${esc(m.name)}</button>`,
    )
    .join('')
}
function closeMenu(): void {
  gmenu.hidden = true
  controller.draw()
}

/** One input on the glasses, as the touchpad or the R1 ring sends it. */
function press(key: Pad): void {
  if (!gclosed.hidden) {
    gclosed.hidden = true
    controller.draw()
    return
  }
  if (!gmenu.hidden) {
    // The menu takes the touchpad while it is open, as on the glasses.
    if (key === 'up' || key === 'down') {
      menuIndex = (menuIndex + (key === 'down' ? 1 : -1) + menuItems.length) % menuItems.length
      drawMenu()
    } else if (key === 'tap') {
      const id = menuItems[menuIndex]?.id
      gmenu.hidden = true
      if (id !== undefined) controller.onMenu(id)
    } else closeMenu()
    return
  }
  if (key === 'tap') controller.onTap()
  else if (key === 'up' || key === 'down') controller.onSwipe(key === 'down' ? 1 : -1)
  else if (key === 'double') {
    if (controller.onDoubleTap() === 'exit') gclosed.hidden = false
  } else if (key === 'menu' && menuItems.length) {
    menuIndex = 0
    gmenu.hidden = false
    drawMenu()
    controller.onMenuOpen()
  }
  void syncChat()
}

/** Every input goes through the tour: in guided mode only the expected one passes. */
function input(key: Pad): void {
  if (!tour.allows(key)) return tour.refuse(key)
  press(key)
  tour.pressed(key)
}

const ring = document.querySelector<HTMLElement>('.ring')!
ring.addEventListener('click', e => {
  const key = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-pad]')?.dataset.pad
  if (key) input(key as Pad)
})
gmenu.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-menu]')
  if (!b || tour.guided) return
  gmenu.hidden = true
  controller.onMenu(Number(b.dataset.menu))
})
gclosed.addEventListener('click', () => input('tap'))
const KEYS: Record<string, Pad> = {
  ' ': 'tap',
  Enter: 'tap',
  ArrowUp: 'up',
  ArrowDown: 'down',
  m: 'menu',
  M: 'menu',
  Escape: 'double',
}
document.addEventListener('keydown', e => {
  const target = e.target as HTMLElement
  if (target.closest('input, textarea, select, button') || e.metaKey || e.ctrlKey || e.altKey) return
  const key = KEYS[e.key]
  if (!key) return
  e.preventDefault()
  input(key)
})

// Lens or flat view; flat on small screens, where the lens would make the text too small.
const stage = $('stage')
const toggle = document.querySelector('.view-toggle')!
function setView(b: HTMLButtonElement): void {
  stage.dataset.view = b.dataset.view
  document.querySelectorAll('.view-toggle button').forEach(x => x.classList.toggle('on', x === b))
  $('stageLabel').textContent =
    b.dataset.view === 'lens' ? 'Through the lens · G2 · 576 × 288' : 'Display only · 576 × 288'
  fit()
}
toggle.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-view]')
  if (b) setView(b)
})
if (matchMedia('(max-width: 640px)').matches) setView(toggle.querySelector('[data-view="flat"]')!)

// ---------- scripted voice ----------

const PHRASES = [
  'close half',
  'stop at breakeven',
  'share ETH',
  "what's in my wallets?",
  'ETH price?',
  'long 0.1 SOL',
  'bet 10 dollars on yes',
  'ETH news',
]
const phraseSelect = $<HTMLSelectElement>('phrase')
phraseSelect.innerHTML = PHRASES.map(p => `<option>${esc(p)}</option>`).join('')
function setPhrase(p: string): void {
  if (![...phraseSelect.options].some(o => o.value === p)) phraseSelect.add(new Option(p))
  phraseSelect.value = p
  sayNext(p)
}
phraseSelect.addEventListener('change', () => sayNext(phraseSelect.value))
setPhrase('close half')

// ---------- the Telegram desk (simulated chat, same bot code) ----------

type Mine = { at: number; text: string }
const mine: Mine[] = []
/** Channel posts are not in the chat: shown as Telegram service lines. */
const posts: Mine[] = []
/** Bot messages keep their place when edited, as in Telegram: ordered by first sight. */
const firstSeen = new Map<number, number>()
const photos = new Map<number, string>()
let botMessages: SimMessage[] = []
const list = $('tgList')
const hhmm = (t: number) => new Date(t).toTimeString().slice(0, 5)

function bubbleText(text: string): string {
  return esc(text)
    .replace(/(\/[a-z]+)/g, '<span class="cmd">$1</span>')
    .replace(/\n/g, '<br>')
}

function renderChat(): void {
  for (const m of botMessages) {
    if (!firstSeen.has(m.id)) firstSeen.set(m.id, m.at ?? Date.now())
    if (m.photo) photos.set(m.id, m.photo)
  }
  type Row = { at: number; html: string }
  const rows: Row[] = [
    ...posts.map(p => ({
      at: p.at,
      html: `<li class="service"><span>📢 Crypto News (channel you watch): ${esc(p.text)}</span></li>`,
    })),
    ...mine.map(m => ({
      at: m.at,
      html: `<li class="out"><div class="bubble">${bubbleText(m.text)}<span class="meta">${hhmm(m.at)} <i class="ticks">✓✓</i></span></div></li>`,
    })),
    ...botMessages.map(m => {
      const at = firstSeen.get(m.id)!
      // The bot speaks for the wearer on replies and shared cards.
      const fromGlasses = m.text.startsWith('🕶') && (m.replyTo !== undefined || !!m.photo)
      const quoted = m.replyTo ? [...mine].reverse().find(x => x.at <= at) : undefined
      const photo = photos.get(m.id)
      const buttons = m.buttons?.length
        ? `<div class="kbd">${m.buttons
            .map(b =>
              b.switchInline !== undefined
                ? `<span class="kb" title="Opens the contact picker in the Telegram app">${esc(b.text)}</span>`
                : `<button type="button" class="kb" data-callback="${esc(b.data ?? '')}">${esc(b.text)}</button>`,
            )
            .join('')}</div>`
        : ''
      return {
        at,
        html: `<li class="in${photo ? ' has-photo' : ''}"><div class="bubble">${
          fromGlasses
            ? '<span class="name">You · from the glasses</span>'
            : '<span class="name bot">Glance Trade</span>'
        }${quoted ? `<span class="quote"><b>${SAM}</b>${esc(quoted.text.slice(0, 60))}</span>` : ''}${
          photo ? `<img src="${photo}" alt="Position card">` : ''
        }${bubbleText(m.text)}<span class="meta">${hhmm(at)}</span></div>${buttons}</li>`,
      }
    }),
  ].sort((a, b) => a.at - b.at)
  const html = rows.map(r => r.html).join('')
  if (list.innerHTML !== html) {
    list.innerHTML = html
    list.scrollTop = list.scrollHeight
  }
}

async function syncChat(): Promise<void> {
  try {
    botMessages = (await devTelegram.messages()).messages
    renderChat()
  } catch {
    // The simulator is always on in the demo; nothing to show otherwise.
  }
}

async function send(body: { text?: string; callback?: string; channel?: string }): Promise<void> {
  if (body.text) mine.push({ at: Date.now(), text: body.text })
  if (body.channel) posts.push({ at: Date.now(), text: body.channel })
  renderChat()
  const { messages } = await devTelegram.send({ ...body, from: SAM })
  botMessages = messages
  renderChat()
  await controller.refresh() // a proposal, alert or message shows on the glasses right away
}

list.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-callback]')
  if (!b?.dataset.callback) return
  if (tour.guided) return tour.say('Chat buttons work in Free play. In the tour, use the glasses.', true)
  void send({ callback: b.dataset.callback })
})

const chatInput = $<HTMLInputElement>('tgInput')
$('tgForm').addEventListener('submit', e => {
  e.preventDefault()
  const text = chatInput.value.trim()
  if (!text || tour.guided) return
  chatInput.value = ''
  void send({ text })
})

/** The bot's command menu, as Telegram shows it: command, example, what it does. */
const COMMANDS: [string, string, string][] = [
  ['/propose', 'close half ETH', 'Ask the glasses wearer to approve a trade'],
  ['/alert', 'ETH > 3400', 'Price alert to this chat and the glasses'],
  ['/status', '', 'Positions and account value'],
  ['/alerts', '', 'List price alerts'],
  ['/digest', '', 'What the chat and channels said in 6 hours'],
  ['/news', '', 'Suggested crypto news channels'],
  ['/filter', 'coins', 'Glasses show only messages naming your coins'],
  ['/ai', 'on', 'AI drafts a reply to each message'],
  ['/help', '', 'Everything this bot can do'],
]
const cmdMenu = $('cmdMenu')
cmdMenu.innerHTML = `<p class="cmd-title">Bot commands</p>${COMMANDS.map(
  ([c, arg, what]) =>
    `<button type="button" data-cmd="${esc(`${c}${arg ? ` ${arg}` : ''}`)}"><b>${c}${arg ? ` <i>${esc(arg)}</i>` : ''}</b><span>${esc(what)}</span></button>`,
).join('')}<p class="cmd-foot">Any other message reaches the glasses with a reply draft.</p>`
$('cmdBtn').addEventListener('click', () => {
  cmdMenu.hidden = !cmdMenu.hidden
})
cmdMenu.addEventListener('click', e => {
  const cmd = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-cmd]')?.dataset.cmd
  if (!cmd) return
  cmdMenu.hidden = true
  if (tour.guided) return tour.say('Commands can be sent in Free play. The tour sends them for you.', true)
  chatInput.value = cmd
  chatInput.focus()
})

// ---------- guided tour ----------

/** One input the tester makes; `until` waits for the glasses to reach one of these screens. */
type Move = { pad: Pad; say: string; until?: string[] }
type Step = {
  title: string
  /** One line under the title. */
  what: string
  /** A setup the page does for the tester (a chat message, the next voice phrase). */
  action?: { label: string; run: () => Promise<void> | void }
  /** After the action: wait for this screen before the first move. */
  wait?: { screens: string[]; say: string }
  moves: Move[]
}

const ethPrice = () => controller.state?.market.find(m => m.coin === 'ETH')?.price ?? 3400

const STEPS: Step[] = [
  {
    title: 'Read your session',
    what: 'Account, markets, then one position in full.',
    moves: [
      { pad: 'down', say: 'Swipe ▼ to open your markets.', until: ['markets'] },
      { pad: 'tap', say: 'ETH is selected. Tap ● to open it in full.', until: ['home'] },
    ],
  },
  {
    title: 'The menu',
    what: 'Every screen has options: chart, details, share, language…',
    moves: [
      { pad: 'menu', say: 'Press ≡ Menu: the options of this screen.' },
      { pad: 'down', say: 'Swipe ▼ to move in the menu.' },
      { pad: 'double', say: 'Double-tap ●● to close the menu.' },
    ],
  },
  {
    title: 'Protect it by voice',
    what: 'Say “stop at breakeven”, read it, confirm.',
    action: { label: 'Prepare the phrase', run: () => setPhrase('stop at breakeven') },
    moves: [
      { pad: 'tap', say: 'Tap ● to start speaking.', until: ['listening'] },
      { pad: 'tap', say: 'You “said” stop at breakeven. Tap ● to stop listening.', until: ['confirm'] },
      { pad: 'tap', say: 'Read the order, then tap ● on PROTECT.', until: ['result'] },
    ],
  },
  {
    title: 'Answer your desk with AI',
    what: 'The chat turns on /ai on. Sam asks; AI drafts your reply from your position.',
    action: {
      label: '/ai on, then Sam’s message',
      run: async () => {
        await send({ text: '/ai on' })
        await send({ text: 'ETH looks weak, still long?' })
      },
    },
    wait: { screens: ['message'], say: 'The message is arriving on the glasses, with an AI DRAFT…' },
    moves: [
      { pad: 'tap', say: 'Read Sam’s message and the AI DRAFT. Tap ● to review it.', until: ['reply'] },
      { pad: 'tap', say: 'Tap ● on SEND. The reply lands in the chat, quoting Sam.', until: ['result'] },
    ],
  },
  {
    title: 'Approve a trade',
    what: 'Sam proposes in the chat. You decide on the glasses.',
    action: { label: 'Propose “close half ETH”', run: () => send({ text: '/propose close half ETH' }) },
    wait: { screens: ['confirm'], say: 'The proposal is arriving on the glasses…' },
    moves: [
      {
        pad: 'tap',
        say: 'YES is selected. Tap ● to place it. The fill goes to the chat.',
        until: ['result'],
      },
    ],
  },
  {
    title: 'Price alert',
    what: 'Set in the chat, shown on the glasses and in the chat.',
    action: {
      label: 'Set an alert',
      run: () => send({ text: `/alert ETH > ${Math.floor(ethPrice() * 0.995)}` }),
    },
    wait: { screens: ['alert'], say: 'Waiting for the price check (up to 15 s)…' },
    moves: [{ pad: 'double', say: 'The alert fired. Double-tap ●● to dismiss it.' }],
  },
  {
    title: 'Share a card',
    what: 'Say “share ETH”: a position card is posted to the chat.',
    action: { label: 'Prepare the phrase', run: () => setPhrase('share ETH') },
    moves: [
      { pad: 'tap', say: 'Tap ● to start speaking.', until: ['listening'] },
      { pad: 'tap', say: 'You “said” share ETH. Tap ● to stop. Watch the chat.', until: ['result'] },
    ],
  },
  {
    title: 'News from your channels',
    what: 'A channel you watch posts about ETH. Say “ETH news”.',
    action: {
      label: 'Post in a news channel',
      run: async () => {
        setPhrase('ETH news')
        await send({ channel: 'ETH ETF inflows hit a record this week' })
      },
    },
    moves: [
      { pad: 'tap', say: 'Tap ● to start speaking.', until: ['listening'] },
      { pad: 'tap', say: 'You “said” ETH news. Tap ● to stop.', until: ['digest'] },
      { pad: 'down', say: 'Your chat and channels about ETH. Swipe ▼ to read the next one.' },
    ],
  },
  {
    title: 'Your wallets',
    what: 'Trust Wallet and Gram Wallet, read-only.',
    action: { label: 'Prepare the phrase', run: () => setPhrase("what's in my wallets?") },
    moves: [
      { pad: 'tap', say: 'Tap ● to start speaking.', until: ['listening'] },
      { pad: 'tap', say: 'You “said” what’s in my wallets? Tap ● to stop.', until: ['answer', 'wallets'] },
    ],
  },
]

const stepsEl = $('steps')
const insText = $('insText')
const insStep = $('insStep')
const instruction = $('instruction')

const tour = {
  guided: true,
  index: 0,
  /** -1: the step's action has not run; moves.length: the step is done. */
  move: -1,
  waiting: false,
  done: new Set<number>(),
  pending: undefined as Move | undefined,

  get step(): Step | undefined {
    return STEPS[this.index]
  },

  expected(): Pad | undefined {
    if (!this.guided || this.waiting || this.pending) return undefined
    const s = this.step
    return s && this.move >= 0 ? s.moves[this.move]?.pad : undefined
  },

  allows(key: Pad): boolean {
    return !this.guided || this.expected() === key
  },

  refuse(key: Pad): void {
    const want = this.expected()
    const b = ring.querySelector<HTMLElement>(`[data-pad="${key}"]`)
    b?.classList.remove('nope')
    void b?.offsetWidth
    b?.classList.add('nope')
    this.say(
      want
        ? `Not this one: press ${PAD_LABEL[want]}.`
        : this.move < 0 && this.step?.action
          ? `First click “${this.step.action.label}” in the tour.`
          : this.done.size === STEPS.length
            ? 'Tour complete. Switch to Free play to use every button.'
            : 'One second, the glasses are updating.',
      true,
    )
  },

  say(text: string, warn = false): void {
    insText.textContent = text
    instruction.classList.toggle('warn', warn)
  },

  /** Starts step `i`: from the home screen, so what arrives opens right away. */
  open(i: number): void {
    this.index = Math.max(0, Math.min(STEPS.length - 1, i))
    this.pending = undefined
    this.waiting = false
    gmenu.hidden = true
    gclosed.hidden = true
    const s = this.step!
    this.move = s.action ? -1 : 0
    if (i > 0) controller.home()
    this.draw()
  },

  async act(): Promise<void> {
    const s = this.step
    if (!s?.action || this.move >= 0) return
    if (s.wait) this.waiting = true
    this.move = 0
    this.draw()
    await s.action.run()
    if (s.wait?.screens.includes(screen)) this.waiting = false
    this.draw()
  },

  pressed(key: Pad): void {
    if (!this.guided) return
    const m = this.step?.moves[this.move]
    if (!m || m.pad !== key) return
    if (m.until && !m.until.includes(screen)) {
      this.pending = m
      this.draw()
      // The glasses can skip a screen; never leave the tester stuck.
      setTimeout(() => this.pending === m && this.next(), 6_000)
      return
    }
    this.next()
  },

  screen(name: string): void {
    const s = this.step
    if (!this.guided || !s) return
    if (this.waiting && s.wait?.screens.includes(name)) {
      this.waiting = false
      this.draw()
    }
    if (this.pending?.until?.includes(name)) this.next()
  },

  next(): void {
    this.pending = undefined
    this.move++
    const s = this.step!
    if (this.move >= s.moves.length) {
      this.done.add(this.index)
      this.draw()
      if (this.index + 1 < STEPS.length) {
        const from = this.index
        setTimeout(() => this.guided && this.index === from && this.open(from + 1), 2_200)
      }
      return
    }
    this.draw()
  },

  draw(): void {
    const s = this.step!
    insStep.textContent = this.guided ? `Step ${this.index + 1} / ${STEPS.length}` : 'Free play'
    if (!this.guided) this.say('Every button and the chat are yours. Open the bot Menu in the chat.')
    else if (this.done.size === STEPS.length)
      this.say('Tour complete ✓ Switch to Free play to try anything, including the bot Menu.')
    else if (this.move < 0) this.say(`Click “${s.action!.label}” below to start this step.`)
    else if (this.waiting) this.say(s.wait!.say)
    else if (this.pending) this.say('…')
    else if (this.move >= s.moves.length) this.say('Done ✓ Next step in a moment.')
    else this.say(s.moves[this.move].say)

    const want = this.expected()
    ring.querySelectorAll<HTMLButtonElement>('[data-pad]').forEach(b => {
      const k = b.dataset.pad as Pad
      b.classList.toggle('pulse', want === k)
      b.classList.toggle('off', this.guided && want !== k)
    })
    chatInput.disabled = this.guided
    chatInput.placeholder = this.guided ? 'In the tour, the page writes for Sam' : 'Message as Sam'

    stepsEl.innerHTML = STEPS.map((st, i) => {
      const on = this.guided && i === this.index
      const done = this.done.has(i)
      return `<li class="${on ? 'on' : ''}${done ? ' done' : ''}">
        <button type="button" class="step-title" data-open="${i}"><span class="n">${done ? '✓' : i + 1}</span>${esc(st.title)}</button>
        ${
          on
            ? `<p>${esc(st.what)}</p>${
                st.action && this.move < 0
                  ? `<div class="step-actions"><button type="button" class="btn btn-primary btn-sm" data-act>${esc(st.action.label)}</button></div>`
                  : ''
              }`
            : ''
        }
      </li>`
    }).join('')
  },
}

stepsEl.addEventListener('click', e => {
  const el = e.target as HTMLElement
  if (el.closest('[data-act]')) return void tour.act()
  const o = el.closest<HTMLElement>('[data-open]')?.dataset.open
  if (o === undefined) return
  if (!tour.guided) setMode(true)
  tour.open(Number(o))
})

function setMode(guided: boolean): void {
  tour.guided = guided
  document.querySelectorAll<HTMLButtonElement>('.mode button').forEach(b => {
    b.classList.toggle('on', (b.dataset.mode === 'guided') === guided)
  })
  $('tour').classList.toggle('free', !guided)
  if (guided) tour.open(tour.index)
  else tour.draw()
}
document.querySelector('.mode')!.addEventListener('click', e => {
  const m = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-mode]')?.dataset.mode
  if (m) setMode(m === 'guided')
})

// ---------- gallery ----------

const GALLERY: Record<string, [string, string][]> = {
  read: [
    ['read-glance', 'Glance'],
    ['read-markets', 'Markets'],
    ['read-position', 'Position'],
    ['read-chart', '24 h chart'],
    ['read-odds', 'Odds'],
    ['read-wallets', 'Wallets'],
  ],
  write: [
    ['write-listening', 'Listening'],
    ['write-close-confirm', '“close half”'],
    ['write-close-done', 'Filled'],
    ['write-stop-confirm', '“stop at breakeven”'],
    ['write-bet-confirm', '“bet 10 dollars on yes”'],
    ['write-answer', 'Ask'],
  ],
  tg: [
    ['tg-pair', 'Link a chat'],
    ['tg-ai-draft', 'Message + AI draft'],
    ['tg-reply-confirm', 'SEND or NO'],
    ['tg-proposal', 'Proposal'],
    ['tg-alert', 'Alert'],
    ['tg-channel-post', 'Channel post'],
    ['tg-news', '“ETH news”'],
    ['tg-digest', 'News digest'],
    ['tg-shared', 'Card shared'],
  ],
}
const grid = $('galleryGrid')
function drawGallery(tab: string): void {
  grid.innerHTML = GALLERY[tab]
    .map(
      ([f, c]) =>
        `<figure><img src="/screens/${f}.png" alt="${esc(c)}" loading="lazy" /><figcaption>${esc(c)}</figcaption></figure>`,
    )
    .join('')
}
$('galleryTabs').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tab]')
  if (!b) return
  document.querySelectorAll('#galleryTabs button').forEach(x => x.classList.toggle('on', x === b))
  drawGallery(b.dataset.tab!)
})
drawGallery('read')

// The bot's /help, from the code the bot runs.
$('botHelp').innerHTML = bubbleText(HELP)

// ---------- start ----------

tour.open(0)
controller.draw()
await send({ text: '/status' })
// The opening /status links the chat; keep only the bot's answers in view.
mine.length = 0
renderChat()

setInterval(async () => {
  if (!controller.pollable) return
  await controller.refresh()
  await syncChat()
}, config.pollMs)
setInterval(() => controller.tick(), 1_000)
