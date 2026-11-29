#!/usr/bin/env node
// Checks the local setup without printing any secret value.
//   npm run doctor
// Reports: Node and Git versions, the current mode, which keys are set (and well formed),
// whether the app token matches, running servers, simulator and Even Hub login.
import { execSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { connect } from 'node:net'
/* global AbortSignal */

const root = new URL('..', import.meta.url)
const OK = '\x1b[32m✔\x1b[0m'
const WARN = '\x1b[33m!\x1b[0m'
const BAD = '\x1b[31m✘\x1b[0m'
let problems = 0
const line = (icon, text) => {
  if (icon === BAD) problems++
  console.log(`  ${icon} ${text}`)
}
const section = title => console.log(`\n\x1b[1m${title}\x1b[0m`)
const run = (cmd, timeout = 8000) => {
  try {
    return execSync(cmd, { cwd: root, timeout, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return undefined
  }
}

function readEnvFile(path) {
  const file = new URL(path, root)
  if (!existsSync(file)) return undefined
  const vars = {}
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(raw)
    if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return vars
}

const portOpen = port =>
  new Promise(resolve => {
    const s = connect({ port, host: '127.0.0.1' })
    s.setTimeout(800)
    s.on('connect', () => (s.destroy(), resolve(true)))
    s.on('error', () => resolve(false))
    s.on('timeout', () => (s.destroy(), resolve(false)))
  })

// ---- tools ----
section('Tools')
const node = process.versions.node
line(Number(node.split('.')[0]) >= 20 ? OK : BAD, `Node ${node} (needs 20+)`)
const head = run('git log --oneline -1')
line(head ? OK : WARN, `Git: ${head ?? 'not a git repository'}`)
const dirty = run('git status --porcelain')
if (dirty) line(WARN, `Uncommitted changes: ${dirty.split('\n').length} file(s) (git status)`)
// Read the version from npm: running the simulator binary would open its window.
const simList = run('npm ls -g --depth=0 @evenrealities/evenhub-simulator')
const sim = simList && /evenhub-simulator@([\d.]+)/.exec(simList)?.[1]
line(
  sim ? OK : BAD,
  sim ? `Simulator ${sim}` : 'Simulator not installed: npm install -g @evenrealities/evenhub-simulator',
)
const cli = run('evenhub --version')
line(cli ? OK : WARN, cli ? `Even Hub CLI ${cli.replace(/^\D+/, '')}` : 'Even Hub CLI not installed')
const who = cli ? run('evenhub self-check --json', 12000) : undefined
let email
try {
  email = who ? JSON.parse(who).email : undefined
} catch {
  /* not logged in */
}
line(email ? OK : WARN, email ? `Even Hub login: ${email}` : 'Even Hub: not logged in (evenhub login)')

// ---- API secrets ----
section('apps/api/.dev.vars')
const api = readEnvFile('apps/api/.dev.vars')
if (!api) {
  line(BAD, 'Missing: cp apps/api/.dev.vars.example apps/api/.dev.vars')
} else {
  const mode =
    api.MOCK === '1'
      ? 'MOCK (offline demo data)'
      : api.PAPER === '1'
        ? 'PAPER (live prices, simulated fills)'
        : 'TESTNET (real orders)'
  line(OK, `Mode: ${mode}`)

  const checks = [
    ['APP_TOKEN', v => v.length >= 16, 'at least 16 characters (openssl rand -hex 24)', true],
    [
      'STT_API_KEY',
      v => /^(gsk_|sk-)[A-Za-z0-9_-]{20,}$/.test(v),
      'Groq gsk_… or OpenAI sk-…',
      api.MOCK !== '1',
    ],
    ['TG_BOT_TOKEN', v => /^\d{5,12}:[A-Za-z0-9_-]{30,}$/.test(v), '1234567890:AA… from @BotFather', false],
    [
      'TG_WEBHOOK_SECRET',
      v => /^[A-Za-z0-9_-]{16,256}$/.test(v),
      '16–256 chars A-Z a-z 0-9 _ -',
      !!api.TG_BOT_TOKEN,
    ],
    [
      'HL_ACCOUNT',
      v => /^0x[0-9a-fA-F]{40}$/.test(v),
      '0x + 40 hex (wallet address)',
      api.MOCK !== '1' && api.PAPER !== '1',
    ],
    [
      'HL_AGENT_KEY',
      v => /^0x[0-9a-fA-F]{64}$/.test(v),
      '0x + 64 hex (API wallet key)',
      api.MOCK !== '1' && api.PAPER !== '1',
    ],
  ]
  for (const [name, valid, format, required] of checks) {
    const v = api[name]
    if (!v)
      line(
        required ? BAD : WARN,
        `${name}: not set${required ? ' (required in this mode)' : ' (optional for now)'}`,
      )
    else if (valid(v)) line(OK, `${name}: set`)
    else if (name === 'APP_TOKEN')
      line(WARN, `APP_TOKEN: short (fine locally; use ${format} before deploying)`)
    else line(BAD, `${name}: set but wrong format, expected ${format}`)
  }
  if (api.STT_FAKE_TEXT && api.MOCK === '1')
    line(WARN, 'STT_FAKE_TEXT is on: every voice command is heard as "' + api.STT_FAKE_TEXT + '"')
  if (!api.TG_BOT_TOKEN) line(WARN, 'Telegram: using the Simulated chat on the phone page')
}

// ---- glasses app ----
section('apps/glasses/.env.local')
const app = readEnvFile('apps/glasses/.env.local')
if (!app) line(BAD, 'Missing: cp apps/glasses/.env.example apps/glasses/.env.local')
else {
  line(
    api && app.VITE_APP_TOKEN === api.APP_TOKEN ? OK : BAD,
    `VITE_APP_TOKEN ${api && app.VITE_APP_TOKEN === api.APP_TOKEN ? 'matches' : 'does NOT match'} APP_TOKEN`,
  )
  line(OK, `VITE_API_URL: ${app.VITE_API_URL ? app.VITE_API_URL : 'empty (local dev, proxied to :8787)'}`)
}

// ---- running servers ----
section('Servers')
const [apiUp, appUp] = await Promise.all([portOpen(8787), portOpen(5173)])
if (apiUp) {
  try {
    const res = await fetch('http://127.0.0.1:8787/api/health')
    const body = await res.json()
    line(
      res.ok ? OK : BAD,
      res.ok ? `API on :8787, network "${body.network}"` : `API on :8787 answers: ${body.error}`,
    )
  } catch {
    line(BAD, 'Something on :8787 is not the API (fuser -k 8787/tcp)')
  }
} else line(WARN, 'API not running on :8787 (npm run dev)')
line(appUp ? OK : WARN, appUp ? 'App on :5173' : 'App not running on :5173 (npm run dev)')
if (await portOpen(5174))
  line(WARN, 'Something also runs on :5174: an old Vite is probably still open (fuser -k 5173/tcp 5174/tcp)')

// ---- public APIs ----
section('Public APIs')
const HL_INFO = 'https://api.hyperliquid.xyz/info'
const why = err => err?.cause?.code ?? err?.cause?.message ?? err?.message
for (const [name, body] of [
  ['Hyperliquid', '{"type":"meta"}'],
  ['Hyperliquid outcome markets', '{"type":"outcomeMeta"}'],
]) {
  try {
    const res = await fetch(HL_INFO, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal: AbortSignal.timeout(8000),
    })
    const n = res.ok && body.includes('outcome') ? ((await res.json()).outcomes ?? []).length : undefined
    line(res.ok ? OK : BAD, `${name}: HTTP ${res.status}${n === undefined ? '' : ` · ${n} markets`}`)
  } catch (err) {
    line(BAD, `${name}: ${why(err)}`)
  }
}
// Polymarket is optional: with ODDS_SOURCE=auto the odds come from Hyperliquid outcomes without it.
try {
  const res = await fetch('https://gamma-api.polymarket.com/markets?limit=1', {
    signal: AbortSignal.timeout(8000),
  })
  line(res.ok ? OK : WARN, `Polymarket odds: HTTP ${res.status}`)
} catch (err) {
  line(WARN, `Polymarket odds: ${why(err)} (odds will come from Hyperliquid outcome markets)`)
}

// ---- secrets in git ----
section('Secrets in git')
line(
  run('bash scripts/secrets-scan.sh') ? OK : BAD,
  run('bash scripts/secrets-scan.sh')
    ? 'No secret tracked by git'
    : 'Possible secret tracked: npm run secrets:scan',
)

console.log(problems ? `\n${problems} problem(s) to fix.\n` : '\nAll good.\n')
process.exitCode = problems ? 1 : 0
