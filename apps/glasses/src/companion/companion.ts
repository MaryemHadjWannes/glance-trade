// Companion page shown in the Even Realities app on the phone:
// account KPIs, a live mirror of the glasses, quick commands, positions and activity.
import type { AccountState, InboxItem, TelegramStatus } from '@hl-glance/shared'
import type { SimMessage } from '../api/client'
import type { LogKind } from '../core/controller'
import { fmtFundingApr, fmtPct, fmtPrice, fmtSigned, fmtUsd } from '../core/format'
import { drawSpec } from '../display/draw'
import { CANVAS, imageKey, type Layout, type MenuItem } from '../display/layout'
import './companion.css'

export type LinkStatus = 'ok' | 'listening' | 'error' | 'wait'

export type CompanionHandlers = {
  onCommand: (text: string) => void
  onSelect: (coin: string) => void
  /** Asks the API for a pairing code to send to the bot. */
  onPair: () => void
  /** Paper and demo accounts: back to $10,000, with or without realistic demo positions. */
  onResetPaper: (demo: boolean) => void
  /** Offline Telegram simulator (mock mode): a message, a forwarded post or a button press. */
  onSimulate: (body: SimBody) => void
}

type SimBody = { text?: string; callback?: string; forwarded?: boolean; channel?: string }

const SIM_COMMANDS: { label: string; body: SimBody }[] = [
  { label: '/propose close half ETH', body: { text: '/propose close half ETH' } },
  { label: '/propose flat SOL', body: { text: '/propose flat SOL' } },
  { label: '/alert ETH > 3000', body: { text: '/alert ETH > 3000' } },
  { label: '/ai on', body: { text: '/ai on' } },
  { label: 'Chat: "ETH looks weak, still long?"', body: { text: 'ETH looks weak, still long?' } },
  { label: 'Channel post', body: { channel: 'ETH ETFs see record inflows this week' } },
  { label: 'Forward a news post', body: { text: 'BTC miners sell less this month', forwarded: true } },
  { label: '/digest', body: { text: '/digest' } },
  { label: '/news', body: { text: '/news' } },
  { label: '/status', body: { text: '/status' } },
]

/** What you can say, grouped the way you think about it. */
const QUICK_COMMANDS: { group: string; items: string[] }[] = [
  {
    group: 'Ask',
    items: [
      'how much is in my account?',
      "what's my PnL?",
      "what's in my wallets?",
      'BTC price?',
      'what is a stop?',
    ],
  },
  {
    group: 'Trade',
    items: [
      'close half',
      'stop at breakeven',
      'stop 3,300 target 3,600',
      'remove stop',
      'long 0.1 ETH',
      'short $200 of SOL',
    ],
  },
  { group: 'Odds', items: ['odds', 'bet 10 dollars on yes', 'how are my bets?'] },
  { group: 'Share', items: ['share', 'ETH news'] },
]
const MAX_LOG_ENTRIES = 12
/** Glasses text brightness (0–4) → opacity in the mirror. */
const BRIGHTNESS_OPACITY = [0.3, 0.45, 0.62, 0.82, 1]

