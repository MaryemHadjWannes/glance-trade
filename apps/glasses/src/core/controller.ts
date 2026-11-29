// App controller: the screen state machine.
// Pure TypeScript with injected dependencies, so it runs and is tested without the G2 bridge.
//
// Gestures (onTap, onSwipe, onDoubleTap, onMenu) change `screen`; layout() turns the screen
// and the latest data into a Layout (screens/), which the renderer sends to the glasses.
// Sections below: rendering · data (state, candles, odds, wallets, Telegram) · inbox ·
// input (gestures and menu) · Telegram pairing · voice flow (listen → plan → confirm → result)
// · Telegram replies, share and digest.
import {
  GLOSSARY,
  type AccountState,
  type Bet,
  type BetPlan,
  type OddsResponse,
  type WalletsResponse,
  type DigestResponse,
  type InboxItem,
  type OrderPlan,
  type TelegramStatus,
} from '@hl-glance/shared'
import type { ShareCard, ShareInput } from '../display/share-card'
import type { Api } from '../api/client'
import type { Layout } from '../display/layout'
import {
  MenuAction,
  accountLayout,
  answerLayout,
  canReply,
  confirmLayout,
  digestKey,
  detailsLayout,
  digestLayout,
  fillsLayout,
  GUIDE,
  guideLayout,
  wordsLayout,
  betConfirmLayout,
  walletsLayout,
  ODDS_EXAMPLES,
  VOICE_EXAMPLES,
  VOICE_LANGUAGES,
  VIEWS,
  type HomeView,
  type VoiceLanguage,
  homeLayout,
  inboxLayout,
  itemsOf,
  listeningLayout,
  loadingLayout,
  pairLayout,
  replyConfirmLayout,
  resultLayout,
  thinkingLayout,
  type TelegramInfo,
} from './screens'

type Proposal = Extract<InboxItem, { kind: 'proposal' }>
/** Who a voice reply goes to: an inbox item (quoted in Telegram) or the linked chat itself. */
type ReplyTarget = { itemId?: string; to: string; chat?: string; quote?: string }
/** A ready-made answer in a message's menu (native Messages style). */
type QuickReply = { label: string; text?: string; shareCoin?: string }
/** Menu ids of quick replies: QUICK_BASE + index. */
const QUICK_BASE = 20

export type Screen =
  | { name: 'home' }
  | { name: 'account' }
  | { name: 'listening'; startedAt: number; reply?: ReplyTarget }
  | { name: 'thinking'; heard?: string; note?: string }
  | { name: 'confirm'; plan: OrderPlan; yes: boolean; expiresAt: number; heard?: string; proposal?: Proposal }
  | { name: 'result'; ok: boolean; text: string; until: number; postedTo?: string; stat?: string }
  | { name: 'inbox'; id: string; fresh?: boolean }
  | { name: 'pair'; code?: string; bot?: string; demo?: boolean; expiresAt: number }
  | { name: 'reply'; target: ReplyTarget; text: string; yes: boolean; expiresAt: number }
  | { name: 'digest'; digest?: DigestResponse; selected: number }
  | { name: 'guide'; step: number }
  | { name: 'details' }
  | { name: 'fills' }
  | { name: 'words'; i: number }
  | { name: 'betConfirm'; plan: BetPlan; yes: boolean; expiresAt: number; heard?: string }
  | { name: 'wallets' }
  | { name: 'answer'; heard: string; text: string; shown: number; coin?: string }

export type LogKind = 'heard' | 'info' | 'error' | 'order'

/** Small persistent key/value store (localStorage in the WebView). */
export interface Store {
  get(key: string): string | null
  set(key: string, value: string): void
}

export type ControllerDeps = {
  api: Pick<
    Api,
    | 'state'
    | 'candles'
    | 'stt'
    | 'plan'
    | 'order'
    | 'inbox'
    | 'ack'
    | 'telegram'
    | 'pair'
    | 'digest'
    | 'reply'
    | 'share'
    | 'odds'
    | 'bet'
    | 'wallets'
  >
  /** Draws the picture posted by "share" (canvas, phone only). */
  shareCard?: (input: ShareInput) => ShareCard
  render: (layout: Layout) => void
  mic: (on: boolean) => void
  log?: (kind: LogKind, text: string) => void
  onState?: (state: AccountState) => void
  onTelegram?: (status: TelegramStatus | undefined, inbox: InboxItem[]) => void
  store?: Store
  now?: () => number
  /** First view; the app always opens on Glance, the calm home screen. */
  startView?: HomeView
  /** Time between typing steps of an answer; 0 shows it at once (tests). */
  typeMs?: number
  schedule?: (fn: () => void, ms: number) => void
}

export const MAX_LISTEN_MS = 6_000
export const CONFIRM_TIMEOUT_MS = 15_000
/** Proposals from Telegram get longer: the wearer may need to read who asked. */
export const PROPOSAL_TIMEOUT_MS = 30_000
export const RESULT_MS = 3_000
export const CANDLES_TTL_MS = 60_000
export const TELEGRAM_STATUS_TTL_MS = 30_000
/** Polymarket odds and wallet balances change slowly: no need to read them on every poll. */
export const ODDS_TTL_MS = 30_000
export const WALLETS_TTL_MS = 60_000
const ODDS_RETRY_MS = 5_000
/** Answers type out a few characters per frame (the renderer sends ~8 text updates a second). */
export const TYPE_MS = 130
const TYPE_CHARS = 5
/** Set once the gesture guide was seen (shown on first launch). */
export const GUIDE_KEY = 'hl-glance:hints-dismissed'
const FOCUS_KEY = 'hl-glance:focus'
const LANG_KEY = 'hl-glance:voice-language'
const MARKET_KEY = 'hl-glance:market'
export const VIEW_KEY = 'hl-glance:view'
const READ_KEY = 'hl-glance:read'
const READ_MAX = 200
const MARKET_ROWS = 3

