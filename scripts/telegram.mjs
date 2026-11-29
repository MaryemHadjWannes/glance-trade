#!/usr/bin/env node
// Telegram bot helper. Reads TG_BOT_TOKEN and TG_WEBHOOK_SECRET from the environment
// or from apps/api/.dev.vars. Never prints the token.
//
//   node scripts/telegram.mjs webhook https://hl-glance-api.<you>.workers.dev
//        → setWebhook (with the secret token) + setMyCommands
//   node scripts/telegram.mjs poll [http://localhost:8787]
//        → local dev: long-polls Telegram and forwards updates to the local Worker
//   node scripts/telegram.mjs info     → getMe + getWebhookInfo
//   node scripts/telegram.mjs delete   → deleteWebhook (needed before "poll")
import { existsSync, readFileSync } from 'node:fs'

function loadVars() {
  const vars = { ...process.env }
  const file = new URL('../apps/api/.dev.vars', import.meta.url)
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line)
      if (m && !(m[1] in process.env)) vars[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
  return vars
}

const vars = loadVars()
const token = vars.TG_BOT_TOKEN
const secret = vars.TG_WEBHOOK_SECRET
if (!token) {
  console.error(
    'TG_BOT_TOKEN is missing (set it in apps/api/.dev.vars or the environment). See docs/SECRETS.md.',
  )
  process.exit(1)
}

async function tg(method, body = {}) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json()
  if (!data.ok) throw new Error(`${method}: ${data.description}`)
  return data.result
}

const COMMANDS = [
  { command: 'propose', description: 'Ask the glasses wearer to approve a trade' },
  { command: 'alert', description: 'Price alert, e.g. /alert ETH > 3400' },
  { command: 'alerts', description: 'List price alerts' },
  { command: 'clear', description: 'Remove all alerts' },
  { command: 'status', description: 'Positions and account value' },
  { command: 'digest', description: 'Summary of the last 6 hours' },
  { command: 'news', description: 'Suggested crypto news channels' },
  { command: 'watch', description: 'Add a channel to the digest: /watch @channel' },
  { command: 'unwatch', description: 'Remove a channel from the digest' },
  { command: 'channels', description: 'List watched channels' },
  { command: 'filter', description: 'Glasses show: /filter all or /filter coins' },
  { command: 'ai', description: 'AI reply drafts: /ai on or /ai off' },
  { command: 'help', description: 'Everything this bot can do' },
]

const [cmd, arg] = process.argv.slice(2)

if (cmd === 'webhook') {
  if (!arg?.startsWith('https://')) throw new Error('Usage: webhook https://<your-worker>.workers.dev')
  if (!secret) throw new Error('TG_WEBHOOK_SECRET is missing')
  await tg('setWebhook', {
    url: `${arg.replace(/\/$/, '')}/tg/webhook`,
    secret_token: secret,
    allowed_updates: ['message', 'channel_post', 'callback_query', 'inline_query'],
    drop_pending_updates: true,
  })
  await tg('setMyCommands', { commands: COMMANDS })
  console.log('Webhook and commands set. Check with: node scripts/telegram.mjs info')
} else if (cmd === 'info') {
  const me = await tg('getMe')
  const hook = await tg('getWebhookInfo')
  console.log(`Bot: @${me.username}`)
  console.log(`Webhook: ${hook.url || '(none)'}  pending: ${hook.pending_update_count}`)
  if (hook.last_error_message) console.log(`Last error: ${hook.last_error_message}`)
} else if (cmd === 'delete') {
  await tg('deleteWebhook')
  console.log('Webhook removed.')
} else if (cmd === 'poll') {
  const target = `${(arg ?? 'http://localhost:8787').replace(/\/$/, '')}/tg/webhook`
  await tg('setMyCommands', { commands: COMMANDS })
  console.log(`Forwarding Telegram updates to ${target} (Ctrl+C to stop)`)
  let offset = 0
  let backoff = 1
  for (;;) {
    let updates = []
    try {
      updates = await tg('getUpdates', {
        offset,
        timeout: 25,
        allowed_updates: ['message', 'channel_post', 'callback_query', 'inline_query'],
      })
      backoff = 1
    } catch (err) {
      if (String(err.message).includes('webhook')) {
        console.error('A webhook is set: run "npm run tg -- delete" first.')
        process.exit(1)
      }
      // Network hiccup (Wi-Fi, sleep, Telegram timeout): wait and try again, never quit.
      const cause = err.cause?.code ?? err.cause?.message
      console.error(
        `Telegram unreachable (${err.message}${cause ? `: ${cause}` : ''}), retrying in ${backoff}s…`,
      )
      await new Promise(r => setTimeout(r, backoff * 1000))
      backoff = Math.min(backoff * 2, 30)
      continue
    }
    for (const u of updates) {
      offset = u.update_id + 1
      const res = await fetch(target, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret ?? '' },
        body: JSON.stringify(u),
      }).catch(err => ({ status: `API unreachable (${err.message}): is npm run dev running?` }))
      console.log(`update ${u.update_id} → ${res.status}`)
    }
  }
} else {
  console.log('Usage: node scripts/telegram.mjs <webhook URL | poll [URL] | info | delete>')
}
