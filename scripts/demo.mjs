#!/usr/bin/env node
// npm run demo: the whole app with no keys and no accounts.
// Demo data, a simulated Telegram chat, and voice turns that "say" the phrases below in order.
// Your own .dev.vars and .env.local are not changed.
//
// npm run demo:tg (--telegram): the same demo, linked to your real bot. It reads TG_BOT_TOKEN
// (and the Groq key, for AI reply drafts) from apps/api/.dev.vars and forwards Telegram to the demo.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const TOKEN = 'demo-token'
// One phrase per voice turn, in the order of the "Try it" steps in the README.
const PHRASES = [
  'close half',
  'stop at breakeven',
  "what's in my wallets?",
  'bet 10 dollars on yes',
  'Still long, my stop is at breakeven',
].join('|')

/**
 * Environment for the simulator. VS Code installed as a snap passes its own library paths to
 * every program it starts, and the simulator then loads the wrong system libraries and stops.
 */
function simulatorEnv() {
  const env = { ...process.env }
  if (process.platform !== 'linux') return env
  env.GDK_BACKEND = 'x11'
  for (const [key, value] of Object.entries(env)) {
    if (key === 'PATH' || typeof value !== 'string' || !value.includes('/snap/')) continue
    const kept = value.split(':').filter(part => part && !part.includes('/snap/'))
    if (kept.length && !key.startsWith('SNAP')) env[key] = kept.join(':')
    else delete env[key]
  }
  return env
}

/** The simulator from this repo's node_modules, else the one on PATH. */
function simulatorCommand() {
  const local = fileURLToPath(
    new URL('../node_modules/@evenrealities/evenhub-simulator/bin/index.js', import.meta.url),
  )
  return existsSync(local) ? [process.execPath, [local]] : ['evenhub-simulator', []]
}

const noSim = process.argv.includes('--no-sim')
const children = []

function run(name, cmd, args, env = {}, cwd = undefined, baseEnv = process.env) {
  const child = spawn(cmd, args, {
    cwd,
    env: { ...baseEnv, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
  })
  const prefix = `[${name}] `
  // Only errors reach the terminal: the banner below says where everything is.
  const out = data =>
    String(data)
      .split('\n')
      .filter(line => /error|✘|failed/i.test(line))
      .forEach(line => process.stdout.write(prefix + line + '\n'))
  child.stdout.on('data', out)
  child.stderr.on('data', out)
  child.on('exit', code => {
    if (code && !stopping) console.log(`${prefix}exited with code ${code}`)
  })
  children.push(child)
  return child
}

const portOpen = port =>
  new Promise(resolve => {
    const s = connect(port, '127.0.0.1')
    s.once('connect', () => (s.end(), resolve(true)))
    s.once('error', () => resolve(false))
  })

async function waitFor(port, seconds = 60) {
  for (let i = 0; i < seconds * 2; i++) {
    if (await portOpen(port)) return true
    await new Promise(r => setTimeout(r, 500))
  }
  return false
}

let stopping = false
function stop() {
  stopping = true
  for (const c of children) c.kill('SIGTERM')
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)

for (const port of [8787, 5173]) {
  if (await portOpen(port)) {
    console.error(`Port ${port} is already in use: stop "npm run dev" first.`)
    process.exit(1)
  }
}

/** Your real bot for --telegram: token, webhook secret and the Groq key, from apps/api/.dev.vars. */
function telegramVars() {
  const file = fileURLToPath(new URL('../apps/api/.dev.vars', import.meta.url))
  const vars = {}
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line)
      if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
  if (!vars.TG_BOT_TOKEN) {
    console.error('npm run demo:tg needs TG_BOT_TOKEN in apps/api/.dev.vars (see docs/SECRETS.md).')
    process.exit(1)
  }
  return {
    TG_BOT_TOKEN: vars.TG_BOT_TOKEN,
    // Only between the local poller and the local API: any value works.
    TG_WEBHOOK_SECRET: vars.TG_WEBHOOK_SECRET || randomBytes(24).toString('hex'),
    // AI reply drafts after /ai on. Voice stays scripted (the speech key is not passed).
    ...((vars.LLM_API_KEY || vars.STT_API_KEY) && { LLM_API_KEY: vars.LLM_API_KEY || vars.STT_API_KEY }),
    ...(vars.LLM_BASE_URL && { LLM_BASE_URL: vars.LLM_BASE_URL }),
    ...(vars.LLM_MODEL && { LLM_MODEL: vars.LLM_MODEL }),
  }
}
const withTelegram = process.argv.includes('--telegram')
const bot = withTelegram ? telegramVars() : {}

// Its own env file and its own local storage: your paper account and linked chat are not used.
const demoDir = mkdtempSync(join(tmpdir(), 'hl-glance-demo-'))
const envFile = join(demoDir, 'demo.env')
writeFileSync(
  envFile,
  [
    'MOCK=1',
    `APP_TOKEN=${TOKEN}`,
    `STT_FAKE_TEXT="${PHRASES}"`,
    'WALLET_DEMO=1',
    'ODDS_DEMO=1',
    // /ai on works offline: the stand-in model (apps/api/src/ai/demo-model.ts); demo:tg uses Groq.
    ...(bot.LLM_API_KEY ? [] : ['LLM_API_KEY=demo', 'LLM_MODEL=demo']),
    ...Object.entries(bot).map(([k, v]) => `${k}=${v}`),
  ].join('\n') + '\n',
)
run(
  'api',
  'npx',
  ['wrangler', 'dev', '--port', '8787', '--env-file', envFile, '--persist-to', join(demoDir, 'state')],
  {},
  fileURLToPath(new URL('../apps/api/', import.meta.url)),
)
run('app', 'npm', ['run', 'dev', '-w', '@hl-glance/glasses'], { VITE_APP_TOKEN: TOKEN, VITE_API_URL: '' })

if (!(await waitFor(8787)) || !(await waitFor(5173))) {
  console.error('The API or the app did not start. See the lines above.')
  stop()
}

if (withTelegram) {
  // Long-polls your bot and forwards each update to the demo API (no webhook needed).
  run('tg', 'node', ['scripts/telegram.mjs', 'poll'], bot, fileURLToPath(new URL('..', import.meta.url)))
}

console.log(`
  Glance Trade demo is running${withTelegram ? ', linked to your Telegram bot' : ''}.

  Phone page   http://localhost:5173   (mirror of the glasses, commands, simulated Telegram chat)
  Voice turns  ${PHRASES.split('|')
    .map((p, i) => `${i + 1}. "${p}"`)
    .join('  ')}

  ${
    withTelegram
      ? 'Telegram     On the glasses: Menu → Link Telegram, then send /start <code> to your bot.\n               /ai on in the chat turns on AI reply drafts.'
      : 'Telegram     Simulated chat on the phone page. Your real bot: npm run demo:tg'
  }

  Steps: README, section "Install and run". Ctrl+C stops everything.
`)

if (!noSim) {
  // --automation: lets scripts drive the simulator on port 9898 (screenshots, inputs).
  const automation = process.argv.includes('--automation') ? ['--automation-port', '9898'] : []
  const [sim, simArgs] = simulatorCommand()
  run('sim', sim, [...simArgs, 'http://localhost:5173', ...automation], {}, undefined, simulatorEnv())
}
