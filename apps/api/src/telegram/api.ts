// Minimal Telegram Bot API client: the few calls this app needs.
// Messages are plain text (no parse_mode) so user input never breaks formatting.

/**
 * An inline button: `data` is a callback for this bot. `switchInline` instead opens Telegram's
 * chat picker and types "@bot <switchInline>", which the bot answers with the shared item.
 */
export type Button = { text: string; data: string; switchInline?: string }

/** A photo the bot posted: its message id and Telegram's file id (to share it again without re-uploading). */
export type SentPhoto = { messageId: number; fileId: string }

export interface TelegramApi {
  /** Returns the new message id, or undefined if sending failed. `replyTo` quotes an earlier message. */
  send(chatId: number, text: string, buttons?: Button[], replyTo?: number): Promise<number | undefined>
  edit(chatId: number, messageId: number, text: string): Promise<void>
  answerCallback(callbackId: string, text?: string): Promise<void>
  /** Posts a PNG with a caption and optional buttons. */
  sendPhoto(
    chatId: number,
    png: Uint8Array,
    caption: string,
    buttons?: Button[],
  ): Promise<SentPhoto | undefined>
  /** Answers an inline query with one cached photo: how a card is shared with any chat. */
  answerInlinePhoto(queryId: string, resultId: string, fileId: string, caption: string): Promise<void>
  /** Bot username without the @, cached by the caller. */
  username(): Promise<string | undefined>
}

type Fetch = typeof fetch

const toButton = (b: Button) =>
  b.switchInline !== undefined
    ? { text: b.text, switch_inline_query: b.switchInline }
    : { text: b.text, callback_data: b.data }

/** Two buttons share a row (Confirm / Cancel); longer lists get one row each. */
const keyboard = (buttons: Button[]) => ({
  inline_keyboard: buttons.length > 2 ? buttons.map(b => [toButton(b)]) : [buttons.map(toButton)],
})

export function createTelegramApi(token: string, fetchImpl: Fetch = fetch): TelegramApi {
  const call = async <T>(method: string, body: Record<string, unknown>): Promise<T | undefined> => {
    try {
      const res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = (await res.json()) as { ok: boolean; result?: T; description?: string }
      if (!data.ok) console.warn(`telegram ${method}: ${data.description ?? res.status}`)
      return data.ok ? data.result : undefined
    } catch (err) {
      console.warn(`telegram ${method}: ${(err as Error).message}`)
      return undefined
    }
  }

  return {
    async send(chatId, text, buttons, replyTo) {
      const msg = await call<{ message_id: number }>('sendMessage', {
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
        ...(replyTo && { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } }),
        ...(buttons?.length && { reply_markup: keyboard(buttons) }),
      })
      return msg?.message_id
    },
    async edit(chatId, messageId, text) {
      await call('editMessageText', { chat_id: chatId, message_id: messageId, text })
    },
    async answerCallback(callbackId, text) {
      await call('answerCallbackQuery', { callback_query_id: callbackId, text })
    },
    async username() {
      return (await call<{ username?: string }>('getMe', {}))?.username
    },
    async answerInlinePhoto(queryId, resultId, fileId, caption) {
      await call('answerInlineQuery', {
        inline_query_id: queryId,
        results: [{ type: 'photo', id: resultId, photo_file_id: fileId, caption: caption.slice(0, 1024) }],
        cache_time: 0,
        is_personal: true,
      })
    },
    async sendPhoto(chatId, png, caption, buttons) {
      try {
        const form = new FormData()
        form.set('chat_id', String(chatId))
        form.set('caption', caption.slice(0, 1024))
        if (buttons?.length) form.set('reply_markup', JSON.stringify(keyboard(buttons)))
        form.set('photo', new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' }), 'position.png')
        const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendPhoto`, {
          method: 'POST',
          body: form,
        })
        const data = (await res.json()) as {
          ok: boolean
          result?: { message_id: number; photo?: { file_id: string }[] }
          description?: string
        }
        if (!data.ok || !data.result) {
          console.warn(`telegram sendPhoto: ${data.description ?? res.status}`)
          return undefined
        }
        // Telegram returns several sizes; the largest is last.
        return { messageId: data.result.message_id, fileId: data.result.photo?.at(-1)?.file_id ?? '' }
      } catch (err) {
        console.warn(`telegram sendPhoto: ${(err as Error).message}`)
        return undefined
      }
    },
  }
}

/** A sent or edited message, as recorded by the offline simulator. */
export type OutboxMessage = {
  id: number
  chatId: number
  text: string
  buttons?: Button[]
  replyTo?: number
  /** data: URL of a posted picture. */
  photo?: string
  at: number
}

export type InlineAnswer = { queryId: string; resultId: string; fileId: string; caption: string }

/**
 * Offline stand-in used when no bot token is configured: messages are kept in
 * memory so the companion page can show the "Telegram" side of the demo.
 */
export function createSimulatedTelegram(now: () => number = Date.now): TelegramApi & {
  outbox: OutboxMessage[]
  inlineAnswers: InlineAnswer[]
} {
  const outbox: OutboxMessage[] = []
  const inlineAnswers: InlineAnswer[] = []
  let nextId = 1
  return {
    outbox,
    inlineAnswers,
    async send(chatId, text, buttons, replyTo) {
      const id = nextId++
      outbox.push({ id, chatId, text, buttons, replyTo, at: now() })
      if (outbox.length > 50) outbox.shift()
      return id
    },
    async edit(chatId, messageId, text) {
      const msg = outbox.find(m => m.id === messageId && m.chatId === chatId)
      if (msg) Object.assign(msg, { text, buttons: undefined, at: now() })
    },
    async answerCallback() {},
    async username() {
      return 'GlanceTradeBot'
    },
    async answerInlinePhoto(queryId, resultId, fileId, caption) {
      inlineAnswers.push({ queryId, resultId, fileId, caption })
    },
    async sendPhoto(chatId, png, caption, buttons) {
      const id = nextId++
      // Only the latest picture is kept as a data URL, to bound memory.
      for (const m of outbox) delete m.photo
      outbox.push({
        id,
        chatId,
        text: caption,
        buttons,
        photo: `data:image/png;base64,${toBase64(png)}`,
        at: now(),
      })
      if (outbox.length > 50) outbox.shift()
      return { messageId: id, fileId: `sim-file-${id}` }
    },
  }
}

function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}
