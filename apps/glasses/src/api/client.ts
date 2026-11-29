// Typed client for the Glance Trade API.
import type {
  AccountState,
  ApiError,
  BetPlan,
  BetResult,
  OddsResponse,
  WalletsResponse,
  CandlesResponse,
  DigestResponse,
  InboxAction,
  InboxResponse,
  OrderPlan,
  OrderResult,
  PairResponse,
  PlanResponse,
  SttResponse,
  TelegramStatus,
} from '@hl-glance/shared'
import { config } from '../config'

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const TIMEOUT_MS = 15_000

/** Browser demo: the API runs in the page and answers here instead of over the network. */
let local: ((req: Request) => Promise<Response>) | undefined
let appToken = config.appToken
export function useLocalApi(handler: (req: Request) => Promise<Response>, token: string): void {
  local = handler
  appToken = token
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  const options = {
    ...init,
    headers: { 'x-app-token': appToken, ...init.headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }
  try {
    res = local
      ? await local(new Request(new URL(path, location.origin), options))
      : await fetch(`${config.apiUrl}${path}`, options)
  } catch {
    throw new ApiRequestError(0, 'No connection')
  }
  const body = (await res.json().catch(() => ({}))) as T | ApiError
  if (!res.ok) {
    const message = (body as ApiError).error ?? `HTTP ${res.status}`
    throw new ApiRequestError(res.status, message)
  }
  return body as T
}

const postJson = <T>(path: string, body: unknown) =>
  request<T>(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

export const api = {
  state: () => request<AccountState>('/api/state'),
  candles: (coin: string) => request<CandlesResponse>(`/api/candles?coin=${encodeURIComponent(coin)}`),
  /** `lang` tells speech-to-text which language to expect (en, fr, ar). */
  stt: (pcm: Uint8Array, lang = 'en') =>
    request<SttResponse>(`/api/stt?lang=${lang}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: pcm as Uint8Array<ArrayBuffer>,
    }),
  /** `selectedMarket`: the Polymarket market on screen, for "bet 10 on yes". */
  plan: (text: string, selectedCoin?: string, selectedMarket?: string) =>
    postJson<PlanResponse>('/api/plan', { text, selectedCoin, selectedMarket }),
  /** Polymarket live odds (trending, or a search) and your paper bets. */
  odds: (q?: string) => request<OddsResponse>(`/api/odds${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  bet: (bet: BetPlan) => postJson<BetResult>('/api/bet', { bet }),
  /** Trust Wallet and Gram Wallet balances, read-only. */
  wallets: () => request<WalletsResponse>('/api/wallets'),
  order: (plan: OrderPlan, proposalId?: string) => postJson<OrderResult>('/api/order', { plan, proposalId }),
  telegram: () => request<TelegramStatus>('/api/telegram'),
  pair: () => postJson<PairResponse>('/api/telegram/pair', {}),
  inbox: () => request<InboxResponse>('/api/inbox'),
  ack: (id: string, action: InboxAction) => postJson<{ ok: boolean }>('/api/inbox/ack', { id, action }),
  /** Latest posts; `coin` filters to one market, `refresh` reads the news channels now. */
  digest: (coin?: string, refresh = false) =>
    request<DigestResponse>(
      `/api/digest${coin || refresh ? `?${new URLSearchParams({ ...(coin && { coin }), ...(refresh && { refresh: '1' }) })}` : ''}`,
    ),
  reply: (text: string, itemId?: string) => postJson<OrderResult>('/api/telegram/reply', { text, itemId }),
  resetPaper: (demo: boolean) => postJson<OrderResult>('/api/paper/reset', { demo }),
  share: (coin: string, image: string, caption: string) =>
    postJson<OrderResult>('/api/telegram/share', { coin, image, caption }),
}

/** A message in the offline Telegram simulator (mock mode only). */
export type SimMessage = {
  id: number
  text: string
  buttons?: { text: string; data: string; switchInline?: string }[]
  /** data: URL of a shared picture. */
  photo?: string
  /** The message it answers (a reply spoken on the glasses). */
  replyTo?: number
  at: number
}

/** Offline Telegram simulator: only answers in mock mode (404 otherwise). */
export const devTelegram = {
  messages: () => request<{ messages: SimMessage[] }>('/api/dev/telegram'),
  send: (body: { text?: string; callback?: string; forwarded?: boolean; from?: string; channel?: string }) =>
    postJson<{ messages: SimMessage[] }>('/api/dev/telegram', body),
}

export type Api = typeof api
