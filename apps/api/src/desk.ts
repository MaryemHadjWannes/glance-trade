// The Telegram side of the app ("the desk"): pairing, the glasses inbox,
// trade proposals, price alerts and fill notifications.
//
//   Telegram chat ──/propose, /alert, forwards──▶ Worker ──inbox──▶ glasses
//   chat messages, watched channel posts ──▶ feed ──▶ glasses + /digest
//   glasses ──YES tap──▶ Worker ──order──▶ Hyperliquid ──fill──▶ Telegram chat
//   glasses ──voice reply──▶ Worker ──▶ Telegram chat
//
// One deployment serves one trader and one linked chat.
import type {
  ChatFilter,
  DigestResponse,
  InboxAction,
  InboxItem,
  OrderPlan,
  OrderResult,
  PairResponse,
  PriceAlert,
  TelegramStatus,
} from '@hl-glance/shared'
import { draftReply, type LlmConfig } from './ai/drafts'
import { parseIntent } from './domain/intent'
import { fmtSigned, fmtUsd, planOrder } from './domain/plan'
import { executeOrder, newCloid, OrderError } from './orders'
import type { Provider } from './providers/provider'
import type { Store } from './store'
import type { TelegramApi } from './telegram/api'
import { coinsIn, HELP, MAJORS, parseCommand, type Command } from './telegram/commands'
import { toEnglish } from './domain/i18n'
import { DEFAULT_CHANNELS, readChannel, SUGGESTED_CHANNELS, type ChannelPreview } from './telegram/news'

export const PAIR_TTL_S = 600
const INBOX_MAX = 20
const TTL_MS = { alert: 3_600_000, note: 3_600_000, message: 3_600_000, proposal: 900_000 } as const
const ALERTS_MAX = 20
const FEED_MAX = 100
export const DIGEST_HOURS = 6
const CHANNELS_MAX = 10
const TEXT_MAX = 140
const ALERT_CHECK_MS = 15_000
/** Public channel pages are read at most this often, per channel. */
export const NEWS_CHECK_MS = 5 * 60_000
const NEWS_PER_CHECK = 5
/** A shared picture is at most this big (PNG bytes). */
const SHARE_MAX_BYTES = 1_500_000
/** A shared card can be forwarded to other chats for a week. */
const CARD_TTL_S = 7 * 86_400

const K = {
  link: 'tg:link',
  username: 'tg:username',
  pair: (code: string) => `tg:pair:${code}`,
  /** The code being shown, so the glasses and the phone page show the same one. */
  pairCurrent: 'tg:pair:current',
  inbox: 'inbox',
  alerts: 'alerts',
  feed: 'feed',
  channels: 'tg:channels',
  filter: 'tg:filter',
  ai: 'tg:ai',
}

/** One message kept for the digest (linked chat or a watched channel). */
type FeedEntry = { at: number; from: string; chat: string; text: string; coins: string[] }

type Link = { chatId: number; title: string }
/** Server copy of an inbox item: adds where its Telegram message is, for later edits. */
type StoredItem = InboxItem & { tgMessageId?: number }

/** The parts of a Telegram Message this app reads. */
type TgMessage = {
  message_id: number
  chat: { id: number; type: string; title?: string; first_name?: string; username?: string }
  from?: { first_name?: string; username?: string; is_bot?: boolean }
  text?: string
  caption?: string
  forward_origin?: unknown
  forward_from?: { first_name?: string }
  forward_from_chat?: { title?: string }
}

/** The parts of a Telegram Update this app reads. */
export type TgUpdate = {
  update_id?: number
  message?: TgMessage
  /** Posts in channels where the bot is an admin. */
  channel_post?: TgMessage
  /** "@bot card <id>" typed by Telegram after the user taps "Share with a contact" (inline mode). */
  inline_query?: { id: string; query: string; from?: { id: number } }
  callback_query?: {
    id: string
    data?: string
    from?: { first_name?: string; username?: string }
    message?: { message_id: number; chat: { id: number } }
  }
}

type Deps = {
  store: Store
  telegram: TelegramApi
  provider: Provider
  maxOrderUsd: number
  /** False when no bot token is set (the simulator is used instead). */
  enabled: boolean
  now?: () => number
  /** Reads public channel pages and calls the LLM (tests inject a fake). */
  fetch?: typeof fetch
  /** Model for reply drafts; used only in a chat that sent /ai on. */
  llm?: LlmConfig
}

