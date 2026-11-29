// Offline Telegram simulator (mock mode / DEV_TOOLS=1): feeds fake updates to the desk.
import type { Desk } from './desk'
import { SIM_CHANNEL, SIM_CHAT_ID, simulated } from './services'

/** Feeds a fake Telegram update to the desk, linking the simulated chat on first use. */
export async function simulate(desk: Desk, body: Record<string, unknown>) {
  const chat = { id: SIM_CHAT_ID, type: 'group', title: 'Desk chat (simulated)' }
  const from = { first_name: typeof body.from === 'string' ? body.from.slice(0, 30) : 'Sam' }
  if (!(await desk.status()).linked) {
    const { code } = await desk.pair()
    await desk.onUpdate({ message: { message_id: 0, chat, from, text: `/start ${code}` } })
  }
  if (typeof body.channel === 'string') {
    // A post in a watched channel where the bot is an admin.
    await desk.watch(SIM_CHANNEL.username)
    await desk.onUpdate({
      channel_post: {
        message_id: Date.now() % 1e9,
        chat: SIM_CHANNEL,
        text: body.channel.slice(0, 300),
      },
    })
  } else if (typeof body.callback === 'string') {
    const msg = simulated.outbox.find(m => m.buttons?.some(b => b.data === body.callback))
    await desk.onUpdate({
      callback_query: {
        id: 'sim',
        data: body.callback,
        from,
        message: msg ? { message_id: msg.id, chat: { id: SIM_CHAT_ID } } : undefined,
      },
    })
  } else {
    const text = typeof body.text === 'string' ? body.text.slice(0, 300) : ''
    const forwarded = body.forwarded === true
    await desk.onUpdate({
      message: {
        message_id: Date.now() % 1e9,
        chat,
        from,
        text,
        ...(forwarded && { forward_from_chat: { title: 'Crypto news (simulated)' }, forward_origin: {} }),
      },
    })
  }
  return { ok: true, messages: simulated.outbox }
}
