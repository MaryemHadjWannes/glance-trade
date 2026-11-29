// Reply drafts for Telegram messages shown on the glasses: one tap sends them.
//
//   message ──▶ facts (your positions on the coins it names) ──▶ draft
//                                                   │
//              AI on for this chat (/ai on) ────────┴──▶ LLM draft, else a rule-based draft
//
// The LLM sees the message text, the sender's first name and your position facts, nothing else.
// It only writes words: sending still needs a tap on the glasses, and orders never come from it.
import type { Position } from '@hl-glance/shared'
import { demoModelFetch } from './demo-model'

export type LlmConfig = { apiKey: string; baseUrl: string; model: string }

/** LLM_MODEL=demo: the offline stand-in (browser demo, npm run demo), no network and no key. */
export const DEMO_MODEL = 'demo'

export type DraftInput = {
  text: string
  from: string
  /** Coins the message names. */
  coins: string[]
  positions: Position[]
}

export type Draft = { text: string; ai: boolean }

/** Fits the glasses reply screen and a Telegram preview line. */
export const DRAFT_MAX = 100
const AI_TIMEOUT_MS = 4_000

const px = (n: number) => (n >= 1000 ? Math.round(n).toLocaleString('en-US') : String(+n.toPrecision(4)))
const pct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`

/** One line per position the message is about: what the reply can rely on. */
export function facts(input: DraftInput): string[] {
  return input.coins.flatMap(coin => {
    const p = input.positions.find(x => x.coin === coin)
    if (!p) return [`${coin}: no open position`]
    const side = p.size > 0 ? 'long' : 'short'
    const stop = p.sl ? `stop ${px(p.sl)}` : 'no stop'
    return [
      `${coin}: ${side} ${Math.abs(p.size)} from ${px(p.entry)}, now ${px(p.mark)}, ${pct(p.pnlPct)}, ${stop}`,
    ]
  })
}

/** Smart default without any model: built from your positions only. */
export function ruleDraft(input: DraftInput): Draft {
  const held = input.coins.map(c => input.positions.find(p => p.coin === c)).find((p): p is Position => !!p)
  if (held) {
    const side = held.size > 0 ? 'long' : 'short'
    const stop = held.sl ? `Stop at ${px(held.sl)}.` : 'No stop yet.'
    return {
      text: `Still ${side} ${held.coin} from ${px(held.entry)} (${pct(held.pnlPct)}). ${stop}`,
      ai: false,
    }
  }
  if (input.coins.length) return { text: `No ${input.coins[0]} position right now.`, ai: false }
  return { text: input.text.includes('?') ? 'Checking, back in a minute.' : 'Got it, thanks.', ai: false }
}

const SYSTEM = [
  'You draft a reply to a Telegram message for a trader who reads it on smart glasses and sends it with one tap.',
  `Write one short sentence, at most ${DRAFT_MAX - 10} characters, plain text, no emojis, no hashtags, no quotes.`,
  'Answer what the message asks, in the language of the message, in the first person, as the trader.',
  'Use only the facts given about the trader positions. Never invent prices or numbers.',
  'No financial advice, no predictions, no promises. If the facts do not answer the question, say you will check.',
].join(' ')

/** Cleans what a model returns into one sendable line, or undefined. */
export function cleanDraft(raw: string | undefined): string | undefined {
  const line = (raw ?? '')
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .split('\n')
    .map(s => s.trim())
    .find(Boolean)
  if (!line) return undefined
  const text = line.replace(/^["'“”«]+|["'“”»]+$/g, '').trim()
  if (!text) return undefined
  return text.length > DRAFT_MAX ? `${text.slice(0, DRAFT_MAX - 1).trimEnd()}…` : text
}

/** LLM draft through any OpenAI-compatible /chat/completions endpoint (Groq by default). */
export async function aiDraft(
  input: DraftInput,
  cfg: LlmConfig,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = AI_TIMEOUT_MS,
): Promise<Draft | undefined> {
  const known = facts(input)
  const user = [
    `Message from ${input.from.slice(0, 30)}: ${input.text.slice(0, 280)}`,
    known.length ? `Trader positions: ${known.join('; ')}` : 'The message names no coin the trader holds.',
  ].join('\n')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  const call: typeof fetch =
    cfg.model === DEMO_MODEL ? (input, init) => demoModelFetch(new Request(input, init)) : fetchImpl
  try {
    const res = await call(`${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: user },
        ],
        temperature: 0.3,
        max_completion_tokens: 400,
        // Reasoning models (gpt-oss): think briefly, answer only.
        ...(/gpt-oss/.test(cfg.model) && { reasoning_effort: 'low', include_reasoning: false }),
      }),
      signal: ctrl.signal,
    })
    if (!res.ok) return undefined
    const body = (await res.json()) as { choices?: { message?: { content?: string } }[] }
    const text = cleanDraft(body.choices?.[0]?.message?.content)
    return text ? { text, ai: true } : undefined
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

/** The AI draft when the chat allows it and the model answers in time, else the rule-based one. */
export async function draftReply(
  input: DraftInput,
  llm: LlmConfig | undefined,
  fetchImpl?: typeof fetch,
): Promise<Draft> {
  return (llm && (await aiDraft(input, llm, fetchImpl))) || ruleDraft(input)
}
