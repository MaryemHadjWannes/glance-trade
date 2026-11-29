// The API running inside a web page: the hosted browser demo needs no server.
// Demo data only (mock market, demo odds and wallets, simulated Telegram chat), one account per visitor.
// AI drafts (/ai on) come from a scripted stand-in for the model: no key can ship in a web page.
import { handle } from './index'
import type { Env } from './env'

/** Voice turns in the browser demo "say" these, in order. */
export const DEMO_PHRASES = [
  'close half',
  'stop at breakeven',
  "what's in my wallets?",
  'bet 10 dollars on yes',
  'Still long, my stop is at breakeven',
]

export const DEMO_TOKEN = 'browser-demo'

const env: Env = {
  MOCK: '1',
  APP_TOKEN: DEMO_TOKEN,
  STT_FAKE_TEXT: DEMO_PHRASES.join('|'),
  WALLET_DEMO: '1',
  ODDS_DEMO: '1',
  LLM_API_KEY: 'demo',
  LLM_MODEL: 'demo',
}

/** The guided tour picks what the next voice turn "says". */
export function sayNext(phrase: string): void {
  env.STT_FAKE_TEXT = phrase
}

/** Nothing leaves the page: public news channels can't be read from a browser (CORS) anyway. */
const offline: typeof fetch = async () => new Response('', { status: 404 })

/** A fetch for the app's API client that answers from this page. */
export const localApi = (req: Request): Promise<Response> => handle(req, env, { fetch: offline })
