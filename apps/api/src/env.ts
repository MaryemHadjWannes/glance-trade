// Worker bindings and the typed configuration derived from them.
import type { KvLike } from './store'
import { EVM_ADDRESS, TON_ADDRESS, type WalletConfig } from './wallets'

export interface Env {
  MOCK?: string
  /** 1 = paper trading on live Hyperliquid prices (no wallet needed). */
  PAPER?: string
  /** 1 = read paper-trading prices from testnet instead of mainnet. */
  PAPER_TESTNET_DATA?: string
  APP_TOKEN?: string
  HL_ACCOUNT?: string
  HL_AGENT_KEY?: string
  STT_API_KEY?: string
  STT_BASE_URL?: string
  STT_MODEL?: string
  STT_FAKE_TEXT?: string
  /** AI reply drafts: any OpenAI-compatible chat API (default Groq; falls back to STT_API_KEY on Groq). */
  LLM_API_KEY?: string
  LLM_BASE_URL?: string
  LLM_MODEL?: string
  MAX_ORDER_USD?: string
  TG_BOT_TOKEN?: string
  TG_WEBHOOK_SECRET?: string
  /** 1 = enable /api/dev/* (Telegram simulator). Always on in mock mode. */
  DEV_TOOLS?: string
  /** Public addresses only, read-only balances: Trust Wallet (EVM) and Gram Wallet (TON). */
  WALLET_EVM?: string
  WALLET_TON?: string
  /** testnet (default: Arbitrum Sepolia, TON testnet) or mainnet; per wallet with the two below. */
  WALLET_NETWORK?: string
  WALLET_EVM_NETWORK?: string
  WALLET_TON_NETWORK?: string
  /** 1 = show sample wallet balances, labelled "demo" (for a video), even with real addresses set. */
  WALLET_DEMO?: string
  /** Optional TON Center key (without one: 1 request a second). */
  TON_API_KEY?: string
  /** 1 = sample markets with no network, labelled DEMO. */
  ODDS_DEMO?: string
  /** auto (default): Polymarket, else Hyperliquid outcome markets · polymarket · hyperliquid */
  ODDS_SOURCE?: string
  /** Hyperliquid outcome markets: mainnet (default, read-only) or testnet. */
  ODDS_NETWORK?: string
  /** Max paper bet, USD (default 100). */
  MAX_BET_USD?: string
  /** Cloudflare KV namespace. Optional locally; required in production for Telegram. */
  HL_GLANCE?: KvLike
}

export type Config = {
  mock: boolean
  paper?: { testnetData: boolean }
  appToken?: string
  hyperliquid?: { account: `0x${string}`; agentKey?: `0x${string}` }
  stt?: { apiKey: string; baseUrl: string; model: string }
  llm?: { apiKey: string; baseUrl: string; model: string }
  sttFakeText?: string
  maxOrderUsd: number
  telegram?: { botToken: string; webhookSecret: string }
  devTools: boolean
  wallets: WalletConfig
  /** Sample balances instead of reading the chains; always labelled demo. */
  walletDemo: boolean
  /** Sample odds instead of Polymarket; always labelled DEMO. */
  oddsDemo: boolean
  oddsSource: 'auto' | 'polymarket' | 'hyperliquid'
  oddsNetwork: 'mainnet' | 'testnet'
  maxBetUsd: number
}

const HEX_ADDRESS = /^0x[0-9a-fA-F]{40}$/
const HEX_KEY = /^0x[0-9a-fA-F]{64}$/
const BOT_TOKEN = /^\d{5,12}:[A-Za-z0-9_-]{30,}$/
/** Telegram's rule for setWebhook secret_token. */
const WEBHOOK_SECRET = /^[A-Za-z0-9_-]{16,256}$/

export class ConfigError extends Error {}