// Per-isolate throttles for checks triggered by inbox polling (the cron covers deployments).
let lastAlertCheck = 0
const lastNewsCheck = new Map<string, number>()

const nameOf = (u?: { first_name?: string; username?: string }) =>
  u?.first_name ?? (u?.username ? `@${u.username}` : 'Someone')
const fmtPx = (n: number) =>
  n >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 1 }) : String(+n.toPrecision(5))

export class Desk {
  private readonly now: () => number

  constructor(private readonly d: Deps) {
    this.now = d.now ?? Date.now
  }

  // ---------- status and pairing ----------

  async status(): Promise<TelegramStatus> {
    const link = await this.d.store.get<Link>(K.link)
    return {
      enabled: this.d.enabled,
      linked: !!link,
      chatTitle: link?.title,
      botUsername: await this.username(),
      alerts: await this.alerts(),
      channels: await this.channels(),
      filter: await this.filter(),
      suggested: await this.suggestions(),
      ai: { available: !!this.d.llm, on: !!this.d.llm && (await this.aiOn()) },
    }
  }

  private async aiOn(): Promise<boolean> {
    return (await this.d.store.get<boolean>(K.ai)) === true
  }

  private async suggestions(): Promise<string[]> {
    const watched = await this.channels()
    return SUGGESTED_CHANNELS.filter(c => !watched.includes(c.toLowerCase()))
  }

  private async channels(): Promise<string[]> {
    return (await this.d.store.get<string[]>(K.channels)) ?? []
  }

  private async filter(): Promise<ChatFilter> {
    return (await this.d.store.get<ChatFilter>(K.filter)) ?? 'all'
  }

  /** Adds a channel to the digest without a chat message (used by the offline simulator). */
  async watch(channel: string): Promise<boolean> {
    const list = await this.channels()
    if (list.includes(channel)) return true
    if (list.length >= CHANNELS_MAX) return false
    await this.d.store.put(K.channels, [...list, channel])
    return true
  }

  /** A 6-digit code for /start. An unused code with over a minute left is shown again. */
  async pair(): Promise<PairResponse> {
    const botUsername = await this.username()
    const demo = !this.d.enabled
    const current = await this.d.store.get<{ code: string; expiresAt: number }>(K.pairCurrent)
    if (
      current &&
      current.expiresAt - this.now() > 60_000 &&
      (await this.d.store.get(K.pair(current.code)))
    ) {
      return { ...current, botUsername, demo }
    }
    const code = String((crypto.getRandomValues(new Uint32Array(1))[0] % 900_000) + 100_000)
    const expiresAt = this.now() + PAIR_TTL_S * 1000
    await this.d.store.put(K.pair(code), { expiresAt }, PAIR_TTL_S)
    await this.d.store.put(K.pairCurrent, { code, expiresAt }, PAIR_TTL_S)
    return { code, expiresAt, botUsername, demo }
  }

  async unlink(): Promise<void> {
    await this.d.store.delete(K.link)
  }

  private async username(): Promise<string | undefined> {
    const cached = await this.d.store.get<string>(K.username)
    if (cached) return cached
    const name = await this.d.telegram.username()
    if (name) await this.d.store.put(K.username, name, 86_400)
    return name
  }

  private link(): Promise<Link | undefined> {
    return this.d.store.get<Link>(K.link)
  }

  // ---------- inbox ----------

  private async items(): Promise<StoredItem[]> {
    const all = (await this.d.store.get<StoredItem[]>(K.inbox)) ?? []
    const now = this.now()
    return all.filter(i => now - i.at < TTL_MS[i.kind])
  }

  private async saveItems(items: StoredItem[]): Promise<void> {
    await this.d.store.put(K.inbox, items.slice(-INBOX_MAX))
  }

  private async addItem(item: StoredItem): Promise<void> {
    await this.saveItems([...(await this.items()), item])
  }

  private async takeItem(id: string): Promise<StoredItem | undefined> {
    const items = await this.items()
    const item = items.find(i => i.id === id)
    if (item) await this.saveItems(items.filter(i => i.id !== id))
    return item
  }

