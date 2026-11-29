#!/usr/bin/env node
// npm run screens: retakes the README screenshots (docs/screens) with your own setup:
// live Hyperliquid prices, live odds and your wallets, in paper mode.
//
// It starts its own API, app and simulator (stop "npm run dev" first), with its own local storage,
// so your paper account and linked chat are not touched. Voice turns are scripted (no microphone).
// The simulated Telegram chat is linked for the run; real chat screenshots stay in docs/telegram.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const OUT = join(root, 'docs/screens')
const SIM = 'http://127.0.0.1:9898'
const API = 'http://127.0.0.1:8787'
const TOKEN = 'screens-token'
const PHRASES = ['close half', 'stop at breakeven', "what's in my wallets?", 'bet 10 dollars on yes']

const devVars = join(root, 'apps/api/.dev.vars')
const vars = existsSync(devVars) ? readFileSync(devVars, 'utf8') : ''
if (!/^\s*(PAPER|MOCK)=1\s*$/m.test(vars)) {
  console.error('Set PAPER=1 in apps/api/.dev.vars first: screenshots use paper trading on live prices.')
  process.exit(1)
}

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

const children = []
const sleep = ms => new Promise(r => setTimeout(r, ms))
const portOpen = port =>
  new Promise(resolve => {
    const s = connect(port, '127.0.0.1')
    s.once('connect', () => (s.end(), resolve(true)))
    s.once('error', () => resolve(false))
  })
async function waitPort(port, seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    if (await portOpen(port)) return true
    await sleep(500)
  }
  return false
}
function start(cmd, args, opts = {}) {
  const child = spawn(cmd, args, { stdio: 'ignore', shell: process.platform === 'win32', ...opts })
  children.push(child)
}
function stop(code = 0) {
  for (const c of children) c.kill('SIGTERM')
  process.exit(code)
}
process.on('SIGINT', () => stop(1))

for (const port of [8787, 5173, 9898]) {
  if (await portOpen(port)) {
    console.error(`Port ${port} is in use: stop "npm run dev", "npm run demo" and the simulator first.`)
    process.exit(1)
  }
}

// Your .dev.vars, then these on top: scripted voice, no real speech-to-text or bot, a token for this run.
const dir = mkdtempSync(join(tmpdir(), 'hl-glance-screens-'))
const overlay = join(dir, 'screens.env')
writeFileSync(
  overlay,
  [`APP_TOKEN=${TOKEN}`, `STT_FAKE_TEXT="${PHRASES.join('|')}"`, 'STT_API_KEY=', 'TG_BOT_TOKEN='].join('\n') +
    '\n',
)
const envFiles = ['--env-file', devVars, '--env-file', overlay]
start('npx', ['wrangler', 'dev', '--port', '8787', ...envFiles, '--persist-to', join(dir, 'state')], {
  cwd: join(root, 'apps/api'),
})
start('npm', ['run', 'dev', '-w', '@hl-glance/glasses'], {
  cwd: root,
  env: { ...process.env, VITE_APP_TOKEN: TOKEN, VITE_API_URL: '' },
})
console.log('Starting the API and the app…')
if (!(await waitPort(8787, 90)) || !(await waitPort(5173, 60))) {
  console.error('The API or the app did not start: run "npm run doctor".')
  stop(1)
}

const api = (path, body) =>
  fetch(API + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-app-token': TOKEN, 'content-type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  }).then(r => r.json())
await api('/api/paper/reset', { demo: true }).catch(() => undefined) // ETH long and SOL short
await api('/api/dev/telegram', { text: '/status' }).catch(() => undefined) // links the simulated chat

const [sim, simArgs] = simulatorCommand()
start(sim, [...simArgs, 'http://localhost:5173', '--automation-port', '9898'], { env: simulatorEnv() })
console.log('Starting the simulator…')
if (!(await waitPort(9898, 60))) {
  console.error('The simulator did not start: is evenhub-simulator installed?')
  stop(1)
}

// ---- simulator driving ----

