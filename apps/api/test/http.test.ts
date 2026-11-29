import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { Env } from '../src/env'
import { handle } from '../src/index'
import { createMockProvider } from '../src/providers/mock'
import { pcmToWav } from '../src/stt/whisper'

const env: Env = { MOCK: '1', APP_TOKEN: 'secret', STT_FAKE_TEXT: 'close half' }
const call = (path: string, init: RequestInit = {}, token = 'secret', provider = createMockProvider()) =>
  handle(
    new Request(`https://api.test${path}`, { ...init, headers: { 'x-app-token': token, ...init.headers } }),
    env,
    { provider },
  )
const post = (path: string, body: unknown, provider?: ReturnType<typeof createMockProvider>) =>
  call(
    path,
    { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } },
    'secret',
    provider,
  )

describe('HTTP API', () => {
  test('health needs no token; everything else does', async () => {
    assert.equal((await call('/api/health', {}, '')).status, 200)
    assert.equal((await call('/api/state', {}, 'wrong')).status, 401)
    assert.equal((await call('/api/state')).status, 200)
  })

  test('CORS preflight', async () => {
    const res = await call('/api/plan', { method: 'OPTIONS' })
    assert.equal(res.status, 204)
    assert.equal(res.headers.get('access-control-allow-origin'), '*')
  })

  test('plan then order', async () => {
    const provider = createMockProvider()
    const planned = await (
      await post('/api/plan', { text: 'close half', selectedCoin: 'ETH' }, provider)
    ).json()
    assert.equal(planned.plan.size, 0.05)
    const res = await post('/api/order', { plan: planned.plan }, provider)
    assert.deepEqual(Object.keys(await res.json()), ['ok', 'message'])
  })

  test('rejects malformed and oversized orders', async () => {
    assert.equal((await post('/api/order', { plan: { coin: 'ETH', size: -1 } })).status, 400)
    const big = { coin: 'BTC', isBuy: true, size: 1, reduceOnly: false, refPrice: 1, label: '', detail: '' }
    const res = await post('/api/order', { plan: big })
    assert.equal(res.status, 400)
    assert.match((await res.json()).error, /safety limit/)
  })

  test('closing is never blocked by the size cap (you can always get out)', async () => {
    const provider = createMockProvider()
    await provider.reset!(true) // demo: a $2,000 ETH position
    const planned = await (await post('/api/plan', { text: 'close', selectedCoin: 'ETH' }, provider)).json()
    assert.ok(planned.plan.size * planned.plan.refPrice > 1000)
    const res = await post('/api/order', { plan: planned.plan }, provider)
    assert.equal((await res.json()).ok, true)
  })

  test('bad input gets a clear 4xx', async () => {
    assert.equal((await call('/api/candles?coin=../x')).status, 400)
    assert.equal((await call('/api/plan', { method: 'POST', body: 'not json' })).status, 400)
    assert.equal((await call('/api/nope')).status, 404)
  })

  test('mock speech-to-text returns the configured phrase', async () => {
    const res = await call('/api/stt', { method: 'POST', body: new Uint8Array(10) })
    assert.deepEqual(await res.json(), { text: 'close half' })
  })

  test('testnet mode refuses to start without an account', async () => {
    const res = await handle(new Request('https://api.test/api/health'), { MOCK: '0' })
    assert.equal(res.status, 500)
    assert.match((await res.json()).error, /HL_ACCOUNT/)
  })
})

describe('pcmToWav', () => {
  test('writes a valid 44-byte RIFF header', () => {
    const wav = pcmToWav(new Uint8Array(3200))
    assert.equal(wav.byteLength, 3244)
    assert.equal(new TextDecoder().decode(wav.slice(0, 4)), 'RIFF')
    assert.equal(new DataView(wav.buffer).getUint32(24, true), 16000)
  })
})

describe('Telegram webhook', () => {
  const tgEnv: Env = {
    MOCK: '1',
    APP_TOKEN: 'secret',
    TG_BOT_TOKEN: '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef1234',
    TG_WEBHOOK_SECRET: 'webhook-secret-0123456789',
  }
  const hook = (secret: string) =>
    handle(
      new Request('https://api.test/tg/webhook', {
        method: 'POST',
        headers: { 'x-telegram-bot-api-secret-token': secret, 'content-type': 'application/json' },
        body: JSON.stringify({ update_id: 1 }),
      }),
      tgEnv,
      { provider: createMockProvider() },
    )

  test('needs the secret token, not the app token', async () => {
    assert.equal((await hook('nope')).status, 401)
    assert.equal((await hook('webhook-secret-0123456789')).status, 200)
  })

  test('a malformed bot token fails fast', async () => {
    const res = await handle(new Request('https://api.test/api/health'), { ...tgEnv, TG_BOT_TOKEN: 'x' })
    assert.equal(res.status, 500)
  })
})

describe('Telegram simulator (mock mode)', () => {
  test('propose in the simulated chat, approve from the glasses', async () => {
    const provider = createMockProvider()
    await post('/api/dev/telegram', { text: '/propose close half ETH' }, provider)
    const { items } = await (await call('/api/inbox', {}, 'secret', provider)).json()
    const proposal = items.find((i: { kind: string }) => i.kind === 'proposal')
    assert.ok(proposal)
    const res = await (await post('/api/order', { proposalId: proposal.id }, provider)).json()
    assert.equal(res.ok, true)
    assert.equal(res.postedTo, 'Desk chat (simulated)')
  })
})

describe('demo voice', () => {
  test('several fake phrases are said in turn', async () => {
    const { nextFakeText } = await import('../src/index')
    const said = [1, 2, 3].map(() => nextFakeText('close half | bet 10 dollars on yes'))
    assert.deepEqual(new Set(said), new Set(['close half', 'bet 10 dollars on yes']))
    assert.equal(nextFakeText('flat'), 'flat')
  })
})
