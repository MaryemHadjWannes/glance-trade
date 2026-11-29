// In-memory stand-in for the API: two positions, three markets, a few commands.
import type {
  AccountState,
  Bet,
  BetPlan,
  OddsMarket,
  WalletsResponse,
  Position,
  InboxItem,
  OrderPlan,
  PlanResponse,
  TelegramStatus,
} from '@hl-glance/shared'

const ODDS: OddsMarket[] = [
  {
    id: '1',
    question: 'Bitcoin above $100k on Dec 31?',
    yes: 0.62,
    change24h: 0.03,
    closes: [0.58, 0.6, 0.62],
  },
  {
    id: '2',
    question: 'Fed cuts rates in December?',
    yes: 0.78,
    change24h: -0.01,
    closes: [0.79, 0.79, 0.78],
  },
  {
    id: '3',
    question: 'Ethereum above $4,000 on Dec 31?',
    yes: 0.41,
    change24h: -0.06,
    closes: [0.47, 0.44, 0.41],
  },
  { id: '4', question: 'Solana above $200 on Dec 31?', yes: 0.33, change24h: 0.002 },
]

const WALLETS: WalletsResponse = {
  network: 'testnet',
  usd: 1749,
  wallets: [
    {
      app: 'Trust Wallet',
      chain: 'Arbitrum Sepolia',
      address: '0x5A1c…7e2B',
      assets: [
        { symbol: 'ETH', amount: 0.42, usd: 1432 },
        { symbol: 'USDC', amount: 150, usd: 150 },
      ],
      usd: 1582,
    },
    {
      app: 'Gram Wallet',
      chain: 'TON testnet',
      address: 'UQBx4f…k9Qa',
      assets: [{ symbol: 'GRAM', amount: 120, usd: 167 }],
      usd: 167,
    },
  ],
}

