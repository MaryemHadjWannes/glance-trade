import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { Position } from '@hl-glance/shared'
import { aiDraft, cleanDraft, draftReply, facts, ruleDraft, type DraftInput } from '../src/ai/drafts'
import { Desk } from '../src/desk'
import { createMockProvider } from '../src/providers/mock'
import { memoryKv, Store } from '../src/store'
import { createSimulatedTelegram } from '../src/telegram/api'

const eth: Position = {
  coin: 'ETH',
  size: 0.1,
  entry: 1682.2,
  mark: 1684.2,
  pnl: 0.2,
  pnlPct: 0.6,
  leverage: 5,
  sl: 1600,
}
const input = (text: string, coins: string[], positions: Position[] = [eth]): DraftInput => ({
  text,
  from: 'Sam',
  coins,
  positions,
})
const LLM = { apiKey: 'k', baseUrl: 'https://llm.test/v1', model: 'openai/gpt-oss-20b' }

/** A fake chat API that records the request and answers `content`. */
function fakeLlm(content: string | undefined, status = 200) {
  const calls: { url: string; body: Record<string, unknown> }[] = []
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) })
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status })
  }) as typeof fetch
  return { calls, fetchImpl }
}

describe('Reply drafts', () => {
  test('rule draft answers from the position the message names', () => {
    assert.deepEqual(ruleDraft(input('ETH looks weak, still long?', ['ETH'])), {
      text: 'Still long ETH from 1,682 (+0.6%). Stop at 1,600.',
      ai: false,
    })
    assert.equal(ruleDraft(input('SOL?', ['SOL'])).text, 'No SOL position right now.')
    assert.equal(ruleDraft(input('call later?', [])).text, 'Checking, back in a minute.')
    assert.equal(ruleDraft(input('gm', [])).text, 'Got it, thanks.')
  })

  test('facts list only what the trader holds', () => {
    assert.deepEqual(facts(input('x', ['ETH', 'BTC'])), [
      'ETH: long 0.1 from 1,682, now 1,684, +0.6%, stop 1,600',
      'BTC: no open position',
    ])
  })

  test('AI draft sends the message and the facts, and keeps one clean line', async () => {
    const llm = fakeLlm('"Still long, stop at 1,600, so the risk is set."\nextra line')
    const d = await aiDraft(input('ETH looks weak, still long?', ['ETH']), LLM, llm.fetchImpl)
    assert.deepEqual(d, { text: 'Still long, stop at 1,600, so the risk is set.', ai: true })
    assert.equal(llm.calls[0].url, 'https://llm.test/v1/chat/completions')
    const user = (llm.calls[0].body.messages as { content: string }[])[1].content
    assert.match(user, /ETH looks weak, still long\?/)
    assert.match(user, /ETH: long 0\.1 from 1,682/)
    assert.equal(llm.calls[0].body.reasoning_effort, 'low')
  })

  test('falls back to the rule draft when the model fails or is off', async () => {
    const down = fakeLlm(undefined, 500)
    assert.equal((await draftReply(input('ETH?', ['ETH']), LLM, down.fetchImpl)).ai, false)
    const empty = fakeLlm('   ')
    assert.equal((await draftReply(input('ETH?', ['ETH']), LLM, empty.fetchImpl)).ai, false)
    assert.equal((await draftReply(input('ETH?', ['ETH']), undefined)).ai, false)
  })

  test('long answers are cut to fit the glasses', () => {
    assert.equal(cleanDraft('x'.repeat(300))!.length, 100)
    assert.equal(cleanDraft('<think>hmm</think>\n Fine. '), 'Fine.')
  })
})