/** The app icon (scripts/make-icon.mjs): a rising trade line above a pair of glasses. */
const GLASSES_ICON = `<svg viewBox="0 0 24 24" width="26" height="26" shape-rendering="crispEdges" aria-hidden="true"><g fill="currentColor"><rect x="18" y="0" width="2" height="2"/><rect x="20" y="0" width="2" height="2"/><rect x="22" y="0" width="2" height="2"/><rect x="20" y="2" width="2" height="2"/><rect x="22" y="2" width="2" height="2"/><rect x="18" y="4" width="2" height="2"/><rect x="22" y="4" width="2" height="2"/><rect x="4" y="6" width="2" height="2"/><rect x="16" y="6" width="2" height="2"/><rect x="2" y="8" width="2" height="2"/><rect x="6" y="8" width="2" height="2"/><rect x="14" y="8" width="2" height="2"/><rect x="0" y="10" width="2" height="2"/><rect x="8" y="10" width="2" height="2"/><rect x="12" y="10" width="2" height="2"/><rect x="10" y="12" width="2" height="2"/><rect x="2" y="14" width="2" height="2"/><rect x="4" y="14" width="2" height="2"/><rect x="6" y="14" width="2" height="2"/><rect x="16" y="14" width="2" height="2"/><rect x="18" y="14" width="2" height="2"/><rect x="20" y="14" width="2" height="2"/><rect x="0" y="16" width="2" height="2"/><rect x="8" y="16" width="2" height="2"/><rect x="10" y="16" width="2" height="2"/><rect x="12" y="16" width="2" height="2"/><rect x="14" y="16" width="2" height="2"/><rect x="22" y="16" width="2" height="2"/><rect x="0" y="18" width="2" height="2"/><rect x="8" y="18" width="2" height="2"/><rect x="14" y="18" width="2" height="2"/><rect x="22" y="18" width="2" height="2"/><rect x="0" y="20" width="2" height="2"/><rect x="8" y="20" width="2" height="2"/><rect x="14" y="20" width="2" height="2"/><rect x="22" y="20" width="2" height="2"/><rect x="2" y="22" width="2" height="2"/><rect x="4" y="22" width="2" height="2"/><rect x="6" y="22" width="2" height="2"/><rect x="16" y="22" width="2" height="2"/><rect x="18" y="22" width="2" height="2"/><rect x="20" y="22" width="2" height="2"/></g></svg>`

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const TEMPLATE = `
<div class="shell">
  <header class="topbar">
    <div class="brand">
      <span class="mark">${GLASSES_ICON}</span>
      <div>
        <div class="title">Glance Trade</div>
        <div class="subtitle">Your trading session on Even G2</div>
      </div>
    </div>
    <div class="pills">
      <span data-ref="network" class="pill">—</span>
      <span data-ref="link" class="pill pill-wait"><i></i><b>Connecting</b></span>
    </div>
  </header>

  <section class="kpis">
    <div class="kpi"><label>Account value</label><strong data-ref="value">—</strong></div>
    <div class="kpi"><label>Unrealized PnL</label><strong data-ref="pnl">—</strong></div>
    <div class="kpi"><label>Open positions</label><strong data-ref="count">—</strong></div>
  </section>

  <div class="grid">
    <div class="col">
      <section class="card">
        <div class="card-head"><h2>On your glasses</h2><span class="muted">Live mirror</span></div>
        <div class="device">
          <div class="preview-wrap" data-ref="previewWrap">
            <div class="preview" data-ref="preview"></div>
            <div class="g-menu" data-ref="menu" hidden></div>
            <div class="closed" data-ref="closed" hidden>
              <p>The app was closed on the glasses.</p>
              <button type="button" data-ref="reopen">Reopen</button>
            </div>
          </div>
        </div>
        <div class="pad" data-ref="pad" hidden>
          <div class="pad-keys">
            <button type="button" data-pad="tap" class="pad-main">Tap</button>
            <button type="button" data-pad="up">Swipe ↑</button>
            <button type="button" data-pad="down">Swipe ↓</button>
            <button type="button" data-pad="menu">Menu</button>
            <button type="button" data-pad="double">Double-tap</button>
          </div>
          <p class="pad-hint">The glasses touchpad. Keys: <kbd>Space</kbd> tap · <kbd>↑</kbd> <kbd>↓</kbd> swipe · <kbd>M</kbd> menu · <kbd>Esc</kbd> double-tap</p>
        </div>
        <form class="cmd" data-ref="form">
          <input data-ref="input" placeholder="Type what you would say…" autocomplete="off" aria-label="Command" />
          <button type="submit">Send</button>
        </form>
        <div class="groups">
          ${QUICK_COMMANDS.map(
            g =>
              `<div class="group"><span class="group-name">${g.group}</span><div class="chips">${g.items
                .map(
                  q =>
                    `<button type="button" class="chip" data-command="${escapeHtml(q)}">${escapeHtml(q)}</button>`,
                )
                .join('')}</div></div>`,
          ).join('')}
        </div>
      </section>

      <section class="card">
        <div class="card-head"><h2>Activity</h2></div>
        <ul class="feed" data-ref="log"><li class="feed-empty">Voice commands and orders appear here.</li></ul>
      </section>
    </div>

    <div class="col">
      <section class="card">
        <div class="card-head"><h2>Positions</h2><span class="muted" data-ref="updated"></span></div>
        <div class="acct" data-ref="acct"></div>
        <div class="rows" data-ref="rows"><div class="empty">Loading…</div></div>
        <div class="actions" data-ref="paperActions" hidden>
          <button type="button" class="chip" data-ref="demoBtn">Load demo positions</button>
          <button type="button" class="chip" data-ref="resetBtn">Reset to $10,000</button>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><h2>Telegram desk</h2><span data-ref="tgPill" class="pill pill-wait"><i></i><b>Checking</b></span></div>
        <p class="muted" data-ref="tgText">Fills and alerts go to one Telegram chat. Proposals from that chat are approved on the glasses.</p>
        <div class="actions"><button type="button" class="chip" data-ref="tgPair">Get pairing code</button><code data-ref="tgCode"></code></div>
        <ul class="tg-alerts" data-ref="tgAlerts"></ul>
        <div class="tg-sim" data-ref="tgSim" hidden>
          <div class="tg-sim-head">Simulated chat <span class="muted">· demo mode, no bot needed</span></div>
          <ul class="tg-chat" data-ref="tgChat"><li class="feed-empty">Messages from the bot appear here.</li></ul>
          <form class="cmd" data-ref="tgForm">
            <input data-ref="tgInput" placeholder="Message as Sam, e.g. /propose close half ETH" autocomplete="off" aria-label="Telegram message" />
            <button type="submit">Send</button>
          </form>
          <div class="chips">
            ${SIM_COMMANDS.map((c, i) => `<button type="button" class="chip" data-sim="${i}">${escapeHtml(c.label)}</button>`).join('')}
          </div>
        </div>
      </section>
    </div>
  </div>

  <footer class="foot">Testnet, paper or read-only · no user funds held · not financial advice</footer>
</div>`