export function createFakeApi() {
  const positions: Position[] = [
    {
      coin: 'ETH',
      size: 0.1,
      entry: 3374.2,
      mark: 3412.5,
      pnl: 3.83,
      pnlPct: 5.7,
      leverage: 5,
      notional: 341.25,
      margin: 67.48,
      funding: -0.42,
      liq: 2730.1,
    },
    { coin: 'SOL', size: -4, entry: 185.1, mark: 182.3, pnl: 11.2, pnlPct: 4.5, leverage: 3 },
  ]
  const market = [
    {
      coin: 'ETH',
      price: 3412.5,
      changePct: 2.4,
      funding: 0.0000125,
      openInterestUsd: 1.9e9,
      volumeUsd: 2.4e9,
      maxLeverage: 25,
    },
    { coin: 'BTC', price: 97120, changePct: -0.8 },
    { coin: 'SOL', price: 182.3, changePct: 5.1 },
  ]
  let heard = 'close half'
  const orders: { plan: OrderPlan; proposalId?: string }[] = []
  const telegram: TelegramStatus = {
    enabled: true,
    linked: true,
    chatTitle: 'Desk',
    botUsername: 'GlanceTradeBot',
    alerts: [],
    channels: [],
    filter: 'all',
    suggested: [],
  }
  const shares: { coin: string; image: string; caption: string }[] = []
  const bets: Bet[] = []
  const oddsQueries: (string | undefined)[] = []
  const planCalls: { text: string; selectedMarket?: string }[] = []
  const sttLangs: string[] = []
  const replies: { text: string; itemId?: string }[] = []
  let inbox: InboxItem[] = []
  const acks: { id: string; action: string }[] = []

  const state = async (): Promise<AccountState> => ({
    network: 'mock',
    accountValue: 10_015.03,
    totalPnl: positions.reduce((s, p) => s + p.pnl, 0),
    positions: positions.map(p => ({ ...p })),
    market,
    time: 0,
    marginUsed: 307.9,
    available: 9_707.13,
    realizedPnl: 12.4,
    fees: 1.2,
    fills: [
      { coin: 'ETH', side: 'buy', size: 0.1, price: 3374.2, closedPnl: 0, fee: 0.15, at: 0 },
      { coin: 'BTC', side: 'sell', size: 0.01, price: 96200, closedPnl: 12.4, fee: 0.43, at: 0 },
    ],
  })

  return {
    orders,
    positions,
    acks,
    replies,
    shares,
    bets,
    oddsQueries,
    planCalls,
    sttLangs,
    telegram,
    setHeard: (text: string) => (heard = text),
    push: (item: InboxItem) => (inbox = [item, ...inbox]),
    api: {
      state,
      candles: async (coin: string) => ({ coin, closes: Array.from({ length: 96 }, (_, i) => 3300 + i) }),
      stt: async (pcm: Uint8Array, lang = 'en') => {
        sttLangs.push(lang)
        return { text: pcm.byteLength ? heard : '' }
      },
      plan: async (text: string, selectedCoin?: string, selectedMarket?: string): Promise<PlanResponse> => {
        planCalls.push({ text, selectedMarket })
        if (/^odds/.test(text)) {
          const query = text.replace(/^odds\s*(on\s*)?/, '')
          return { intent: { kind: 'odds', ...(query && { query }) } }
        }
        const betMatch = text.match(/^bet (\d+) on (yes|no)/)
        if (betMatch) {
          const side = betMatch[2] as 'yes' | 'no'
          const m = ODDS.find(o => o.id === selectedMarket)
          if (!m) return { intent: { kind: 'bet', side }, error: 'Which market? Say "odds" first' }
          const usd = Number(betMatch[1])
          const price = side === 'yes' ? m.yes : 1 - m.yes
          const bet: BetPlan = {
            marketId: m.id,
            question: m.question,
            side,
            usd,
            price,
            shares: usd / price,
            label: `Bet $${usd} on ${side.toUpperCase()}`,
            detail: `$${price.toFixed(2)} a share · pays $${(usd / price).toFixed(2)} if ${side.toUpperCase()}`,
          }
          return { intent: { kind: 'bet', side, usd }, bet }
        }
        const coin = /eth/i.test(text) ? 'ETH' : selectedCoin
        const pos = positions.find(p => p.coin === coin)
        if (/^how much|balance/.test(text))
          return {
            intent: { kind: 'ask', topic: 'account' },
            answer: 'Your account is worth $10,413. Available $8,100, margin used $2,313.',
          }
        if (/^news/.test(text)) return { intent: { kind: 'news', ...(/eth/i.test(text) && { coin: 'ETH' }) } }
        if (/^share/.test(text))
          return { intent: { kind: 'share', ...(coin && /eth/i.test(text) && { coin }) } }
        if (/^stop/.test(text) && pos) {
          return {
            intent: { kind: 'protect', sl: 'breakeven' },
            plan: {
              coin: pos.coin,
              isBuy: pos.size < 0,
              size: Math.abs(pos.size),
              reduceOnly: true,
              refPrice: pos.mark,
              protect: { sl: pos.entry },
              label: `Set ${pos.coin} stop ${pos.entry} (breakeven)?`,
              detail: 'If hit: stop +$0.00',
            },
          }
        }
        if (!/close/.test(text)) return { intent: { kind: 'unknown', text }, error: `Didn't get "${text}"` }
        if (!pos) return { intent: { kind: 'close', coin, fraction: 1 }, error: `No open ${coin} position` }
        const fraction = /half/.test(text) ? 0.5 : 1
        const size = Math.abs(pos.size) * fraction
        return {
          intent: { kind: 'close', coin, fraction },
          plan: {
            coin: pos.coin,
            isBuy: pos.size < 0,
            size,
            reduceOnly: true,
            refPrice: pos.mark,
            label: `Close ${size} ${pos.coin} @ market?`,
            detail: `~ $${(size * pos.mark).toFixed(2)} · PnL +$1.92`,
          },
        }
      },
      order: async (plan: OrderPlan, proposalId?: string) => {
        orders.push({ plan, proposalId })
        if (plan.protect)
          return { ok: true, message: `${plan.coin} stop ${plan.protect.sl} set`, postedTo: 'Desk' }
        inbox = inbox.filter(i => i.id !== proposalId)
        const pos = positions.find(p => p.coin === plan.coin)!
        pos.size = Number((pos.size - Math.sign(pos.size) * plan.size).toFixed(8))
        return {
          ok: true,
          message: `Filled ${plan.size} ${plan.coin} @ ${pos.mark}`,
          postedTo: telegram.linked ? telegram.chatTitle : undefined,
        }
      },
      telegram: async () => ({ ...telegram }),
      pair: async () => ({ code: '482913', expiresAt: Date.now() + 600_000, botUsername: 'GlanceTradeBot' }),
      inbox: async () => ({ items: [...inbox] }),
      ack: async (id: string, action: string) => {
        acks.push({ id, action })
        inbox = inbox.filter(i => i.id !== id)
        return { ok: true }
      },
      digest: async (coin?: string) => ({
        ...(coin && { coin }),
        hours: 6,
        total: 4,
        chats: [
          { name: 'Desk', count: 3 },
          { name: 'Crypto News', count: 1 },
        ],
        coins: [{ coin: 'ETH', count: 2 }],
        latest: [
          { from: 'Sam', chat: 'Desk', text: 'ETH looks weak', at: 0, coins: ['ETH'] },
          {
            from: 'Crypto News',
            chat: 'Crypto News',
            text: '🚨 BTC ETF inflows https://x.y',
            at: 0,
            coins: ['BTC'],
          },
          { from: 'Lina', chat: 'Desk', text: 'gm', at: 0, coins: [] },
          { from: 'Sam', chat: 'Desk', text: 'lunch?', at: 0, coins: [] },
        ],
      }),
      odds: async (q?: string) => {
        oddsQueries.push(q)
        const markets = q ? ODDS.filter(m => m.question.toLowerCase().includes(q.toLowerCase())) : ODDS
        return { source: 'demo' as const, markets, bets }
      },
      bet: async (plan: BetPlan) => {
        const bet: Bet = { id: `b${bets.length}`, ...plan, at: 0, value: plan.usd, pnl: 0 }
        bets.unshift(bet)
        return { ok: true, message: `Paper bet: $${plan.usd} on ${plan.side.toUpperCase()}`, bet }
      },
      wallets: async () => WALLETS,
      share: async (coin: string, image: string, caption: string) => {
        shares.push({ coin, image, caption })
        return { ok: true, message: `Shared ${coin} to Desk`, postedTo: 'Desk' }
      },
      reply: async (text: string, itemId?: string) => {
        replies.push({ text, itemId })
        inbox = inbox.filter(i => i.id !== itemId)
        return { ok: true, message: `Replied to Sam: "${text}"`, postedTo: telegram.chatTitle }
      },
    },
  }
}