describe('Desk: /ai', () => {
  function setup(withLlm: boolean, content = 'Still long, stop is set.') {
    const telegram = createSimulatedTelegram()
    const llm = fakeLlm(content)
    const desk = new Desk({
      store: new Store(memoryKv()),
      telegram,
      provider: createMockProvider(),
      maxOrderUsd: 1000,
      enabled: true,
      fetch: llm.fetchImpl,
      ...(withLlm && { llm: LLM }),
    })
    const chat = { id: 42, type: 'group', title: 'Desk' }
    const say = (text: string) =>
      desk.onUpdate({ message: { message_id: 9, chat, from: { first_name: 'Sam' }, text } })
    return { desk, telegram, llm, say }
  }

  test('off by default: no message reaches the model, the draft comes from positions', async () => {
    const t = setup(true)
    await t.say(`/start ${(await t.desk.pair()).code}`)
    assert.match(t.telegram.outbox.find(m => /^Linked/.test(m.text))!.text, /\/ai on/)
    await t.say('ETH looks weak, still long?')
    const [item] = await t.desk.inbox()
    assert.ok(item.kind === 'message' && item.draft && !item.draft.ai)
    assert.equal(t.llm.calls.length, 0)
    assert.deepEqual((await t.desk.status()).ai, { available: true, on: false })
  })

  test('/ai on: the next message gets an AI draft; /ai off stops it', async () => {
    const t = setup(true)
    await t.say(`/start ${(await t.desk.pair()).code}`)
    await t.say('/ai on')
    assert.match(t.telegram.outbox.at(-1)!.text, /^AI drafts on/)
    await t.say('ETH looks weak, still long?')
    let [item] = await t.desk.inbox()
    assert.ok(item.kind === 'message')
    assert.deepEqual(item.draft, { text: 'Still long, stop is set.', ai: true })
    await t.desk.reply(item.draft.text, item.id)

    await t.say('/ai off')
    await t.say('BTC?')
    ;[item] = await t.desk.inbox()
    assert.ok(item.kind === 'message' && item.draft && !item.draft.ai)
    assert.equal(t.llm.calls.length, 1)
  })

  test('without a model, /ai on says so and changes nothing', async () => {
    const t = setup(false)
    await t.say(`/start ${(await t.desk.pair()).code}`)
    await t.say('/ai on')
    assert.match(t.telegram.outbox.at(-1)!.text, /not set up/)
    assert.deepEqual((await t.desk.status()).ai, { available: false, on: false })
  })
})

describe('Config: chat model', () => {
  test('the Groq speech key also serves the drafts; another provider needs its own key', async () => {
    const { loadConfig } = await import('../src/env')
    const base = { MOCK: '1' }
    assert.equal(loadConfig({ ...base, STT_API_KEY: 'g' }).llm?.model, 'openai/gpt-oss-20b')
    assert.equal(
      loadConfig({ ...base, STT_API_KEY: 'g', STT_BASE_URL: 'https://api.groq.com/openai/v1' }).llm?.apiKey,
      'g',
    )
    assert.equal(
      loadConfig({ ...base, STT_API_KEY: 'o', STT_BASE_URL: 'https://api.openai.com/v1' }).llm,
      undefined,
    )
    assert.deepEqual(
      loadConfig({ ...base, LLM_API_KEY: 'k', LLM_BASE_URL: 'https://x/v1', LLM_MODEL: 'm' }).llm,
      {
        apiKey: 'k',
        baseUrl: 'https://x/v1',
        model: 'm',
      },
    )
  })
})

describe('Demo model (browser demo stand-in)', () => {
  test('answers from the position facts, in the message language', async () => {
    const { demoModelReply } = await import('../src/ai/demo-model')
    const facts = 'Trader positions: ETH: long 0.1 from 3,374, now 3,413, +1.2%, stop 3,374'
    assert.equal(
      demoModelReply(`Message from Sam: ETH looks weak, still long?\n${facts}`),
      'Still long ETH, +1.2% with my stop at 3,374, so the risk is covered.',
    )
    assert.equal(
      demoModelReply(`Message from Sam: ETH est faible, toujours long ?\n${facts}`),
      'Toujours long sur ETH (+1,2%), mon stop est à 3 374.',
    )
    assert.equal(
      demoModelReply('Message from Sam: call at 5?\nThe message names no coin the trader holds.'),
      "Thanks Sam, I'll check and get back to you.",
    )
  })

  test('the browser API drafts with it after /ai on', async () => {
    const { localApi, DEMO_TOKEN } = await import('../src/browser')
    const call = (path: string, body?: unknown) =>
      localApi(
        new Request(`http://demo${path}`, {
          method: body ? 'POST' : 'GET',
          headers: { 'x-app-token': DEMO_TOKEN, 'content-type': 'application/json' },
          ...(body !== undefined && { body: JSON.stringify(body) }),
        }),
      ).then(r => r.json())
    await call('/api/dev/telegram', { text: '/ai on' })
    await call('/api/dev/telegram', { text: 'ETH looks weak, still long?' })
    const { items } = (await call('/api/inbox')) as {
      items: { kind: string; draft?: { ai: boolean; text: string } }[]
    }
    const msg = items.find(i => i.kind === 'message')
    assert.equal(msg?.draft?.ai, true)
    assert.match(msg!.draft!.text, /^Still long ETH/)
  })
})