let consoleId = 0
let screen = ''
async function readScreen() {
  const res = await fetch(`${SIM}/api/console?since_id=${consoleId}`).then(r => r.json())
  for (const e of res.entries ?? []) {
    consoleId = Math.max(consoleId, e.id)
    const m = /^\[screen\] (\S+)/.exec(e.message ?? '')
    if (m) screen = m[1]
  }
  return screen
}
async function waitFor(name, seconds = 20) {
  for (let i = 0; i < seconds * 4; i++) {
    if ((await readScreen()) === name) return
    await sleep(250)
  }
  throw new Error(`Expected the "${name}" screen, the glasses show "${screen}"`)
}
async function input(action, ms = 900) {
  await fetch(`${SIM}/api/input`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action }),
  })
  await sleep(ms)
}
async function menu(index) {
  await input('context_menu', 1500)
  for (let i = 0; i < index; i++) await input('down', 1200)
  await input('click', 1500)
}
const shots = []
async function shot(name) {
  const png = Buffer.from(await (await fetch(`${SIM}/api/screenshot/glasses`)).arrayBuffer())
  const file = join(dir, `${name}.png`)
  writeFileSync(file, png)
  shots.push([file, join(OUT, `${name}.png`)])
  console.log(`  ${name}`)
}
async function speak(expect) {
  await input('click', 1200)
  await waitFor('listening')
  await input('click', 300)
  await waitFor(expect, 30)
}

try {
  await sleep(4000)
  if ((await readScreen()) === 'guide') await input('double_click', 1500) // first run: skip the guide
  console.log('Capturing:')
  await waitFor('glance', 30)
  await sleep(2500)
  await shot('read-glance')

  await input('down', 1500)
  await waitFor('markets')
  await shot('read-markets')
  await input('click', 1500) // opens ETH
  await waitFor('home')
  await shot('read-position')
  await menu(2)
  await waitFor('details')
  await shot('read-details')
  await input('click', 1200)
  await waitFor('home')

  await input('click', 1500)
  await waitFor('listening')
  await shot('write-listening')
  await input('click', 300)
  await waitFor('confirm', 30)
  await shot('write-close-confirm')
  await input('click', 300)
  await waitFor('result', 30)
  await sleep(600)
  await shot('write-close-done')
  await input('click', 1200)
  await waitFor('home')

  await speak('confirm')
  await shot('write-stop-confirm')
  await input('click', 300)
  await waitFor('result', 30)
  await sleep(600)
  await shot('write-stop-set')
  await input('click', 1200)
  await waitFor('home')
  await menu(3) // Show chart
  await sleep(2500)
  await shot('read-chart')

  await speak('answer')
  await sleep(5000) // the answer types out
  await shot('write-answer')
  await input('double_click', 1500)
  await waitFor('home')

  for (const view of ['glance', 'markets', 'odds']) {
    await menu(1) // View: next
    await waitFor(view)
  }
  await sleep(4000) // live odds
  await input('down', 1500)
  await shot('read-odds')
  await speak('betConfirm')
  await shot('write-bet-confirm')
  await input('click', 300)
  await waitFor('result', 30)
  await input('click', 1500)
  await waitFor('odds')
  await sleep(2000)
  await shot('write-bet-placed')

  await menu(1) // View: Position
  await waitFor('home')
  await menu(1) // View: Glance
  await waitFor('glance')
  // Glance menu: Ask, View, Details, then Inbox, Digest, Share when a chat is linked (else Link Telegram).
  const linked = (await api('/api/telegram').catch(() => ({}))).linked === true
  await menu(linked ? 6 : 4) // Trading account
  await waitFor('account')
  await sleep(1500)
  await shot('read-account')
  await menu(1) // On-chain wallets
  await waitFor('wallets')
  await sleep(2500)
  await shot('read-wallets')
} catch (err) {
  console.error(`\nStopped: ${err.message}. Nothing in docs/screens was changed.`)
  stop(1)
}

// Black background, as on the glasses (the simulator PNGs are transparent).
const py = `import sys
from PIL import Image
for src, dst in zip(sys.argv[1::2], sys.argv[2::2]):
    im = Image.open(src).convert('RGBA'); bg = Image.new('RGBA', im.size, (0, 0, 0, 255))
    bg.alpha_composite(im); bg.convert('RGB').save(dst, optimize=True)`
const pairs = shots.flat()
let ok = spawnSync('python3', ['-c', py, ...pairs], { stdio: 'inherit' }).status === 0
if (!ok) {
  ok = shots.every(
    ([src, dst]) =>
      spawnSync('magick', [src, '-background', 'black', '-flatten', dst], { stdio: 'inherit' }).status === 0,
  )
}
if (!ok) {
  console.error('\nNeeds Python with Pillow (pip install pillow) or ImageMagick to save the screenshots.')
  stop(1)
}
console.log(`\nSaved ${shots.length} screenshots in docs/screens. Check them with "git diff --stat".`)
stop(0)