/** Glasses input from the on-page touchpad (browser, no glasses connected). */
export type PadInput =
  | { type: 'tap' }
  | { type: 'swipe'; dir: 1 | -1 }
  | { type: 'menuOpen' }
  | { type: 'menu'; id: number }
  | { type: 'menuClose' }
  | { type: 'double' }

export class Companion {
  private readonly refs: Record<string, HTMLElement> = {}
  private menuItems: MenuItem[] = []
  private menuIndex = 0
  private pad?: (input: PadInput) => void
  private previewToken = 0

  constructor(root: HTMLElement, handlers: CompanionHandlers) {
    root.innerHTML = TEMPLATE
    root.querySelectorAll<HTMLElement>('[data-ref]').forEach(el => (this.refs[el.dataset.ref!] = el))

    const input = this.refs.input as HTMLInputElement
    this.refs.form.addEventListener('submit', e => {
      e.preventDefault()
      const text = input.value.trim()
      if (!text) return
      input.value = ''
      handlers.onCommand(text)
    })
    root
      .querySelectorAll<HTMLButtonElement>('[data-command]')
      .forEach(b => b.addEventListener('click', () => handlers.onCommand(b.dataset.command!)))
    this.refs.rows.addEventListener('click', e => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-coin]')
      if (row) handlers.onSelect(row.dataset.coin!)
    })

    this.refs.tgPair.addEventListener('click', () => handlers.onPair())
    this.refs.demoBtn.addEventListener('click', () => handlers.onResetPaper(true))
    this.refs.resetBtn.addEventListener('click', () => handlers.onResetPaper(false))
    const tgInput = this.refs.tgInput as HTMLInputElement
    this.refs.tgForm.addEventListener('submit', e => {
      e.preventDefault()
      const text = tgInput.value.trim()
      if (!text) return
      tgInput.value = ''
      handlers.onSimulate({ text })
    })
    root
      .querySelectorAll<HTMLButtonElement>('[data-sim]')
      .forEach(b =>
        b.addEventListener('click', () => handlers.onSimulate(SIM_COMMANDS[Number(b.dataset.sim)].body)),
      )
    this.refs.tgChat.addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-callback]')
      if (b) handlers.onSimulate({ callback: b.dataset.callback })
    })

    // Reloading the page starts the app again on the glasses.
    this.refs.reopen.addEventListener('click', () => location.reload())

    new ResizeObserver(() => this.fitPreview()).observe(this.refs.previewWrap)
    this.fitPreview()
  }

  /**
   * No glasses connected (a plain browser, the hosted demo): show a touchpad under the mirror,
   * with keyboard shortcuts, and draw the glasses menu on the mirror.
   */
  enableControls(onInput: (input: PadInput) => void): void {
    if (this.pad) return
    this.pad = onInput
    this.refs.pad.hidden = false
    this.refs.pad.addEventListener('click', e => {
      const key = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-pad]')?.dataset.pad
      if (key) this.padKey(key)
    })
    this.refs.menu.addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-menu]')
      if (b) this.chooseMenu(Number(b.dataset.menu))
    })
    document.addEventListener('keydown', e => {
      const target = e.target as HTMLElement
      if (target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return
      const key = {
        ' ': 'tap',
        Enter: 'tap',
        ArrowUp: 'up',
        ArrowDown: 'down',
        m: 'menu',
        M: 'menu',
        Escape: 'double',
      }[e.key]
      if (!key) return
      e.preventDefault()
      this.padKey(key)
    })
  }

  private padKey(key: string): void {
    const menuOpen = !this.refs.menu.hidden
    if (menuOpen) {
      // The menu takes the touchpad while it is open, as on the glasses.
      if (key === 'up' || key === 'down') {
        this.menuIndex =
          (this.menuIndex + (key === 'down' ? 1 : -1) + this.menuItems.length) % this.menuItems.length
        this.drawMenu()
      } else if (key === 'tap') this.chooseMenu(this.menuItems[this.menuIndex]?.id)
      else this.closeMenu()
      return
    }
    if (key === 'tap') this.pad?.({ type: 'tap' })
    else if (key === 'up' || key === 'down') this.pad?.({ type: 'swipe', dir: key === 'down' ? 1 : -1 })
    else if (key === 'double') this.pad?.({ type: 'double' })
    else if (key === 'menu' && this.menuItems.length) {
      this.menuIndex = 0
      this.refs.menu.hidden = false
      this.drawMenu()
      this.pad?.({ type: 'menuOpen' })
    }
  }

  private drawMenu(): void {
    this.refs.menu.innerHTML = this.menuItems
      .map(
        (m, i) =>
          `<button type="button" data-menu="${m.id}" class="${i === this.menuIndex ? 'on' : ''}">${escapeHtml(m.name)}</button>`,
      )
      .join('')
  }

  private chooseMenu(id: number | undefined): void {
    this.refs.menu.hidden = true
    if (id !== undefined) this.pad?.({ type: 'menu', id })
  }

  private closeMenu(): void {
    this.refs.menu.hidden = true
    this.pad?.({ type: 'menuClose' })
  }

  /** Shown after the app was closed on the glasses; hidden again on any glasses input. */
  setClosed(closed: boolean): void {
    this.refs.closed.hidden = !closed
  }

  setLink(status: LinkStatus, text: string): void {
    const el = this.refs.link
    el.className = `pill pill-${status}`
    el.querySelector('b')!.textContent = text
  }

  renderState(state: AccountState, selectedCoin?: string): void {
    const demo = state.network !== 'testnet'
    this.refs.network.textContent = { mock: 'Demo data', paper: 'Paper · live prices', testnet: 'Testnet' }[
      state.network
    ]
    this.refs.network.className = `pill ${demo ? 'pill-demo' : 'pill-net'}`
    this.refs.value.textContent = fmtUsd(state.accountValue)
    this.refs.pnl.textContent = fmtSigned(state.totalPnl)
    this.refs.pnl.className = state.totalPnl >= 0 ? 'up' : 'down'
    this.refs.count.textContent = String(state.positions.length)
    this.refs.updated.textContent = `Updated ${new Date(state.time).toLocaleTimeString()}`

    const sel = (coin: string) => (coin === selectedCoin ? ' sel' : '')
    const positionRows = state.positions.map(p => {
      const coin = escapeHtml(p.coin)
      const long = p.size > 0
      const facts = [
        `${Math.abs(p.size)} ${coin}${p.notional ? ` · ${fmtUsd(p.notional, 0)}` : ''}`,
        `entry ${fmtPrice(p.entry)}`,
        `mark ${fmtPrice(p.mark)}`,
        p.liq ? `liq ${fmtPrice(p.liq)}` : '',
        p.funding === undefined ? '' : `funding ${fmtSigned(p.funding)}`,
      ].filter(Boolean)
      return `<button type="button" class="row${sel(p.coin)}" data-coin="${coin}">
        <span class="row-main"><span class="coin">${coin}</span><span class="tag ${long ? 'long' : 'short'}">${long ? 'Long' : 'Short'} ${p.leverage}x</span></span>
        <span class="row-facts">${facts.map(f => `<span>${f}</span>`).join('<i>·</i>')}</span>
        <span class="row-num ${p.pnl >= 0 ? 'up' : 'down'}">${fmtSigned(p.pnl)}<small>ROE ${fmtPct(p.pnlPct)}</small></span>
      </button>`
    })
    const watchRows = state.market
      .filter(q => !state.positions.some(p => p.coin === q.coin))
      .map(q => {
        const coin = escapeHtml(q.coin)
        const facts = [
          q.maxLeverage ? `up to ${q.maxLeverage}x` : '',
          q.funding === undefined ? '' : `funding ${fmtFundingApr(q.funding)}`,
        ].filter(Boolean)
        return `<button type="button" class="row watch${sel(q.coin)}" data-coin="${coin}">
          <span class="row-main"><span class="coin">${coin}</span><span class="tag">Watch</span></span>
          <span class="row-facts">${facts.map(f => `<span>${f}</span>`).join('<i>·</i>')}</span>
          <span class="row-num">${fmtPrice(q.price)}<small class="${q.changePct >= 0 ? 'up' : 'down'}">${fmtPct(q.changePct)} 24h</small></span>
        </button>`
      })
    const rows = [...positionRows, ...watchRows]
    this.refs.rows.innerHTML = rows.join('') || '<div class="empty">No positions</div>'
    const stat = (label: string, value: string, cls = '') =>
      `<div><label>${label}</label><b class="${cls}">${value}</b></div>`
    this.refs.acct.innerHTML =
      state.available === undefined
        ? ''
        : [
            stat('Available', fmtUsd(state.available)),
            stat('Margin used', fmtUsd(state.marginUsed ?? 0)),
            ...(state.realizedPnl !== undefined
              ? [stat('Realized', fmtSigned(state.realizedPnl), state.realizedPnl >= 0 ? 'up' : 'down')]
              : []),
            ...(state.fees !== undefined ? [stat('Fees paid', fmtUsd(state.fees))] : []),
          ].join('')
    this.refs.paperActions.hidden = state.network === 'testnet'
  }

  /** Draws the same Layout the glasses receive, scaled to the card width. */
  async renderMirror(layout: Layout): Promise<void> {
    const token = ++this.previewToken
    this.menuItems = layout.menu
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
        const opacity = BRIGHTNESS_OPACITY[b.color ?? 4]
        return `<div class="g-text" style="${box};${border}padding:${b.padding ?? 0}px;opacity:${opacity}">${escapeHtml(b.content)}</div>`
      }),
    )
    if (token === this.previewToken) this.refs.preview.innerHTML = parts.join('')
  }

  renderTelegram(status: TelegramStatus | undefined, inbox: InboxItem[]): void {
    const pill = this.refs.tgPill
    const linked = status?.linked ?? false
    pill.className = `pill ${linked ? 'pill-ok' : status ? 'pill-wait' : 'pill-error'}`
    pill.querySelector('b')!.textContent = !status
      ? 'Unavailable'
      : linked
        ? `Linked · ${status.chatTitle ?? 'chat'}`
        : status.enabled
          ? 'Not linked'
          : 'No bot (demo)'
    this.refs.tgPair.hidden = linked || !status
    if (linked) this.refs.tgCode.textContent = ''
    const alerts = status?.alerts ?? []
    const pending = inbox.length ? `<li class="muted">${inbox.length} waiting on the glasses</li>` : ''
    this.refs.tgAlerts.innerHTML =
      alerts
        .map(
          a => `<li>Alert · ${escapeHtml(a.coin)} ${a.above ? 'above' : 'below'} ${fmtPrice(a.price)}</li>`,
        )
        .join('') + pending
  }

  showPairCode(code: string, bot?: string, demo = false): void {
    this.refs.tgCode.textContent = demo
      ? `/start ${code}  →  in the simulated chat below (demo, no bot)`
      : `/start ${code}${bot ? `  →  @${bot}` : ''}`
  }

  /** Shows the simulated chat when the API runs in demo mode. */
  renderSimulator(messages: SimMessage[] | undefined): void {
    this.refs.tgSim.hidden = !messages
    if (!messages) return
    const chat = this.refs.tgChat
    if (!messages.length) return
    chat.innerHTML = messages
      .slice(-8)
      .map(
        m =>
          `<li class="${m.text.startsWith('🕶') ? 'mine' : ''}"><span class="tg-bot">${m.text.startsWith('🕶') ? 'You, from the glasses' : 'Bot'}</span>${
            m.photo?.startsWith('data:image/png;base64,')
              ? `<img class="tg-photo" src="${m.photo}" alt="Shared position card">`
              : ''
          }${escapeHtml(m.text).replace(/\n/g, '<br>')}${
            m.buttons?.length
              ? `<div class="tg-buttons">${m.buttons
                  .map(b =>
                    // A share button opens the contact picker in the real Telegram app only.
                    b.switchInline !== undefined
                      ? `<span class="chip" title="Opens Telegram's contact picker in the real app">${escapeHtml(b.text)}</span>`
                      : `<button type="button" class="chip" data-callback="${escapeHtml(b.data)}">${escapeHtml(b.text)}</button>`,
                  )
                  .join('')}</div>`
              : ''
          }</li>`,
      )
      .join('')
    chat.scrollTop = chat.scrollHeight
  }

  log(kind: LogKind, text: string): void {
    const list = this.refs.log
    list.querySelector('.feed-empty')?.remove()
    const label = { heard: 'Voice', info: 'Info', error: 'Error', order: 'Order' }[kind]
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    const li = document.createElement('li')
    li.className = `feed-${kind}`
    li.innerHTML = `<span class="dot"></span><span class="what"><b>${label}</b> <span></span></span><time>${time}</time>`
    li.querySelector('.what span')!.textContent = kind === 'heard' ? `“${text}”` : text
    list.prepend(li)
    while (list.children.length > MAX_LOG_ENTRIES) list.lastChild?.remove()
  }

  private fitPreview(): void {
    const scale = this.refs.previewWrap.clientWidth / CANVAS.width
    this.refs.preview.style.transform = `scale(${scale})`
    this.refs.previewWrap.style.height = `${CANVAS.height * scale}px`
  }
}