  /** Newest first, without server-only fields. Also runs a throttled alert check. */
  async inbox(): Promise<InboxItem[]> {
    if (this.now() - lastAlertCheck > ALERT_CHECK_MS) {
      lastAlertCheck = this.now()
      await this.tick()
    }
    return (await this.items())
      .map(({ tgMessageId: _drop, ...item }) => item as InboxItem)
      .sort((a, b) => b.at - a.at)
  }

  // ---------- feed, digest and replies ----------

  /** Coins worth flagging in a message: open positions, alert coins and the majors. */
  private async watchedCoins(): Promise<string[]> {
    const [state, alerts] = await Promise.all([
      this.d.provider.getState().catch(() => undefined),
      this.alerts(),
    ])
    return [...(state?.positions.map(p => p.coin) ?? []), ...alerts.map(a => a.coin), ...MAJORS]
  }

  private async feed(): Promise<FeedEntry[]> {
    const all = (await this.d.store.get<FeedEntry[]>(K.feed)) ?? []
    const since = this.now() - DIGEST_HOURS * 3_600_000
    return all.filter(e => e.at >= since)
  }

  private async addFeed(entry: FeedEntry): Promise<void> {
    const feed = [...(await this.feed()), entry].slice(-FEED_MAX)
    await this.d.store.put(K.feed, feed, DIGEST_HOURS * 3600)
  }