export function loadConfig(env: Env): Config {
  const mock = env.MOCK === '1'
  const cfg: Config = {
    mock,
    appToken: env.APP_TOKEN || undefined,
    maxOrderUsd: Number(env.MAX_ORDER_USD ?? 1000) || 1000,
    devTools: mock || env.PAPER === '1' || env.DEV_TOOLS === '1',
    // Scripted voice for local demos and screenshots: mock or paper only, never with real orders.
    sttFakeText: mock || env.PAPER === '1' ? env.STT_FAKE_TEXT || undefined : undefined,
    wallets: {
      network: env.WALLET_NETWORK === 'mainnet' ? 'mainnet' : 'testnet',
      ...(env.WALLET_EVM_NETWORK && {
        evmNetwork: env.WALLET_EVM_NETWORK === 'mainnet' ? 'mainnet' : 'testnet',
      }),
      ...(env.WALLET_TON_NETWORK && {
        tonNetwork: env.WALLET_TON_NETWORK === 'mainnet' ? 'mainnet' : 'testnet',
      }),
    },
    walletDemo: env.WALLET_DEMO === '1',
    oddsDemo: env.ODDS_DEMO === '1',
    oddsSource:
      env.ODDS_SOURCE === 'polymarket' || env.ODDS_SOURCE === 'hyperliquid' ? env.ODDS_SOURCE : 'auto',
    oddsNetwork: env.ODDS_NETWORK === 'testnet' ? 'testnet' : 'mainnet',
    maxBetUsd: Number(env.MAX_BET_USD ?? 100) || 100,
  }
  if (env.WALLET_EVM) {
    if (!EVM_ADDRESS.test(env.WALLET_EVM)) throw new ConfigError('WALLET_EVM must be a public 0x… address')
    cfg.wallets.evm = env.WALLET_EVM as `0x${string}`
  }
  if (env.WALLET_TON) {
    if (!TON_ADDRESS.test(env.WALLET_TON)) throw new ConfigError('WALLET_TON must be a public TON address')
    cfg.wallets.ton = env.WALLET_TON
  }
  if (env.TON_API_KEY) cfg.wallets.tonApiKey = env.TON_API_KEY

  if (!mock && env.PAPER === '1') {
    cfg.paper = { testnetData: env.PAPER_TESTNET_DATA === '1' }
  } else if (!mock) {
    if (!env.HL_ACCOUNT || !HEX_ADDRESS.test(env.HL_ACCOUNT)) {
      throw new ConfigError('HL_ACCOUNT must be a 0x… address (or set PAPER=1 or MOCK=1)')
    }
    if (env.HL_AGENT_KEY && !HEX_KEY.test(env.HL_AGENT_KEY)) {
      throw new ConfigError('HL_AGENT_KEY must be a 0x… 32-byte private key')
    }
    cfg.hyperliquid = {
      account: env.HL_ACCOUNT as `0x${string}`,
      agentKey: (env.HL_AGENT_KEY as `0x${string}` | undefined) || undefined,
    }
  }

  if (env.STT_API_KEY) {
    cfg.stt = {
      apiKey: env.STT_API_KEY,
      baseUrl: env.STT_BASE_URL || 'https://api.groq.com/openai/v1',
      model: env.STT_MODEL || 'whisper-large-v3-turbo',
    }
  }
  // The Groq key used for speech-to-text also serves the chat model, unless another provider is set.
  const sttOnGroq = !env.STT_BASE_URL || env.STT_BASE_URL.includes('api.groq.com')
  const llmKey = env.LLM_API_KEY || (sttOnGroq && !env.LLM_BASE_URL ? env.STT_API_KEY : undefined)
  if (llmKey) {
    cfg.llm = {
      apiKey: llmKey,
      baseUrl: env.LLM_BASE_URL || 'https://api.groq.com/openai/v1',
      model: env.LLM_MODEL || 'openai/gpt-oss-20b',
    }
  }
  if (env.TG_BOT_TOKEN) {
    if (!BOT_TOKEN.test(env.TG_BOT_TOKEN))
      throw new ConfigError('TG_BOT_TOKEN does not look like a bot token')
    if (!env.TG_WEBHOOK_SECRET || !WEBHOOK_SECRET.test(env.TG_WEBHOOK_SECRET)) {
      throw new ConfigError('TG_WEBHOOK_SECRET must be 16–256 chars of A-Z a-z 0-9 _ -')
    }
    cfg.telegram = { botToken: env.TG_BOT_TOKEN, webhookSecret: env.TG_WEBHOOK_SECRET }
  }
  return cfg
}