const memoryStore = (): Store => {
  const m = new Map<string, string>()
  return { get: k => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }
}

export class Controller {
  screen: Screen = { name: 'home' }
  state?: AccountState
  selected = 0
  error?: string
  chart = false
  /** Focus mode: nothing opens by itself except trade proposals. */
  focus: boolean
  private guideSeen: boolean
  /** Language speech-to-text expects: English (default) or French. */
  lang: VoiceLanguage
  /** Home view: glance (clock and account), markets (list) or position (one market). */
  view: HomeView
  telegram?: TelegramStatus
  inbox: InboxItem[] = []

  private pcm: Uint8Array[] = []
  /** End of the last voice command, for the "voice → fill" time. */
  private spokenAt: number | undefined
  private candles = new Map<string, { closes: number[]; at: number }>()
  /** Inbox items already shown once; new ones open automatically. */
  private seen = new Set<string>()
  /** Messages and digest entries already read (● unread / ○ read), kept between sessions. */
  private read: Set<string>
  private telegramAt = 0
  private restoredMarket = false
  private readonly d: Required<Omit<ControllerDeps, 'shareCard' | 'startView'>> &
    Pick<ControllerDeps, 'shareCard' | 'startView'>
  /** Polymarket: the list on screen, its search and the selected row. */
  private odds?: OddsResponse
  private oddsAt = 0
  private oddsQuery?: string
  private oddsSelected = 0
  /** Trust Wallet + Gram Wallet, read-only. */
  private wallets?: WalletsResponse
  private walletsAt = 0
  /** Ticket of the answer being typed: a newer screen stops the old typing loop. */
  private typing = 0

  constructor(deps: ControllerDeps) {
    this.d = {
      ...deps,
      log: deps.log ?? (() => {}),
      onState: deps.onState ?? (() => {}),
      onTelegram: deps.onTelegram ?? (() => {}),
      store: deps.store ?? memoryStore(),
      now: deps.now ?? (() => Date.now()),
      typeMs: deps.typeMs ?? TYPE_MS,
      schedule: deps.schedule ?? ((fn, ms) => void setTimeout(fn, ms)),
    }
    this.guideSeen = this.d.store.get(GUIDE_KEY) === '1'
    this.focus = this.d.store.get(FOCUS_KEY) === '1'
    const lang = this.d.store.get(LANG_KEY)
    this.lang = lang && lang in VOICE_LANGUAGES ? (lang as VoiceLanguage) : 'en'
    try {
      this.read = new Set(JSON.parse(this.d.store.get(READ_KEY) ?? '[]') as string[])
    } catch {
      this.read = new Set()
    }
    this.view = this.d.startView ?? 'glance'
  }

  get selectedCoin(): string | undefined {
    return this.state ? itemsOf(this.state)[this.selected]?.coin : undefined
  }

  /** Screens that show live data and should be polled. */
  get pollable(): boolean {
    return ['home', 'account', 'inbox', 'pair', 'details', 'fills', 'wallets'].includes(this.screen.name)
  }

  private get telegramInfo(): TelegramInfo {
    return {
      enabled: this.telegram?.enabled ?? false,
      linked: this.telegram?.linked ?? false,
      chatTitle: this.telegram?.chatTitle,
      inbox: this.inbox.filter(i => !this.read.has(i.id)).length,
      total: this.inbox.length,
    }
  }

  private markRead(key: string): void {
    if (this.read.has(key)) return
    this.read.add(key)
    const keys = [...this.read].slice(-READ_MAX)
    this.read = new Set(keys)
    this.d.store.set(READ_KEY, JSON.stringify(keys))
  }

  // ---------- rendering ----------