  /** What the linked chat and the watched channels said over the last hours. Rule-based, no AI. */
  async digest(coin?: string): Promise<DigestResponse> {
    const feed = (await this.feed()).filter(e => !coin || e.coins.includes(coin))
    const count = (keys: string[]) => {
      const m = new Map<string, number>()
      for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1)
      return [...m].sort((a, b) => b[1] - a[1]).slice(0, 3)
    }
    return {
      ...(coin && { coin }),
      hours: DIGEST_HOURS,
      total: feed.length,
      chats: count(feed.map(e => e.chat)).map(([name, n]) => ({ name, count: n })),
      coins: count(feed.flatMap(e => e.coins)).map(([coin, n]) => ({ coin, count: n })),
      latest: feed
        .slice(-8)
        .reverse()
        .map(({ from, chat, text, at, coins }) => ({ from, chat, text, at, coins })),
    }
  }

  /** Sends a reply spoken on the glasses to the linked chat, quoting the message it answers. */
  async reply(text: string, itemId?: string): Promise<OrderResult> {
    const link = await this.link()
    if (!link) throw new OrderError(409, 'Telegram is not linked')
    const body = text.trim().slice(0, 300)
    if (!body) throw new OrderError(400, 'Empty reply')
    let replyTo: number | undefined
    let to = link.title
    if (itemId) {
      const item = await this.takeItem(itemId)
      if (item?.kind === 'message' && !item.replyable)
        throw new OrderError(400, 'Channel posts cannot be answered')
      if (item && (item.kind === 'message' || item.kind === 'note')) {
        replyTo = item.tgMessageId
        to = item.from
      }
    }
    const sent = await this.d.telegram.send(link.chatId, `🕶 ${body}`, undefined, replyTo)
    if (sent === undefined) return { ok: false, message: 'Telegram did not accept the reply' }
    return { ok: true, message: `Replied to ${to}: "${body.slice(0, 60)}"`, postedTo: link.title }
  }

  /** A plain message in the linked chat or a post in a watched channel. */
  private async onChatText(
    text: string,
    from: string,
    chat: string,
    opts: { tgMessageId?: number; channel: boolean },
  ) {
    const coins = coinsIn(text, await this.watchedCoins())
    await this.addFeed({ at: this.now(), from, chat, text: text.slice(0, TEXT_MAX), coins })
    // Channels are noisy: only posts naming your coins reach the glasses. The chat follows /filter.
    const show = coins.length > 0 || (!opts.channel && (await this.filter()) === 'all')
    if (!show) return
    const draft = opts.channel ? undefined : await this.draft(text, from, coins)
    await this.addItem({
      id: crypto.randomUUID(),
      kind: 'message',
      at: this.now(),
      from: from.slice(0, 40),
      chat: chat.slice(0, 40),
      text: text.slice(0, TEXT_MAX),
      coins,
      replyable: !opts.channel,
      ...(opts.channel && { quiet: true }),
      ...(draft && { draft }),
      tgMessageId: opts.tgMessageId,
    })
  }

  /** A reply to send with one tap: AI-written when this chat allows it, else from your positions. */
  private async draft(text: string, from: string, coins: string[]) {
    const positions = (await this.d.provider.getState().catch(() => undefined))?.positions ?? []
    const llm = this.d.llm && (await this.aiOn()) ? this.d.llm : undefined
    return draftReply({ text, from, coins, positions }, llm, this.d.fetch)
  }

  async ack(id: string, action: InboxAction): Promise<void> {
    const item = await this.takeItem(id)
    if (!item || item.kind !== 'proposal') return
    const verb = action === 'reject' ? 'Rejected' : 'Dismissed'
    await this.editProposal(item, `✖ ${verb} on the glasses: ${item.plan.label}`)
  }

  // ---------- orders ----------

  /** Executes a plan from the glasses; with a proposal id, the server's stored plan is used. */
  async order(plan: OrderPlan, proposalId?: string): Promise<OrderResult> {
    if (proposalId) {
      const item = await this.takeItem(proposalId)
      if (!item || item.kind !== 'proposal') throw new OrderError(409, 'Proposal already handled')
      return this.runProposal(item, 'on the glasses')
    }
    const result = await executeOrder(plan, this.d)
    return this.postFill(result, 'from the glasses')
  }

  private async runProposal(item: Extract<StoredItem, { kind: 'proposal' }>, where: string) {
    let result: OrderResult
    try {
      result = await executeOrder(item.plan, this.d)
    } catch (err) {
      result = { ok: false, message: (err as Error).message }
    }
    const link = await this.link()
    await this.editProposal(
      item,
      result.ok
        ? `✅ Approved ${where}: ${result.message}`
        : `⚠️ Approved ${where}, not filled: ${result.message}`,
    )
    return { ...result, postedTo: link?.title }
  }

  private async editProposal(item: StoredItem, text: string): Promise<void> {
    const link = await this.link()
    if (!link) return
    if (item.tgMessageId) await this.d.telegram.edit(link.chatId, item.tgMessageId, text)
    else await this.d.telegram.send(link.chatId, text)
  }

  private async postFill(result: OrderResult, where: string): Promise<OrderResult> {
    const link = await this.link()
    if (!link || !result.ok) return result
    await this.d.telegram.send(link.chatId, `✅ ${result.message} (${where})`)
    return { ...result, postedTo: link.title }
  }

  // ---------- alerts ----------

  private async alerts(): Promise<PriceAlert[]> {
    return (await this.d.store.get<PriceAlert[]>(K.alerts)) ?? []
  }

  /** Fires alerts whose price was crossed: one Telegram message + one glasses card each. */
  /** Everything that runs on a timer: price alerts, stop/target fills, news channels. */
  async tick(): Promise<void> {
    const run = (name: string, job: () => Promise<unknown>) =>
      job().catch(err => console.warn(`${name}: ${(err as Error).message}`))
    await run('alerts', () => this.checkAlerts())
    await run('triggers', () => this.checkTriggers())
    await run('news', () => this.checkNews())
  }

  /** Simulated accounts: closes positions whose stop or target was crossed, and says so. */
  async checkTriggers(): Promise<number> {
    const fired = (await this.d.provider.checkTriggers?.()) ?? []
    const link = await this.link()
    for (const f of fired) {
      const title = `${f.kind === 'sl' ? 'STOP HIT' : 'TARGET HIT'} · ${f.coin} @ ${fmtPx(f.price)}`
      await this.addItem({
        id: crypto.randomUUID(),
        kind: 'alert',
        at: this.now(),
        coin: f.coin,
        title,
        body: f.message,
      })
      if (link)
        await this.d.telegram.send(link.chatId, `${f.kind === 'sl' ? '🛑' : '🎯'} ${title}\n${f.message}`)
    }
    return fired.length
  }

  /** "news" on the glasses: read the channels now, at most once a minute each. */
  async refreshNews(): Promise<void> {
    for (const ch of await this.channels()) {
      if (this.now() - (lastNewsCheck.get(ch) ?? 0) > 60_000) lastNewsCheck.delete(ch)
    }
    await this.checkNews().catch(err => console.warn(`news: ${(err as Error).message}`))
  }

  /** Public news channels: new posts go to the digest; those naming your coins reach the glasses. */
  async checkNews(force = false): Promise<number> {
    let added = 0
    for (const ch of await this.channels()) {
      if (/^-?\d+$/.test(ch)) continue // private channel: only bot-admin posts
      if (!force && this.now() - (lastNewsCheck.get(ch) ?? 0) < NEWS_CHECK_MS) continue
      lastNewsCheck.set(ch, this.now())
      const preview = await readChannel(ch, this.d.fetch)
      if (preview) added += await this.ingest(ch, preview)
    }
    return added
  }

  /** First read: the latest 3 posts seed the digest. Later reads: only posts newer than the last seen. */
  private async ingest(ch: string, preview: ChannelPreview): Promise<number> {
    const key = `news:${ch}`
    const seen = await this.d.store.get<number>(key)
    const name = preview.title || `@${ch}`
    const fresh = preview.posts
      .filter(p => seen === undefined || p.id > seen)
      .slice(-(seen === undefined ? 3 : NEWS_PER_CHECK))
    for (const post of fresh) {
      if (seen === undefined) {
        const coins = coinsIn(post.text, await this.watchedCoins())
        await this.addFeed({
          at: post.at || this.now(),
          from: name,
          chat: name,
          text: post.text.slice(0, TEXT_MAX),
          coins,
        })
      } else {
        await this.onChatText(post.text, name, name, { channel: true })
      }
    }
    const last = preview.posts.at(-1)?.id
    if (last !== undefined) await this.d.store.put(key, Math.max(last, seen ?? 0), 7 * 86_400)
    return fresh.length
  }

  /** Adds a channel and checks its public page right away. */
  private async watchAndCheck(chatId: number, channel: string): Promise<void> {
    if (!(await this.watch(channel))) {
      await this.d.telegram.send(chatId, `Max ${CHANNELS_MAX} channels. Remove one with /unwatch first.`)
      return
    }
    const preview = /^-?\d+$/.test(channel) ? undefined : await readChannel(channel, this.d.fetch)
    if (preview) {
      lastNewsCheck.set(channel, this.now())
      await this.ingest(channel, preview)
      const latest = preview.posts.at(-1)?.text.slice(0, 120) ?? ''
      await this.d.telegram.send(
        chatId,
        `Watching ${preview.title || channel} (@${channel}). Its public posts are read every ${NEWS_CHECK_MS / 60_000} min and wait in the digest on the glasses; those naming your coins are flagged there, without popping up.\nLatest: ${latest}`,
      )
    } else {
      await this.d.telegram.send(
        chatId,
        `Watching ${channel}. I couldn't open its public page, so add this bot as an admin of the channel to receive its posts.`,
      )
    }
  }

  // ---------- share a position picture ----------

  async share(coin: string, imageBase64: string, caption: string): Promise<OrderResult> {
    const link = await this.link()
    if (!link) throw new OrderError(409, 'Telegram is not linked')
    let png: Uint8Array
    try {
      png = Uint8Array.from(atob(imageBase64), c => c.charCodeAt(0))
    } catch {
      throw new OrderError(400, 'Invalid image')
    }
    const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47]
    if (png.length > SHARE_MAX_BYTES || !PNG_MAGIC.every((b, i) => png[i] === b)) {
      throw new OrderError(400, 'Invalid image')
    }
    const text = `🕶 ${caption.slice(0, 200)}`
    // A short id lets "Share with a contact" re-send this exact picture from Telegram's cache.
    const cardId = crypto.randomUUID().replace(/-/g, '').slice(0, 10)
    const sent = await this.d.telegram.sendPhoto(link.chatId, png, text, [
      { text: '📤 Share with a contact', data: '', switchInline: `card ${cardId}` },
    ])
    if (sent === undefined) return { ok: false, message: 'Telegram did not accept the picture' }
    if (sent.fileId)
      await this.d.store.put(`card:${cardId}`, { fileId: sent.fileId, caption: text }, CARD_TTL_S)
    return { ok: true, message: `Shared ${coin} to ${link.title}`, postedTo: link.title }
  }

  async checkAlerts(): Promise<number> {
    const alerts = await this.alerts()
    if (!alerts.length) return 0
    const market = await this.d.provider.getMarketInfo()
    const fired = alerts.filter(a => {
      const px = market[a.coin]?.price
      return px !== undefined && (a.above ? px >= a.price : px <= a.price)
    })
    if (!fired.length) return 0
    await this.d.store.put(
      K.alerts,
      alerts.filter(a => !fired.includes(a)),
    )

    const link = await this.link()
    const positions = (await this.d.provider.getState()).positions
    for (const a of fired) {
      const px = market[a.coin].price
      const pos = positions.find(p => p.coin === a.coin)
      const title = `${a.coin} ${a.above ? 'above' : 'below'} ${fmtPx(a.price)} ${a.above ? '▲' : '▼'}`
      const body = pos
        ? `${pos.size > 0 ? 'LONG' : 'SHORT'} ${Math.abs(pos.size)} · ${fmtSigned(pos.pnl)} · now ${fmtPx(px)}`
        : `No position · now ${fmtPx(px)}`
      await this.addItem({
        id: crypto.randomUUID(),
        kind: 'alert',
        at: this.now(),
        coin: a.coin,
        title,
        body,
      })
      if (link) await this.d.telegram.send(link.chatId, `🔔 ${title}\n${body}\nShown on the glasses.`)
    }
    return fired.length
  }

  // ---------- Telegram updates ----------

  async onUpdate(update: TgUpdate): Promise<void> {
    if (update.callback_query) return this.onCallback(update.callback_query)
    if (update.channel_post) return this.onChannelPost(update.channel_post)
    if (update.inline_query) return this.onInlineQuery(update.inline_query)
    const msg = update.message
    if (!msg || msg.from?.is_bot) return

    const chatId = msg.chat.id
    const forwarded = !!(msg.forward_origin || msg.forward_from || msg.forward_from_chat)
    const cmd = parseCommand(msg.text ?? msg.caption, forwarded)
    const link = await this.link()

    if (cmd.type === 'start') return this.onStart(cmd.code, msg.chat)
    if (!link || link.chatId !== chatId) {
      if (cmd.type !== 'ignore' && msg.chat.type === 'private') {
        await this.d.telegram.send(
          chatId,
          'This bot is private. Open Glance Trade, choose "Link Telegram" and send the code shown: /start 123456',
        )
      }
      return
    }
    await this.onCommand(cmd, chatId, nameOf(msg.from), msg)
  }

  /** Answers "@bot card <id>" with the shared picture, so the user can send it to any chat. */
  private async onInlineQuery(q: NonNullable<TgUpdate['inline_query']>): Promise<void> {
    const id = /^card ([a-f0-9]{10})$/.exec(q.query.trim())?.[1]
    if (!id) return
    const card = await this.d.store.get<{ fileId: string; caption: string }>(`card:${id}`)
    if (card) await this.d.telegram.answerInlinePhoto(q.id, id, card.fileId, card.caption)
  }

  /** Posts reach the bot only in channels where it is an admin; only watched ones are kept. */
  private async onChannelPost(post: TgMessage): Promise<void> {
    const text = post.text ?? post.caption
    if (!text) return
    const watched = await this.channels()
    const keys = [String(post.chat.id), post.chat.username?.toLowerCase()].filter(Boolean)
    if (!keys.some(k => watched.includes(k!))) return
    const name = post.chat.title ?? `@${post.chat.username ?? 'channel'}`
    await this.onChatText(text, name, name, { channel: true })
  }

  private async onStart(code: string | undefined, chat: NonNullable<TgUpdate['message']>['chat']) {
    const valid = code && (await this.d.store.get(K.pair(code)))
    if (!valid) {
      await this.d.telegram.send(chat.id, 'Code missing or expired. Get a new one in the glasses app.')
      return
    }
    await this.d.store.delete(K.pair(code))
    await this.d.store.delete(K.pairCurrent)
    const title = chat.title ?? (chat.first_name ? `${chat.first_name} (private)` : 'Telegram chat')
    await this.d.store.put(K.link, { chatId: chat.id, title } satisfies Link)
    const ai = this.d.llm ? '\n\nWant AI to draft your replies? Send /ai on.' : ''
    await this.d.telegram.send(chat.id, `Linked ✓ This chat now gets fills and alerts.\n\n${HELP}${ai}`)
    // News from the start: follow the default channels unless the user already chose some.
    if (!(await this.channels()).length) {
      for (const ch of DEFAULT_CHANNELS) await this.watch(ch.toLowerCase())
      await this.d.telegram.send(
        chat.id,
        `News is on: following ${DEFAULT_CHANNELS.map(c => '@' + c).join(' and ')}. Say "news" or "news ETH" on the glasses. /news for more channels, /unwatch to stop.`,
      )
    }
  }

  private async onCommand(cmd: Command, chatId: number, from: string, msg: TgMessage) {
    const tg = this.d.telegram
    switch (cmd.type) {
      case 'chat': {
        const link = await this.link()
        await this.onChatText(cmd.text, from, link?.title ?? 'Telegram', {
          tgMessageId: msg.message_id,
          channel: false,
        })
        return
      }
      case 'digest': {
        const d = await this.digest()
        const lines = d.total
          ? [
              `Last ${d.hours} h: ${d.total} message${d.total > 1 ? 's' : ''}`,
              d.chats.map(c => `${c.name} ${c.count}`).join(' · '),
              ...(d.coins.length ? [d.coins.map(c => `${c.coin} ${c.count}`).join(' · ')] : []),
              ...d.latest.slice(0, 3).map(l => `• ${l.from}: ${l.text}`),
            ]
          : [`Nothing in the last ${d.hours} h.`]
        await tg.send(chatId, lines.join('\n'))
        return
      }
      case 'watch':
        return this.watchAndCheck(chatId, cmd.channel)
      case 'news': {
        const list = await this.suggestions()
        if (!list.length) {
          await tg.send(
            chatId,
            'You already watch every suggested channel. Add your own with /watch @channel.',
          )
          return
        }
        await tg.send(
          chatId,
          'Crypto news channels to watch (tap one). Posts wait quietly in the digest on the glasses; those naming your coins are flagged. Any public channel works: /watch @name',
          list.map(c => ({ text: `➕ @${c}`, data: `w:${c}` })),
        )
        return
      }
      case 'unwatch':
        await this.d.store.put(
          K.channels,
          (await this.channels()).filter(c => c !== cmd.channel),
        )
        await tg.send(chatId, `Stopped watching ${cmd.channel}.`)
        return
      case 'channels': {
        const list = await this.channels()
        await tg.send(
          chatId,
          list.length ? `Watching: ${list.join(', ')}` : 'No channels. Example: /watch @channel',
        )
        return
      }
      case 'filter':
        await this.d.store.put(K.filter, cmd.mode)
        await tg.send(
          chatId,
          cmd.mode === 'all'
            ? 'Every message of this chat now shows on the glasses.'
            : `Only messages naming your coins (positions, alerts, ${MAJORS.join('/')}) show on the glasses.`,
        )
        return
      case 'ai':
        if (!this.d.llm) {
          await tg.send(chatId, 'AI drafts are not set up on this server. Replies use your positions only.')
          return
        }
        await this.d.store.put(K.ai, cmd.on)
        await tg.send(
          chatId,
          cmd.on
            ? 'AI drafts on ✓ Each message here gets a reply drafted by AI, from your positions only. One tap on the glasses sends it. Messages from this chat now go to the model. /ai off to stop.'
            : 'AI drafts off. Messages stay out of any model; drafts come from your positions only.',
        )
        return
      case 'help':
        await tg.send(chatId, HELP)
        return
      case 'status': {
        const s = await this.d.provider.getState()
        const lines = s.positions.map(
          p => `${p.coin} ${p.size > 0 ? 'LONG' : 'SHORT'} ${Math.abs(p.size)} · ${fmtSigned(p.pnl)}`,
        )
        await tg.send(
          chatId,
          [
            `Account ${fmtUsd(s.accountValue)} (${s.network})`,
            ...(lines.length ? lines : ['No open position']),
          ].join('\n'),
        )
        return
      }
      case 'alert': {
        const alerts = await this.alerts()
        if (alerts.length >= ALERTS_MAX) {
          await tg.send(chatId, `Max ${ALERTS_MAX} alerts. Send /clear first.`)
          return
        }
        const market = await this.d.provider.getMarketInfo()
        if (!market[cmd.coin]) {
          await tg.send(chatId, `${cmd.coin} is not a Hyperliquid perp.`)
          return
        }
        const alert: PriceAlert = {
          id: crypto.randomUUID(),
          coin: cmd.coin,
          above: cmd.above,
          price: cmd.price,
        }
        await this.d.store.put(K.alerts, [...alerts, alert])
        await tg.send(
          chatId,
          `🔔 Alert set: ${cmd.coin} ${cmd.above ? 'above' : 'below'} ${fmtPx(cmd.price)} (now ${fmtPx(market[cmd.coin].price)})`,
        )
        return
      }
      case 'alerts': {
        const alerts = await this.alerts()
        await tg.send(
          chatId,
          alerts.length
            ? alerts.map(a => `${a.coin} ${a.above ? 'above' : 'below'} ${fmtPx(a.price)}`).join('\n')
            : 'No alerts. Example: /alert ETH > 3400',
        )
        return
      }
      case 'clear':
        await this.d.store.put(K.alerts, [])
        await tg.send(chatId, 'All alerts removed.')
        return
      case 'forward': {
        const origin =
          (msg.forward_from_chat?.title ?? msg.forward_from?.first_name ?? from).slice(0, 40) || 'Forwarded'
        await this.addItem({
          id: crypto.randomUUID(),
          kind: 'note',
          at: this.now(),
          from: origin,
          text: cmd.text.slice(0, TEXT_MAX),
          tgMessageId: msg.message_id,
        })
        await this.addFeed({
          at: this.now(),
          from: origin,
          chat: origin,
          text: cmd.text.slice(0, TEXT_MAX),
          coins: coinsIn(cmd.text, await this.watchedCoins()),
        })
        await tg.send(chatId, 'Shown on the glasses (kept 1 hour).')
        return
      }
      case 'propose':
        return this.onPropose(cmd.text, chatId, from)
      case 'start':
      case 'ignore':
        return
    }
  }

  private async onPropose(text: string, chatId: number, from: string): Promise<void> {
    const [state, market] = await Promise.all([this.d.provider.getState(), this.d.provider.getMarketInfo()])
    const intent = parseIntent(toEnglish(text))
    const res = planOrder(intent, { positions: state.positions, market })
    if (!res.plan) {
      await this.d.telegram.send(chatId, `Can't propose that: ${res.error}`)
      return
    }
    const plan = { ...res.plan, cloid: newCloid() }
    const id = crypto.randomUUID()
    const tgMessageId = await this.d.telegram.send(
      chatId,
      `🕶 ${from} proposes: ${plan.label}\n${plan.detail}\nWaiting for approval on the glasses (15 min).`,
      [
        { text: 'Confirm', data: `p:${id}:y` },
        { text: 'Cancel', data: `p:${id}:n` },
      ],
    )
    await this.addItem({ id, kind: 'proposal', at: this.now(), from, text, plan, tgMessageId })
  }

  private async onCallback(cb: NonNullable<TgUpdate['callback_query']>): Promise<void> {
    const link = await this.link()
    const watch = /^w:([A-Za-z][A-Za-z0-9_]{3,31})$/.exec(cb.data ?? '')
    if (watch && link && cb.message?.chat.id === link.chatId) {
      await this.d.telegram.answerCallback(cb.id, `Watching @${watch[1]}`)
      await this.watchAndCheck(link.chatId, watch[1].toLowerCase())
      return
    }
    const m = /^p:([0-9a-f-]{36}):(y|n)$/.exec(cb.data ?? '')
    if (!link || cb.message?.chat.id !== link.chatId || !m) {
      await this.d.telegram.answerCallback(cb.id)
      return
    }
    const item = await this.takeItem(m[1])
    if (!item || item.kind !== 'proposal') {
      await this.d.telegram.answerCallback(cb.id, 'Already handled')
      return
    }
    const who = nameOf(cb.from)
    if (m[2] === 'n') {
      await this.editProposal(item, `✖ Cancelled by ${who}: ${item.plan.label}`)
      await this.d.telegram.answerCallback(cb.id, 'Cancelled')
      return
    }
    await this.d.telegram.answerCallback(cb.id, 'Sending order…')
    await this.runProposal(item, `in Telegram by ${who}`)
  }
}
