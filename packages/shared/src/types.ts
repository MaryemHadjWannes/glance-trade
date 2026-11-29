// API contract between the glasses app and the Worker.

/** testnet: real orders on Hyperliquid testnet · paper: live prices, simulated fills · mock: offline demo data. */
export type Network = 'testnet' | 'paper' | 'mock'

export type Position = {
  coin: string
  /** Signed size: > 0 long, < 0 short. */
  size: number
  entry: number
  mark: number
  /** Unrealized PnL in USD. */
  pnl: number
  /** Return on margin, in percent. */
  pnlPct: number
  leverage: number
  /** Take-profit trigger price, if set. */
  tp?: number
  /** Stop-loss trigger price, if set. */
  sl?: number
  /** Liquidation price (exchange value on testnet, estimate in paper/demo). */
  liq?: number
  /** |size| × mark, USD. */
  notional?: number
  /** Margin held by the position, USD. */
  margin?: number
  /** Funding since the position opened, USD: negative = paid, positive = received. */
  funding?: number
}

export type Quote = {
  coin: string
  price: number
  changePct: number
  /** Hourly funding rate (0.0000125 = 0.00125 %/h). Longs pay when positive. */
  funding?: number
  /** Open interest in USD. */
  openInterestUsd?: number
  /** 24 h traded volume in USD. */
  volumeUsd?: number
  maxLeverage?: number
}

/** One execution, newest first in AccountState.fills. */
export type Fill = {
  coin: string
  side: 'buy' | 'sell'
  size: number
  price: number
  /** Realized PnL of the part that closed a position (0 when opening). */
  closedPnl: number
  fee: number
  at: number
}

export type AccountState = {
  network: Network
  accountValue: number
  totalPnl: number
  positions: Position[]
  market: Quote[]
  /** Server time (ms) when the snapshot was taken. */
  time: number
  /** Margin held by open positions, USD. */
  marginUsed?: number
  /** What a new order can use, USD. */
  available?: number
  /** Realized PnL since the account started (closes, fees and funding included), USD. */
  realizedPnl?: number
  /** Trading fees paid, USD. */
  fees?: number
  /** Latest executions, newest first (up to 20). */
  fills?: Fill[]
}

/** What the user asked for, before sizes and prices are resolved. */
export type Intent =
  | { kind: 'open'; side: 'long' | 'short'; coin?: string; size?: number; usd?: number }
  | { kind: 'close'; coin?: string; fraction: number }
  /** Stop-loss / take-profit on an open position. `sl: 'breakeven'` means the entry price. */
  | { kind: 'protect'; coin?: string; sl?: number | 'breakeven'; tp?: number; clear?: boolean }
  /** Post a picture of the position (chart, PnL, date) to the linked Telegram chat. */
  | { kind: 'share'; coin?: string }
  /** Latest news from the watched channels, optionally about one coin. */
  | { kind: 'news'; coin?: string }
  /** A question about the account or a market, answered from live data ("how much is in my account?"). */
  | { kind: 'ask'; topic: AskTopic; coin?: string; term?: string }
  /** Polymarket live odds, trending or matching a search ("odds bitcoin 150k"). */
  | { kind: 'odds'; query?: string }
  /** A paper bet on a Polymarket market: the selected one, or the first match for `query`. */
  | { kind: 'bet'; side?: BetSide; usd?: number; query?: string }
  | { kind: 'unknown'; text: string }

/** A fully resolved order, shown to the user and confirmed with one tap. */
export type OrderPlan = {
  coin: string
  isBuy: boolean
  size: number
  reduceOnly: boolean
  /** Reference price used for display; the server re-reads the price before sending. */
  refPrice: number
  /** e.g. "Close 0.05 ETH (50%) @ market?" */
  label: string
  /** e.g. "~ $171.20 · PnL +$4.20" */
  detail: string
  /** Client order id (0x + 32 hex). The server refuses to send the same id twice. */
  cloid?: string
  /** Set: this plan places stop-loss / take-profit triggers instead of trading now. */
  protect?: Protection
}

/** Trigger prices for an open position. `clear` removes both. */
export type Protection = { tp?: number; sl?: number; clear?: boolean }

export type OrderResult = {
  ok: boolean
  message: string
  /** Name of the Telegram chat the fill was posted to, when one is linked. */
  postedTo?: string
}

// ---- Telegram link and the glasses inbox ----

/** Something that came from Telegram and waits for a decision on the glasses. */
export type InboxItem =
  | { id: string; kind: 'alert'; at: number; coin: string; title: string; body: string }
  | { id: string; kind: 'proposal'; at: number; from: string; text: string; plan: OrderPlan }
  | { id: string; kind: 'note'; at: number; from: string; text: string }
  /** A new message from the linked chat or a watched channel. Only chat messages can be answered. */
  | {
      id: string
      kind: 'message'
      at: number
      from: string
      chat: string
      text: string
      /** Coins you hold or watch that the message mentions. */
      coins: string[]
      replyable: boolean
      /** News from a channel: never opens by itself, waits in the inbox and the digest. */
      quiet?: boolean
      /** Reply ready to send with one tap: written by the AI (chat opted in) or from your positions. */
      draft?: { text: string; ai: boolean }
    }