  layout(): Layout {
    const s = this.screen
    const now = this.d.now()
    switch (s.name) {
      case 'home': {
        if (!this.state)
          return loadingLayout(this.error ? `Can't reach the server · ${this.error}` : 'Connecting…')
        const coin = this.selectedCoin
        const date = new Date(now)
        return homeLayout(this.state, this.selected, {
          chart: this.chart,
          closes: coin ? this.candles.get(coin)?.closes : undefined,
          closesOf: c => this.candles.get(c)?.closes,
          telegram: this.telegramInfo,
          focus: this.focus,
          lang: this.lang,
          view: this.view,
          odds: this.odds,
          oddsSelected: this.oddsSelected,
          wallets: this.wallets,
          clock: date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          // "Tue 1 Dec", like the G2 dashboard (no locale comma).
          date: `${date.toLocaleDateString('en-GB', { weekday: 'short' })} ${date.getDate()} ${date.toLocaleDateString('en-GB', { month: 'short' })}`,
        })
      }
      case 'account':
        return this.state ? accountLayout(this.state, this.lang, this.focus) : loadingLayout()
      case 'listening':
        return listeningLayout(
          this.state,
          this.selectedCoin,
          Math.ceil((now - s.startedAt) / 1000),
          s.reply && { to: s.reply.to, text: s.reply.quote },
          this.lang,
          this.view === 'odds' ? ODDS_EXAMPLES : VOICE_EXAMPLES,
        )
      case 'thinking':
        return thinkingLayout(this.state, this.selectedCoin, s.heard, s.note)
      case 'confirm':
        return confirmLayout(s.plan, s.yes, Math.max(0, Math.ceil((s.expiresAt - now) / 1000)), {
          heard: s.heard,
          from: s.proposal?.from,
          chat: s.proposal ? this.telegram?.chatTitle : undefined,
          network: this.state?.network,
        })
      case 'result':
        return resultLayout(s.ok, s.text, s.postedTo, s.stat)
      case 'inbox': {
        const items = this.notices()
        const i = items.findIndex(it => it.id === s.id)
        const item = items[i]
        if (!item) return loadingLayout('Message handled')
        const layout = inboxLayout(
          item,
          this.state,
          i,
          items.length,
          now,
          this.telegram?.chatTitle,
          s.fresh ?? true,
        )
        if (!canReply(item)) return layout
        // Menu: ready-made answers first, like the built-in Messages reply list.
        const quick = this.quickReplies(item).map((q, k) => ({ id: QUICK_BASE + k, name: `▶  ${q.label}` }))
        // With a draft, tap sends it: speaking your own reply moves to the menu.
        const drafted = item.kind === 'message' && !!item.draft
        return {
          ...layout,
          menu: [...quick, ...layout.menu.filter(m => drafted || m.id !== MenuAction.Reply)],
        }
      }
      case 'pair':
        return pairLayout(s.code, s.bot, Math.max(0, Math.ceil((s.expiresAt - now) / 1000)), s.demo)
      case 'reply':
        return replyConfirmLayout(
          s.target.to,
          s.target.chat ?? this.telegram?.chatTitle,
          s.text,
          s.yes,
          Math.max(0, Math.ceil((s.expiresAt - now) / 1000)),
        )
      case 'digest':
        return digestLayout(s.digest, now, s.selected, k => this.read.has(k))
      case 'guide':
        return guideLayout(s.step)
      case 'details':
        return this.state ? detailsLayout(this.state, this.selectedCoin ?? '') : loadingLayout()
      case 'fills':
        return this.state ? fillsLayout(this.state, now) : loadingLayout()
      case 'words':
        return wordsLayout(s.i)
      case 'betConfirm':
        return betConfirmLayout(s.plan, s.yes, Math.max(0, Math.ceil((s.expiresAt - now) / 1000)), s.heard)
      case 'wallets':
        return walletsLayout(this.wallets)
      case 'answer':
        return answerLayout(
          s.heard,
          s.text,
          s.shown,
          s.coin,
          new Date(now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        )
    }
  }

  draw(): void {
    this.d.render(this.layout())
  }

  private go(screen: Screen): void {
    this.screen = screen
    this.draw()
  }

  private showResult(ok: boolean, text: string, postedTo?: string, stat?: string): void {
    this.d.log(ok ? 'info' : 'error', text.replace(/\n/g, ' ') + (stat ? ` (${stat})` : ''))
    this.go({ name: 'result', ok, text, until: this.d.now() + RESULT_MS, postedTo, stat })
  }

  // ---------- data ----------

  /** Polls account state and the Telegram inbox. Only redraws on screens that show them. */
  async refresh(): Promise<void> {
    try {
      this.state = await this.d.api.state()
      this.error = undefined
      this.restoreMarket()
      const count = itemsOf(this.state).length
      if (this.selected >= count) this.selected = Math.max(0, count - 1)
      this.d.onState(this.state)
      void this.loadCandles()
      void this.loadExtras()
    } catch (err) {
      this.error = (err as Error).message
      this.d.log('error', `Refresh failed: ${this.error}`)
    }
    await this.syncTelegram()
    if (this.pollable) this.draw()
  }

  private restoreMarket(): void {
    if (this.restoredMarket || !this.state) return
    this.restoredMarket = true
    const saved = this.d.store.get(MARKET_KEY)
    const i = saved ? itemsOf(this.state).findIndex(it => it.coin === saved) : -1
    if (i >= 0) this.selected = i
    // First launch: a short gesture guide instead of permanent hint text.
    if (!this.guideSeen && this.screen.name === 'home') this.go({ name: 'guide', step: 0 })
  }

  private rememberMarket(): void {
    const coin = this.selectedCoin
    if (coin) this.d.store.set(MARKET_KEY, coin)
  }

  /** Telegram status every 30 s (every poll while pairing), inbox on every poll. */
  private async syncTelegram(): Promise<void> {
    const now = this.d.now()
    try {
      if (!this.telegram || this.screen.name === 'pair' || now - this.telegramAt > TELEGRAM_STATUS_TTL_MS) {
        this.telegram = await this.d.api.telegram()
        this.telegramAt = now
      }
      this.inbox = (await this.d.api.inbox()).items
      // Something arrived from a chat that was linked since the last check: refresh the status now.
      if (!this.telegram?.linked && this.inbox.length) {
        this.telegram = await this.d.api.telegram()
        this.telegramAt = now
      }
    } catch {
      // Telegram is optional: trading keeps working without it.
      this.d.onTelegram(this.telegram, this.inbox)
      return
    }
    this.d.onTelegram(this.telegram, this.inbox)

    const s = this.screen
    if (s.name === 'pair' && this.telegram.linked) {
      return this.showResult(
        true,
        `Telegram linked: ${this.telegram.chatTitle ?? 'chat'}. Fills and alerts go there now.`,
      )
    }
    // News never opens by itself; in focus mode only trade proposals do.
    const fresh = this.inbox.filter(
      i =>
        !this.seen.has(i.id) && !(i.kind === 'message' && i.quiet) && (!this.focus || i.kind === 'proposal'),
    )
    for (const i of this.inbox) this.seen.add(i.id)
    // Open the newest arrival, but never interrupt voice, a decision or a result.
    if (fresh.length && (s.name === 'home' || s.name === 'account')) this.open(fresh[0])
  }

  /** Candles for the chart (position view) or the visible rows' sparklines (markets view). */
  private async loadCandles(): Promise<void> {
    const coins =
      this.view === 'markets' && this.state
        ? (() => {
            const start = Math.floor(this.selected / MARKET_ROWS) * MARKET_ROWS
            return itemsOf(this.state)
              .slice(start, start + MARKET_ROWS)
              .map(i => i.coin)
          })()
        : this.view === 'position' && this.chart && this.selectedCoin
          ? [this.selectedCoin]
          : []
    const stale = coins.filter(c => {
      const cached = this.candles.get(c)
      return !cached || this.d.now() - cached.at >= CANDLES_TTL_MS
    })
    if (!stale.length) return
    const loaded = await Promise.all(
      stale.map(async coin => {
        try {
          const { closes } = await this.d.api.candles(coin)
          this.candles.set(coin, { closes, at: this.d.now() })
          return true
        } catch {
          return false // optional: the views work without candles
        }
      }),
    )
    if (loaded.some(Boolean) && this.screen.name === 'home') this.draw()
  }

  /** Odds on the Odds view, wallets on Glance and the Wallets page, each at its own pace. */
  private async loadExtras(force = false): Promise<void> {
    const now = this.d.now()
    const home = this.screen.name === 'home'
    const jobs: Promise<void>[] = []
    if (home && this.view === 'odds' && (force || now - this.oddsAt >= ODDS_TTL_MS))
      jobs.push(this.loadOdds())
    const wantWallets = (home && this.view === 'glance') || this.screen.name === 'wallets'
    if (wantWallets && (force || now - this.walletsAt >= WALLETS_TTL_MS)) jobs.push(this.loadWallets())
    await Promise.all(jobs)
  }

  private async loadOdds(): Promise<void> {
    this.oddsAt = this.d.now()
    try {
      this.odds = await this.d.api.odds(this.oddsQuery)
      if (this.oddsSelected >= this.odds.markets.length) this.oddsSelected = 0
      if (this.screen.name === 'home' && this.view === 'odds') this.draw()
    } catch (err) {
      // Say so on the glasses (never "Loading…" forever) and try again in a few seconds.
      this.d.log('error', `Odds: ${(err as Error).message}`)
      this.odds = {
        source: this.odds?.source ?? 'polymarket',
        markets: [],
        bets: this.odds?.bets ?? [],
        error: 'Odds unreachable',
      }
      if (this.screen.name === 'home' && this.view === 'odds') this.draw()
    }
    if (this.odds?.error) this.oddsAt = this.d.now() - ODDS_TTL_MS + ODDS_RETRY_MS
  }

  private async loadWallets(): Promise<void> {
    this.walletsAt = this.d.now()
    try {
      this.wallets = await this.d.api.wallets()
      if (this.screen.name === 'wallets' || (this.screen.name === 'home' && this.view === 'glance'))
        this.draw()
    } catch (err) {
      this.d.log('error', `Wallets: ${(err as Error).message}`)
    }
  }

  private get selectedMarketId(): string | undefined {
    return this.odds?.markets[this.oddsSelected]?.id
  }

  private setView(view: HomeView): void {
    this.view = view
    this.d.log('info', `View: ${VIEWS[view]}`)
    this.go({ name: 'home' })
    void this.loadCandles()
    void this.loadExtras(true)
  }

  /** Called every second: countdowns and timeouts. */
  tick(): void {
    const s = this.screen
    const now = this.d.now()
    if (s.name === 'listening') {
      if (now - s.startedAt >= MAX_LISTEN_MS) void this.stopListening()
      else this.draw()
    } else if (s.name === 'betConfirm') {
      if (now < s.expiresAt) return this.draw()
      this.showResult(false, 'Timed out. No bet placed.')
    } else if (s.name === 'confirm') {
      if (now < s.expiresAt) return this.draw()
      if (s.proposal) {
        this.d.log('info', 'Proposal left pending in Telegram')
        return this.go({ name: 'home' })
      }
      this.showResult(false, 'Timed out. Order cancelled.')
    } else if (s.name === 'reply') {
      if (now < s.expiresAt) return this.draw()
      this.showResult(false, 'Timed out. Reply not sent.')
    } else if (s.name === 'pair') {
      if (now >= s.expiresAt) this.showResult(false, 'Pairing code expired. Open the menu to get a new one.')
      else this.draw()
    } else if (s.name === 'result' && now >= s.until) {
      this.go({ name: 'home' })
    }
  }

  // ---------- inbox ----------

  /** Alerts and notes (proposals open as a confirm screen instead). */
  private notices(): Exclude<InboxItem, { kind: 'proposal' }>[] {
    return this.inbox.filter((i): i is Exclude<InboxItem, { kind: 'proposal' }> => i.kind !== 'proposal')
  }

  private open(item: InboxItem): void {
    if (item.kind === 'proposal') {
      this.d.log('info', `${item.from} proposes: ${item.plan.label}`)
      this.go({
        name: 'confirm',
        plan: item.plan,
        yes: true,
        expiresAt: this.d.now() + PROPOSAL_TIMEOUT_MS,
        proposal: item,
      })
      return
    }
    if (item.kind === 'alert') this.select(item.coin)
    const fresh = !this.read.has(item.id)
    this.markRead(item.id)
    this.go({ name: 'inbox', id: item.id, fresh })
  }

  private openInbox(): void {
    const first = this.inbox[0]
    if (first) this.open(first)
    else this.showResult(true, 'No new messages from Telegram.')
  }

  private async dismiss(id: string, action: 'dismiss' | 'reject' = 'dismiss'): Promise<void> {
    this.inbox = this.inbox.filter(i => i.id !== id)
    try {
      await this.d.api.ack(id, action)
    } catch (err) {
      this.d.log('error', `Telegram: ${(err as Error).message}`)
    }
  }

  // ---------- input ----------

  onTap(): void {
    const s = this.screen
    switch (s.name) {
      case 'home':
        // In the market list a tap opens the selected market; on the other views it speaks.
        if (this.view === 'markets' && this.state) return this.setView('position')
        return this.startListening()
      case 'words':
        if (s.i + 1 < GLOSSARY.length) return this.go({ name: 'words', i: s.i + 1 })
        return this.go({ name: 'home' })
      case 'betConfirm':
        if (s.yes) return void this.placeBet(s.plan)
        return this.showResult(false, 'Cancelled. No bet placed.')
      case 'wallets':
        return this.go({ name: 'account' })
      case 'listening':
        return void this.stopListening()
      case 'confirm':
        if (s.yes) return void this.execute(s.plan, s.proposal?.id)
        if (s.proposal) return void this.reject(s.proposal)
        return this.showResult(false, 'Cancelled. No order sent.')
      case 'inbox': {
        const item = this.inbox.find(i => i.id === s.id)
        // A drafted message: tap shows the draft on SEND / NO, a second tap sends it.
        if (item?.kind === 'message' && item.draft && canReply(item))
          return this.confirmReply(this.replyTarget(item), item.draft.text, false)
        return this.startListening(item && canReply(item) ? this.replyTarget(item) : undefined)
      }
      case 'reply':
        if (s.yes) return void this.sendReply(s.target, s.text)
        return this.showResult(false, 'Reply cancelled. Nothing sent.')
      case 'account':
      case 'result':
      case 'digest':
      case 'details':
      case 'fills':
        return this.go({ name: 'home' })
      case 'guide':
        if (s.step + 1 < GUIDE.length) return this.go({ name: 'guide', step: s.step + 1 })
        return this.finishGuide()
      case 'answer':
        if (s.shown < s.text.length) return this.go({ ...s, shown: s.text.length })
        return this.startListening()
      case 'thinking':
      case 'pair':
        return
    }
  }

  onSwipe(dir: 1 | -1): void {
    const s = this.screen
    if (s.name === 'home' && this.view === 'glance') {
      // Glance has nothing to scroll: swipe moves to the market list (down) or one market (up).
      return this.setView(dir === 1 ? 'markets' : 'position')
    }
    if (s.name === 'home' && this.view === 'odds') {
      const n = this.odds?.markets.length ?? 0
      if (!n) return
      this.oddsSelected = (this.oddsSelected + dir + n) % n
      return this.draw()
    }
    if (s.name === 'betConfirm') return this.go({ ...s, yes: !s.yes })
    if ((s.name === 'home' || s.name === 'details') && this.state) {
      const count = itemsOf(this.state).length
      if (count === 0) return
      this.selected = (this.selected + dir + count) % count
      this.rememberMarket()
      this.draw()
      void this.loadCandles()
    } else if (s.name === 'confirm' || s.name === 'reply') {
      this.go({ ...s, yes: !s.yes })
    } else if (s.name === 'digest') {
      const n = s.digest?.latest.length ?? 0
      if (!n) return
      const selected = (s.selected + dir + n) % n
      this.markRead(digestKey(s.digest!.latest[selected]))
      this.go({ ...s, selected })
    } else if (s.name === 'words') {
      this.go({ name: 'words', i: Math.min(Math.max(0, s.i + dir), GLOSSARY.length - 1) })
    } else if (s.name === 'guide') {
      this.go({ name: 'guide', step: Math.min(Math.max(0, s.step + dir), GUIDE.length - 1) })
    } else if (s.name === 'inbox') {
      const items = this.inbox
      const i = items.findIndex(it => it.id === s.id)
      const next = items[(i + dir + items.length) % items.length]
      if (next && next.id !== s.id) this.open(next)
    }
  }

  onLongPress(): void {
    if (this.screen.name === 'home') this.startListening()
  }

  onLongPressRelease(): void {
    if (this.screen.name === 'listening') void this.stopListening()
  }

  /** Double-tap exits only from the root page (Even Hub rule); elsewhere it goes back. */
  /** Straight back to the home screen, dropping whatever is open (the hosted demo tour uses it). */
  home(): void {
    if (this.screen.name === 'listening') this.cancelListening()
    this.go({ name: 'home' })
  }

  onDoubleTap(): 'exit' | 'back' {
    const s = this.screen
    if (s.name === 'home') return 'exit'
    if (s.name === 'guide') {
      this.finishGuide()
      return 'back'
    }
    if (s.name === 'listening') this.cancelListening()
    if (s.name === 'confirm') this.d.log('info', s.proposal ? 'Proposal left pending' : 'Order cancelled')
    if (s.name === 'reply') this.d.log('info', 'Reply cancelled')
    if (s.name === 'betConfirm') this.d.log('info', 'Bet cancelled')
    if (s.name === 'inbox') {
      void this.dismiss(s.id)
      const next = this.inbox.find(i => i.id !== s.id && i.kind !== 'proposal')
      if (next) {
        this.open(next)
        return 'back'
      }
    }
    this.go({ name: 'home' })
    return 'back'
  }

  onMenu(id: number): void {
    const s = this.screen
    if (id >= QUICK_BASE && s.name === 'inbox') {
      const item = this.inbox.find(i => i.id === s.id)
      const q = item && this.quickReplies(item)[id - QUICK_BASE]
      if (item && q) void this.sendQuick(item, q)
      return
    }
    switch (id) {
      case MenuAction.ToggleChart:
        this.chart = !this.chart
        this.view = 'position'
        void this.loadCandles()
        return this.go({ name: 'home' })
      case MenuAction.Account:
        return this.go({ name: 'account' })
      case MenuAction.Ask:
        return this.startListening()
      case MenuAction.Words:
        return this.go({ name: 'words', i: 0 })
      case MenuAction.Wallets:
        this.go({ name: 'wallets' })
        return void this.loadExtras(true)
      case MenuAction.Bets:
        return this.answer('my paper bets', betsSummary(this.odds?.bets ?? []))
      case MenuAction.View: {
        const order = Object.keys(VIEWS) as HomeView[]
        return this.setView(order[(order.indexOf(this.view) + 1) % order.length])
      }
      case MenuAction.Markets:
        if (s.name === 'guide') return this.finishGuide()
        return this.go({ name: 'home' })
      case MenuAction.Refresh:
        this.draw()
        return void this.refresh()
      case MenuAction.ShowHints:
        return this.go({ name: 'guide', step: 0 })
      case MenuAction.Language: {
        const order = Object.keys(VOICE_LANGUAGES) as VoiceLanguage[]
        this.lang = order[(order.indexOf(this.lang) + 1) % order.length]
        this.d.store.set(LANG_KEY, this.lang)
        this.d.log('info', `Voice language: ${VOICE_LANGUAGES[this.lang]}`)
        return this.draw()
      }
      case MenuAction.Focus:
        this.focus = !this.focus
        this.d.store.set(FOCUS_KEY, this.focus ? '1' : '0')
        this.d.log('info', `Focus mode ${this.focus ? 'on: only trade proposals open by themselves' : 'off'}`)
        return s.name === 'account' ? this.draw() : this.go({ name: 'home' })
      case MenuAction.Inbox:
        return this.openInbox()
      case MenuAction.LinkTelegram:
        return void this.startPairing()
      case MenuAction.Digest:
        return void this.openDigest()
      case MenuAction.Share:
        return void this.share(this.selectedCoin)
      case MenuAction.Details:
        return this.go({ name: 'details' })
      case MenuAction.Fills:
        return this.go({ name: 'fills' })
      case MenuAction.Reply: {
        const item = s.name === 'inbox' ? this.inbox.find(i => i.id === s.id) : undefined
        if (item && canReply(item)) this.startListening(this.replyTarget(item))
        return
      }
      case MenuAction.Cancel:
        if (s.name === 'listening') this.cancelListening()
        if (s.name === 'confirm' && s.proposal) return void this.reject(s.proposal)
        if (s.name === 'confirm') this.d.log('info', 'Order cancelled')
        if (s.name === 'reply') this.d.log('info', 'Reply cancelled')
        if (s.name === 'inbox') void this.dismiss(s.id)
        return this.go({ name: 'home' })
    }
  }

  /**
   * The OS menu opens with "tap, then long-press". On home that tap has already
   * started listening: undo it silently.
   */
  onMenuOpen(): void {
    const s = this.screen
    if (s.name === 'listening' && this.d.now() - s.startedAt < 2_000) {
      this.cancelListening()
      this.go({ name: 'home' })
    }
  }

  /** WebView hidden (phone locked, app backgrounded): capture would stop anyway. */
  onHidden(): void {
    if (this.screen.name === 'listening') {
      this.cancelListening()
      this.go({ name: 'home' })
    }
  }

  onPcm(chunk: Uint8Array): void {
    if (this.screen.name === 'listening') this.pcm.push(chunk)
  }

  // ---------- Telegram pairing ----------

  private async startPairing(): Promise<void> {
    this.go({ name: 'pair', expiresAt: this.d.now() + 600_000 })
    try {
      const { code, expiresAt, botUsername, demo } = await this.d.api.pair()
      if (this.screen.name !== 'pair') return
      this.d.log('info', `Telegram pairing code ${code}`)
      this.go({
        name: 'pair',
        code,
        bot: botUsername,
        demo,
        expiresAt: Math.min(expiresAt, this.d.now() + 600_000),
      })
    } catch (err) {
      this.showResult(false, `Telegram: ${(err as Error).message}`)
    }
  }

  // ---------- voice flow ----------

  private finishGuide(): void {
    this.guideSeen = true
    this.d.store.set(GUIDE_KEY, '1')
    this.go({ name: 'home' })
  }

  private startListening(reply?: ReplyTarget): void {
    this.pcm = []
    this.d.mic(true)
    this.go({ name: 'listening', startedAt: this.d.now(), reply })
  }

  private cancelListening(): void {
    this.d.mic(false)
    this.pcm = []
  }

  async stopListening(): Promise<void> {
    if (this.screen.name !== 'listening') return
    const reply = this.screen.reply
    this.spokenAt = this.d.now()
    this.d.mic(false)
    this.go({ name: 'thinking' })

    const audio = new Uint8Array(this.pcm.reduce((n, c) => n + c.byteLength, 0))
    let offset = 0
    for (const chunk of this.pcm) {
      audio.set(chunk, offset)
      offset += chunk.byteLength
    }
    this.pcm = []

    try {
      const { text } = await this.d.api.stt(audio, this.lang)
      if (!text) return this.showResult(false, "Didn't hear anything. Tap and try again.")
      if (reply) return this.confirmReply(reply, text)
      await this.handleCommand(text, true)
    } catch (err) {
      this.showResult(false, `Voice error: ${(err as Error).message}`)
    }
  }

  /** Voice transcript or a command typed on the companion page. */
  async handleCommand(text: string, voice = false): Promise<void> {
    // The voice → fill time is measured from the end of speech; a typed command shows the order time alone.
    if (!voice) this.spokenAt = undefined
    // Typed on the companion while a reply is being dictated, or while a message is open: it's the reply.
    const s = this.screen
    if (s.name === 'listening' && s.reply) {
      this.cancelListening()
      return this.confirmReply(s.reply, text)
    }
    const open = s.name === 'inbox' ? this.inbox.find(i => i.id === s.id) : undefined
    if (open && canReply(open)) return this.confirmReply(this.replyTarget(open), text)

    this.d.log('heard', text)
    this.go({ name: 'thinking', heard: text })
    try {
      const { intent, plan, bet, error, answer } = await this.d.api.plan(
        text,
        this.selectedCoin,
        this.selectedMarketId,
      )
      if (intent.kind === 'odds') return this.openOdds(intent.query)
      if (bet) {
        return this.go({
          name: 'betConfirm',
          plan: bet,
          yes: true,
          expiresAt: this.d.now() + CONFIRM_TIMEOUT_MS,
          heard: text,
        })
      }
      if (intent.kind === 'share') return this.share(intent.coin ?? this.selectedCoin)
      if (intent.kind === 'news') return this.openDigest(intent.coin, true)
      if (intent.kind === 'ask' && answer) {
        // Account-wide questions show no market; market questions show the one asked about.
        const market = ['price', 'funding', 'position', 'liq'].includes(intent.topic)
        return this.answer(text, answer, intent.coin ?? (market ? this.selectedCoin : undefined))
      }
      if (!plan) return this.showResult(false, error ?? 'Not understood')
      this.go({ name: 'confirm', plan, yes: true, expiresAt: this.d.now() + CONFIRM_TIMEOUT_MS, heard: text })
    } catch (err) {
      this.showResult(false, (err as Error).message)
    }
  }

  /** "odds" or "odds on bitcoin": the Odds view with that search. */
  private async openOdds(query?: string): Promise<void> {
    this.oddsQuery = query
    this.oddsSelected = 0
    this.view = 'odds'
    await this.loadOdds()
    this.go({ name: 'home' })
  }

  private async placeBet(plan: BetPlan): Promise<void> {
    this.go({ name: 'thinking', note: 'Placing paper bet' })
    const sentAt = this.d.now()
    try {
      const res = await this.d.api.bet(plan)
      if (res.ok) this.d.log('order', res.message)
      this.showResult(
        res.ok,
        res.message,
        undefined,
        res.ok && this.d.now() - sentAt >= 50
          ? `placed in ${((this.d.now() - sentAt) / 1000).toFixed(1)} s`
          : undefined,
      )
      await this.loadOdds()
    } catch (err) {
      this.showResult(false, (err as Error).message)
    }
  }

  private async execute(plan: OrderPlan, proposalId?: string): Promise<void> {
    this.go({ name: 'thinking', note: plan.protect ? 'Setting triggers' : 'Sending order' })
    if (proposalId) this.inbox = this.inbox.filter(i => i.id !== proposalId)
    const sentAt = this.d.now()
    // A proposal was not spoken here: no voice time for it.
    const spokenAt = proposalId ? undefined : this.spokenAt
    this.spokenAt = undefined
    try {
      const res = await this.d.api.order(plan, proposalId)
      if (res.ok) this.d.log('order', res.message)
      // Speed, measured on the glasses: the order itself, and from the end of speech.
      const done = this.d.now()
      const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`
      // Demo fills are instant: the order time is shown only when there is one to show.
      const verb = plan.protect ? 'set' : 'fill'
      const parts = res.ok
        ? [
            done - sentAt >= 50 ? `${plan.protect ? 'set' : 'filled'} in ${sec(done - sentAt)}` : '',
            spokenAt ? `voice → ${verb} ${sec(done - spokenAt)}` : '',
          ].filter(Boolean)
        : []
      const stat = parts.length ? parts.join('  ·  ') : undefined
      this.showResult(res.ok, res.message, res.postedTo, stat)
      await this.refresh()
    } catch (err) {
      this.showResult(false, (err as Error).message)
    }
  }

  // ---------- Telegram replies, quick replies, share and digest ----------

  /** Ready-made answers. A coin you hold in the message adds "Share X card" first. */
  private quickReplies(item: InboxItem): QuickReply[] {
    const held =
      item.kind === 'message'
        ? item.coins.find(c => this.state?.positions.some(p => p.coin === c))
        : undefined
    return [
      ...(held && this.d.shareCard ? [{ label: `Share ${held} card`, shareCoin: held }] : []),
      { label: 'Got it' },
      { label: 'On it' },
      { label: 'Not now', text: 'Not now, later' },
    ]
  }

  /** Picking a ready-made answer in the menu is the confirmation: what you read is what is sent. */
  private async sendQuick(item: InboxItem, q: QuickReply): Promise<void> {
    if (q.shareCoin) {
      void this.dismiss(item.id)
      return this.share(q.shareCoin)
    }
    return this.sendReply(this.replyTarget(item), q.text ?? q.label)
  }

  /** Draws the position card on the phone and posts it to the linked chat. */
  async share(coin: string | undefined): Promise<void> {
    this.spokenAt = undefined
    if (!coin) return this.showResult(false, 'Which market? Say "share ETH"')
    if (!this.telegram?.linked) {
      // The chat may have been linked since the last status check.
      this.telegram = await this.d.api.telegram().catch(() => this.telegram)
      this.telegramAt = this.d.now()
    }
    if (!this.telegram?.linked) return this.showResult(false, 'Link Telegram first (menu)')
    if (!this.d.shareCard) return this.showResult(false, 'Sharing needs the phone app')
    this.go({ name: 'thinking', note: `Drawing your ${coin} card` })
    try {
      const { closes } = await this.d.api.candles(coin).catch(() => ({ closes: [] as number[] }))
      const card = this.d.shareCard({
        coin,
        network: this.state?.network ?? 'mock',
        position: this.state?.positions.find(p => p.coin === coin),
        quote: this.state?.market.find(m => m.coin === coin),
        closes,
        now: this.d.now(),
      })
      const res = await this.d.api.share(coin, card.base64, card.caption)
      this.showResult(res.ok, res.message, res.postedTo)
    } catch (err) {
      this.showResult(false, `Not shared: ${(err as Error).message}`)
    }
  }

  private replyTarget(item: InboxItem): ReplyTarget {
    return {
      itemId: item.id,
      to: item.kind === 'alert' ? 'chat' : item.from,
      chat: item.kind === 'message' ? item.chat : this.telegram?.chatTitle,
      quote: item.kind === 'message' || item.kind === 'note' ? item.text : undefined,
    }
  }

  private confirmReply(target: ReplyTarget, text: string, heard = true): void {
    this.d.log(heard ? 'heard' : 'info', heard ? text : `Draft: ${text}`)
    this.go({ name: 'reply', target, text, yes: true, expiresAt: this.d.now() + CONFIRM_TIMEOUT_MS })
  }

  private async sendReply(target: ReplyTarget, text: string): Promise<void> {
    this.go({ name: 'thinking', note: 'Sending reply' })
    if (target.itemId) this.inbox = this.inbox.filter(i => i.id !== target.itemId)
    try {
      const res = await this.d.api.reply(text, target.itemId)
      this.showResult(res.ok, res.message, res.postedTo)
    } catch (err) {
      this.showResult(false, `Reply not sent: ${(err as Error).message}`)
    }
  }

  /** The digest, or "news ETH": only posts naming that coin, after reading the channels now. */
  private async openDigest(coin?: string, refresh = false): Promise<void> {
    this.spokenAt = undefined
    if (this.screen.name !== 'digest') this.go({ name: 'digest', selected: 0 })
    try {
      const digest = await this.d.api.digest(coin, refresh)
      if (this.screen.name !== 'digest') return
      if (digest.latest[0]) this.markRead(digestKey(digest.latest[0]))
      this.go({ name: 'digest', digest, selected: 0 })
    } catch (err) {
      this.showResult(false, `Digest: ${(err as Error).message}`)
    }
  }

  /** Types the answer out like a terminal: text-only updates, so the page is not rebuilt. */
  private answer(heard: string, reply: string, coin?: string): void {
    this.spokenAt = undefined
    // One sentence per line reads better at a glance.
    const text = reply.replace(/\. (?=[A-Z])/g, '.\n')
    this.d.log('info', text)
    const ticket = ++this.typing
    if (this.d.typeMs <= 0) return this.go({ name: 'answer', heard, text, shown: text.length, coin })
    this.go({ name: 'answer', heard, text, shown: 0, coin })
    const step = () => {
      const s = this.screen
      if (ticket !== this.typing || s.name !== 'answer' || s.shown >= s.text.length) return
      // Reveal up to the end of the next word so words never appear half-typed for long.
      let next = Math.min(s.text.length, s.shown + TYPE_CHARS)
      const space = s.text.indexOf(' ', next)
      if (space > 0 && space - next <= 3) next = space
      this.go({ ...s, shown: next })
      if (next < s.text.length) this.d.schedule(step, this.d.typeMs)
    }
    this.d.schedule(step, this.d.typeMs)
  }

  private async reject(p: Proposal): Promise<void> {
    await this.dismiss(p.id, 'reject')
    this.showResult(false, `Rejected. ${p.from} was told in Telegram.`, this.telegram?.chatTitle)
  }

  /** Selects a market (companion page, or an alert for that coin). */
  select(coin: string): void {
    if (!this.state) return
    const i = itemsOf(this.state).findIndex(it => it.coin === coin)
    if (i < 0) return
    this.selected = i
    this.rememberMarket()
    if (this.screen.name === 'home') this.draw()
    void this.loadCandles()
  }
}

/** "2 paper bets: $20 staked, now $23.10 (+$3.10)." from the bets on the Odds view. */
export function betsSummary(bets: Bet[]): string {
  if (!bets.length) return 'No bets yet. Swipe to a market and say "bet 10 dollars on yes".'
  const staked = bets.reduce((sum, b) => sum + b.usd, 0)
  const value = bets.reduce((sum, b) => sum + (b.value ?? b.usd), 0)
  const diff = value - staked
  const usd = (n: number) => `$${Math.abs(n).toFixed(2)}`
  return [
    `${bets.length} paper bet${bets.length > 1 ? 's' : ''}: ${usd(staked)} staked, now ${usd(value)} (${diff >= 0 ? '+' : '-'}${usd(diff)}).`,
    ...bets.slice(0, 2).map(b => `${b.side.toUpperCase()} ${usd(b.usd)} · ${b.question.slice(0, 34)}`),
  ].join('\n')
}
