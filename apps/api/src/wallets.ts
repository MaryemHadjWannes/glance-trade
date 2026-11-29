// Wallet balances, read-only, from public addresses only (never a private key):
//   Trust Wallet → an EVM address on Arbitrum (Sepolia testnet by default): ETH and USDC.
//   Gram Wallet  → a TON address (Telegram's wallet; TON's coin is called Gram): GRAM.
import type { Wallet, WalletAsset, WalletsResponse } from '@hl-glance/shared'

type Fetch = typeof fetch

type Network = 'testnet' | 'mainnet'

export type WalletConfig = {
  /** Default for both wallets; each can override it (Gram Wallet addresses are usually mainnet). */
  network: Network
  evmNetwork?: Network
  tonNetwork?: Network
  evm?: `0x${string}`
  ton?: string
  tonApiKey?: string
}

export const EVM = {
  testnet: {
    chain: 'Arbitrum Sepolia',
    rpc: 'https://sepolia-rollup.arbitrum.io/rpc',
    usdc: '0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d',
  },
  mainnet: {
    chain: 'Arbitrum',
    rpc: 'https://arb1.arbitrum.io/rpc',
    usdc: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
  },
} as const

export const TON = {
  testnet: { chain: 'TON testnet', api: 'https://testnet.toncenter.com/api/v2' },
  mainnet: { chain: 'TON', api: 'https://toncenter.com/api/v2' },
} as const

export const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/
/** User-friendly (48 base64url chars) or raw ("0:<64 hex>") TON address. */
export const TON_ADDRESS = /^(?:[A-Za-z0-9_-]{48}|-?\d:[0-9a-fA-F]{64})$/

export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

/** USD prices for the assets, from live market data (missing ones are left without USD). */
export type Prices = Partial<Record<'ETH' | 'USDC' | 'GRAM', number>>

function withUsd(assets: WalletAsset[], prices: Prices): { assets: WalletAsset[]; usd?: number } {
  const priced = assets.map(a => {
    const p = prices[a.symbol as keyof Prices]
    return p === undefined ? a : { ...a, usd: a.amount * p }
  })
  const known = priced.filter(a => a.usd !== undefined)
  return { assets: priced, ...(known.length && { usd: known.reduce((s, a) => s + a.usd!, 0) }) }
}

async function rpc(f: Fetch, url: string, method: string, params: unknown[]): Promise<string> {
  const res = await f(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  if (!res.ok) throw new Error(`RPC ${res.status}`)
  const body = (await res.json()) as { result?: string; error?: { message?: string } }
  if (typeof body.result !== 'string') throw new Error(body.error?.message ?? 'RPC error')
  return body.result
}

/** Hex quantity with `decimals` → number. BigInt keeps wei exact before scaling. */
export function fromUnits(hex: string, decimals: number): number {
  const v = BigInt(hex === '0x' ? '0x0' : hex)
  const scale = 10n ** BigInt(decimals)
  return Number(v / scale) + Number(v % scale) / Number(scale)
}

export async function trustWallet(f: Fetch, cfg: WalletConfig, prices: Prices): Promise<Wallet> {
  const net = EVM[cfg.evmNetwork ?? cfg.network]
  const address = cfg.evm!
  const base: Wallet = { app: 'Trust Wallet', chain: net.chain, address: shortAddress(address), assets: [] }
  try {
    const balanceOf = `0x70a08231${address.slice(2).toLowerCase().padStart(64, '0')}`
    const [eth, usdc] = await Promise.all([
      rpc(f, net.rpc, 'eth_getBalance', [address, 'latest']),
      rpc(f, net.rpc, 'eth_call', [{ to: net.usdc, data: balanceOf }, 'latest']),
    ])
    return {
      ...base,
      ...withUsd(
        [
          { symbol: 'ETH', amount: fromUnits(eth, 18) },
          { symbol: 'USDC', amount: fromUnits(usdc, 6) },
        ],
        prices,
      ),
    }
  } catch (err) {
    return { ...base, error: err instanceof Error ? err.message : 'unreachable' }
  }
}

export async function gramWallet(f: Fetch, cfg: WalletConfig, prices: Prices): Promise<Wallet> {
  const net = TON[cfg.tonNetwork ?? cfg.network]
  const address = cfg.ton!
  const base: Wallet = { app: 'Gram Wallet', chain: net.chain, address: shortAddress(address), assets: [] }
  try {
    const res = await f(`${net.api}/getAddressBalance?address=${encodeURIComponent(address)}`, {
      headers: cfg.tonApiKey ? { 'x-api-key': cfg.tonApiKey } : {},
    })
    const body = (await res.json()) as { ok?: boolean; result?: string; error?: string }
    if (!res.ok || !body.ok || typeof body.result !== 'string')
      throw new Error(body.error ?? `TON ${res.status}`)
    // Balances are in nanograms (10^-9).
    const amount = Number(BigInt(body.result)) / 1e9
    return { ...base, ...withUsd([{ symbol: 'GRAM', amount }], prices) }
  } catch (err) {
    return { ...base, error: err instanceof Error ? err.message : 'unreachable' }
  }
}

export async function readWallets(f: Fetch, cfg: WalletConfig, prices: Prices): Promise<WalletsResponse> {
  const wallets = await Promise.all([
    ...(cfg.evm ? [trustWallet(f, cfg, prices)] : []),
    ...(cfg.ton ? [gramWallet(f, cfg, prices)] : []),
  ])
  const used = new Set([
    ...(cfg.evm ? [cfg.evmNetwork ?? cfg.network] : []),
    ...(cfg.ton ? [cfg.tonNetwork ?? cfg.network] : []),
  ])
  return total(used.size > 1 ? 'mixed' : ([...used][0] ?? cfg.network), wallets)
}

function total(network: WalletsResponse['network'], wallets: Wallet[]): WalletsResponse {
  const priced = wallets.filter(w => w.usd !== undefined)
  return { network, wallets, ...(priced.length && { usd: priced.reduce((s, w) => s + w.usd!, 0) }) }
}

/** Offline demo (MOCK=1): two wallets with fixed balances. */
export function demoWallets(prices: Prices): WalletsResponse {
  return total('demo', [
    {
      app: 'Trust Wallet',
      chain: 'Arbitrum Sepolia',
      address: '0x5A1c…7e2B',
      ...withUsd(
        [
          { symbol: 'ETH', amount: 0.42 },
          { symbol: 'USDC', amount: 150 },
        ],
        prices,
      ),
    },
    {
      app: 'Gram Wallet',
      chain: 'TON testnet',
      address: 'UQBx4f…k9Qa',
      ...withUsd([{ symbol: 'GRAM', amount: 120 }], { GRAM: 1.39, ...prices }),
    },
  ])
}