export type InboxResponse = { items: InboxItem[] }
export type InboxAction = 'dismiss' | 'reject'

export type TelegramStatus = {
  /** A bot token is configured on the server. */
  enabled: boolean
  linked: boolean
  chatTitle?: string
  botUsername?: string
  alerts: PriceAlert[]
  /** Channels whose posts feed the digest (the bot must be an admin there). */
  channels: string[]
  /** all: every message of the linked chat reaches the glasses · coins: only those naming your coins. */
  filter: ChatFilter
  /** Public news channels you can add with one tap (/news). */
  suggested: string[]
  /** AI reply drafts: a model is configured, and this chat turned them on (/ai on). */
  ai?: { available: boolean; on: boolean }
}

export type ChatFilter = 'all' | 'coins'

/** Short summary of the linked chat and watched channels over the last hours. */
export type DigestResponse = {
  /** Set when the digest is filtered to one coin ("news ETH"). */
  coin?: string
  hours: number
  total: number
  chats: { name: string; count: number }[]
  coins: { coin: string; count: number }[]
  /** Newest first, up to 8. */
  latest: { from: string; chat: string; text: string; at: number; coins: string[] }[]
}

/** A voice reply sent to the linked chat, optionally as an answer to an inbox item. */
export type ReplyRequest = { text: string; itemId?: string }

/** A position card rendered on the phone (PNG, base64) and posted to the linked chat. */
export type ShareRequest = { coin: string; image: string; caption: string }

export type PairResponse = {
  code: string
  expiresAt: number
  botUsername?: string
  /** No bot token on the server: the offline simulated chat stands in for Telegram. */
  demo?: boolean
}

export type PriceAlert = { id: string; coin: string; above: boolean; price: number }

// ---- endpoint payloads ----

export type CandlesResponse = { coin: string; closes: number[] }
export type SttResponse = { text: string }
export type PlanRequest = { text: string; selectedCoin?: string; selectedMarket?: string }
export type AskTopic =
  | 'define'
  | 'wallets'
  | 'bets'
  | 'account'
  | 'pnl'
  | 'positions'
  | 'position'
  | 'price'
  | 'funding'
  | 'liq'
  | 'fees'
  | 'available'

/** `answer` is set for questions: one or two sentences for the glasses. `bet` for Polymarket bets. */
export type PlanResponse = {
  intent: Intent
  plan?: OrderPlan
  bet?: BetPlan
  error?: string
  answer?: string
}

// ---- Prediction markets: Polymarket or Hyperliquid outcomes (read-only), paper bets ----

export type BetSide = 'yes' | 'no'

/** A yes/no prediction market. `yes` is the price of YES, 0–1 (= implied probability). */
export type OddsMarket = {
  id: string
  question: string
  yes: number
  /** Change of the YES price over 24 h, in probability points (0.04 = +4 pts). */
  change24h?: number
  volume24h?: number
  endDate?: string
  slug?: string
  /** CLOB token id of YES, for the price history. */
  token?: string
  /** YES price over the last 24 h, oldest first. */
  closes?: number[]
}

/** A simulated bet: no wallet, no money; valued at the live price. */
export type Bet = {
  id: string
  marketId: string
  question: string
  side: BetSide
  usd: number
  /** Price paid per share (0–1). A share pays $1 if the side wins. */
  price: number
  shares: number
  at: number
  /** Live price of the side, current value and PnL. */
  now?: number
  value?: number
  pnl?: number
}

export type BetPlan = {
  marketId: string
  question: string
  side: BetSide
  usd: number
  price: number
  shares: number
  /** "Bet $10 on YES" */
  label: string
  /** "63¢ a share · pays $15.87 if YES" */
  detail: string
}

export type BetResult = { ok: boolean; message: string; bet?: Bet }

/**
 * `source`: Polymarket, or Hyperliquid outcome markets (HIP-4) where Polymarket cannot be reached.
 * `error`: the odds could not be read just now (the glasses say so instead of waiting).
 */
export type OddsResponse = {
  source: 'polymarket' | 'hyperliquid' | 'demo'
  markets: OddsMarket[]
  bets: Bet[]
  error?: string
}

// ---- Wallets: read-only balances from public addresses ----

export type WalletAsset = { symbol: string; amount: number; usd?: number }

export type Wallet = {
  app: 'Trust Wallet' | 'Gram Wallet'
  chain: string
  /** Shortened public address, "0x12ab…9f0c". */
  address: string
  assets: WalletAsset[]
  usd?: number
  error?: string
}

/** `mixed`: one wallet on testnet, the other on mainnet (each wallet's `chain` says which). */
export type WalletsResponse = {
  network: 'testnet' | 'mainnet' | 'mixed' | 'demo'
  wallets: Wallet[]
  usd?: number
}
export type OrderRequest = { plan: OrderPlan; proposalId?: string }
export type ApiError = { error: string }
