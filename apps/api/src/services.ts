// Per-request services: provider (mock, paper or testnet), store, Telegram desk, odds and wallets.
// Per-isolate singletons keep the mock market, the memory store and the simulated chat alive in local dev.
import type { WalletsResponse } from '@hl-glance/shared'
import { Desk } from './desk'
import type { Config, Env } from './env'
import { createAutoOdds, createHyperliquidOutcomes } from './predictions/outcomes'
import { createDemoOdds, createPolymarket, type OddsSource } from './predictions/polymarket'
import { createHyperliquidProvider } from './providers/hyperliquid'
import { createMockProvider } from './providers/mock'
import { createPaperProvider } from './providers/paper'
import type { Provider } from './providers/provider'
import { memoryKv, Store } from './store'
import { createSimulatedTelegram, createTelegramApi, type TelegramApi } from './telegram/api'
import { demoWallets, type Prices, readWallets } from './wallets'

// Per-isolate singletons: the mock market, the in-memory store and the simulated chat
// persist between requests in local dev.
export let mockProvider: Provider | undefined

export let memoryStore: Store | undefined

export const simulated = createSimulatedTelegram()

export const SIM_CHAT_ID = -1001

export const SIM_CHANNEL = {
  id: -1002,
  type: 'channel',
  title: 'Crypto News (simulated)',
  username: 'cryptonews_sim',
}

export type Deps = {
  provider?: Provider
  store?: Store
  telegram?: TelegramApi
  odds?: OddsSource
  /** Outbound fetch for wallets (tests pass a fake). */
  fetch?: typeof fetch
}

export let demoOdds: OddsSource | undefined

/** Kept per isolate so "Polymarket is unreachable" is remembered for a few minutes. */
export let autoOdds: { key: string; source: OddsSource } | undefined

export function oddsFor(cfg: Config, deps: Deps): OddsSource {
  if (deps.odds) return deps.odds
  if (cfg.mock || cfg.oddsDemo) return (demoOdds ??= createDemoOdds())
  const f = deps.fetch ?? fetch
  const outcomes = createHyperliquidOutcomes(f, { network: cfg.oddsNetwork })
  if (cfg.oddsSource === 'hyperliquid') return outcomes
  const polymarket = createPolymarket(f)
  if (cfg.oddsSource === 'polymarket') return polymarket
  if (deps.fetch) return createAutoOdds(polymarket, outcomes)
  const key = cfg.oddsNetwork
  if (autoOdds?.key !== key) autoOdds = { key, source: createAutoOdds(polymarket, outcomes) }
  return autoOdds.source
}

/** Wallet reads are cached briefly: TON Center allows one request a second without a key. */
export let walletCache: { at: number; key: string; value: WalletsResponse } | undefined

export const WALLET_TTL_MS = 30_000

export async function walletsFor(cfg: Config, p: Provider, deps: Deps): Promise<WalletsResponse> {
  const info = await p.getMarketInfo().catch(() => ({}) as Record<string, { price: number }>)
  const prices: Prices = {
    USDC: 1,
    ...(info.ETH && { ETH: info.ETH.price }),
    ...((info.GRAM ?? info.TON) && { GRAM: (info.GRAM ?? info.TON).price }),
  }
  // Demo balances (MOCK=1, or WALLET_DEMO=1 for a video): labelled "demo" everywhere they show.
  if (cfg.mock || cfg.walletDemo) return demoWallets(prices)
  const key = JSON.stringify(cfg.wallets)
  if (walletCache && walletCache.key === key && Date.now() - walletCache.at < WALLET_TTL_MS)
    return walletCache.value
  const value = await readWallets(deps.fetch ?? fetch, cfg.wallets, prices)
  walletCache = { at: Date.now(), key, value }
  return value
}

export function providerFor(cfg: Config, env: Env): Provider {
  if (cfg.mock) return (mockProvider ??= createMockProvider())
  if (cfg.paper) return createPaperProvider({ testnetData: cfg.paper.testnetData, store: storeFor(env) })
  return createHyperliquidProvider(cfg.hyperliquid!)
}

export const networkOf = (cfg: Config) => (cfg.mock ? 'mock' : cfg.paper ? 'paper' : 'testnet')

export function storeFor(env: Env, deps: Deps = {}): Store {
  if (deps.store) return deps.store
  if (env.HL_GLANCE) return new Store(env.HL_GLANCE)
  return (memoryStore ??= new Store(memoryKv()))
}

export function deskFor(cfg: Config, env: Env, deps: Deps): Desk {
  return new Desk({
    provider: deps.provider ?? providerFor(cfg, env),
    store: deps.store ?? storeFor(env),
    telegram: deps.telegram ?? (cfg.telegram ? createTelegramApi(cfg.telegram.botToken) : simulated),
    maxOrderUsd: cfg.maxOrderUsd,
    enabled: !!cfg.telegram,
    llm: cfg.llm,
    ...(deps.fetch && { fetch: deps.fetch }),
  })
}
