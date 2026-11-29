// Answers to spoken questions, from live data only (no AI): "how much is in my account?",
// "what's my PnL?", "ETH price?", "where is my liquidation?". Short enough for the glasses.
import {
  findTerm,
  GLOSSARY,
  type AccountState,
  type AskTopic,
  type Bet,
  type Intent,
  type Position,
  type WalletsResponse,
} from '@hl-glance/shared'
import { fmtPx, fmtSigned, fmtUsd } from './plan'

const TRADE_WORDS =
  /\b(long|short|buy|sell|close|exit|flat|stop|target|take|tp|sl|breakeven|share|post|news|headlines?)\b/

/** Recognizes a question; undefined when the text is an order or something else. */
export function parseQuestion(
  t: string,
  coin: string | undefined,
): Extract<Intent, { kind: 'ask' }> | undefined {
  if (TRADE_WORDS.test(t) && !/\b(how much|what|where|when|mean|means|explain|define)\b/.test(t))
    return undefined
  const ask = (topic: AskTopic) => ({ kind: 'ask' as const, topic, ...(coin && { coin }) })
  // "what does stop mean?", "explain funding", "what is a liquidation?" → the word, not my numbers.
  if (/\b(wallets?|trust wallet|gram wallet|ton wallet)\b/.test(t)) return ask('wallets')
  if (/\bbets\b/.test(t)) return ask('bets')
  const term = findTerm(t)
  const explicit = /\b(mean|means|meaning|explain|define|definition)\b|\bwhat(?: is|'s|s) (a|an)\b/.test(t)
  const bare = /\bwhat(?: is|'s|s)\b/.test(t) && !coin && !/\b(my|the|price|how much)\b/.test(t)
  if (explicit || (bare && term)) return { kind: 'ask', topic: 'define', ...(term && { term: term.id }) }
  if (/\bliq(uidation)?\b|\bliquidat/.test(t)) return ask('liq')
  if (/\bfunding\b/.test(t)) return ask('funding')
  if (/\bfees?\b/.test(t)) return ask('fees')
  if (/\b(available|buying power|margin|free)\b/.test(t)) return ask('available')
  if (/\b(pnl|p and l|p&l|profit|loss|how am i doing|up or down|performance)\b/.test(t))
    return coin ? ask('position') : ask('pnl')
  if (/\b(positions|open trades|what do i (hold|have))\b/.test(t)) return ask('positions')
  if (
    /\b(balance|account|worth|portfolio|equity|money)\b/.test(t) ||
    /\bhow much\b(?! (is|are) (btc|eth|sol|hype|bitcoin|ethereum|solana))/.test(t)
  ) {
    // "how much ETH do I have" is about the position; "how much is in my account" about the account.
    if (coin && /\b(have|hold|my)\b/.test(t)) return ask('position')
    if (!coin) return ask('account')
  }
  if (
    coin &&
    (/\b(price|trading|worth|cost|how much is|what is|what's|whats|where is)\b/.test(t) || /\?$/.test(t))
  ) {
    return /\b(my|position)\b/.test(t) ? ask('position') : ask('price')
  }
  if (/\bposition\b/.test(t)) return ask(coin ? 'position' : 'positions')
  // "what's the price?" with no coin: the market on screen.
  if (/\b(price|what is the price)\b/.test(t)) return ask('price')
  return undefined
}

const side = (p: Position) => `${p.size > 0 ? 'long' : 'short'} ${Math.abs(p.size)}`
const pct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`
const apr = (hourly: number) => pct(hourly * 24 * 365 * 100)

/** One or two sentences from the live state. */
export function answerQuestion(
  q: Extract<Intent, { kind: 'ask' }>,
  s: AccountState,
  selectedCoin?: string,
  extra: { wallets?: WalletsResponse; bets?: Bet[] } = {},
): string {
  const coin = q.coin ?? selectedCoin
  const pos = coin ? s.positions.find(p => p.coin === coin) : undefined
  const quote = coin ? s.market.find(m => m.coin === coin) : undefined
  const n = s.positions.length
  switch (q.topic) {
    case 'wallets':
      return walletsAnswer(extra.wallets)
    case 'bets':
      return betsAnswer(extra.bets ?? [])
    case 'define': {
      const term = GLOSSARY.find(x => x.id === q.term)
      return term
        ? `${term.title}: ${term.text}`
        : 'Ask "what is a stop?" or "what is funding?". Every word is in Help → Words.'
    }
    case 'account':
      return [
        `Your account is worth ${fmtUsd(s.accountValue)}.`,
        s.available !== undefined
          ? `Available ${fmtUsd(s.available)}, margin used ${fmtUsd(s.marginUsed ?? 0)}.`
          : '',
        n
          ? `Unrealized PnL ${fmtSigned(s.totalPnl)} on ${n} position${n > 1 ? 's' : ''}.`
          : 'No open position.',
      ]
        .filter(Boolean)
        .join(' ')
    case 'pnl': {
      if (!n) return `No open position. Realized ${fmtSigned(s.realizedPnl ?? 0)} so far.`
      const sorted = [...s.positions].sort((a, b) => b.pnl - a.pnl)
      const best = sorted[0]
      const worst = sorted.at(-1)!
      return [
        `Unrealized PnL ${fmtSigned(s.totalPnl)} on ${n} position${n > 1 ? 's' : ''}.`,
        n > 1 ? `Best ${best.coin} ${fmtSigned(best.pnl)}, worst ${worst.coin} ${fmtSigned(worst.pnl)}.` : '',
        s.realizedPnl !== undefined ? `Realized ${fmtSigned(s.realizedPnl)}.` : '',
      ]
        .filter(Boolean)
        .join(' ')
    }
    case 'positions':
      return n
        ? `${n} open: ${s.positions.map(p => `${p.coin} ${side(p)} ${fmtSigned(p.pnl)}`).join(', ')}.`
        : 'No open position.'
    case 'position':
      if (!pos)
        return coin ? `No open ${coin} position. ${coin} is ${fmtPx(quote?.price ?? 0)}.` : 'Which market?'
      return [
        `${pos.coin}: ${side(pos)} at ${fmtPx(pos.entry)}, now ${fmtPx(pos.mark)}.`,
        `PnL ${fmtSigned(pos.pnl)} (ROE ${pct(pos.pnlPct)})${pos.liq ? `, liquidation ~${fmtPx(pos.liq)}` : ''}.`,
      ].join(' ')
    case 'price':
      if (!quote) return coin ? `No price for ${coin}.` : 'Which market?'
      return [
        `${coin} is ${fmtPx(quote.price)}, ${pct(quote.changePct)} in 24 h.`,
        quote.funding !== undefined ? `Funding ${apr(quote.funding)} a year.` : '',
      ]
        .filter(Boolean)
        .join(' ')
    case 'funding':
      if (!quote?.funding && quote?.funding !== 0) return 'No funding data.'
      return [
        `${coin} funding is ${apr(quote.funding)} a year (${(quote.funding * 100).toFixed(4)}% an hour); ${quote.funding >= 0 ? 'longs pay shorts' : 'shorts pay longs'}.`,
        pos?.funding !== undefined
          ? `Your ${coin} position ${pos.funding >= 0 ? 'received' : 'paid'} ${fmtUsd(Math.abs(pos.funding))}.`
          : '',
      ]
        .filter(Boolean)
        .join(' ')
    case 'liq': {
      const target = pos ?? s.positions.slice().sort((a, b) => distance(a) - distance(b))[0]
      if (!target?.liq) return 'No open position, nothing to liquidate.'
      return `${target.coin} liquidation ~${fmtPx(target.liq)}, ${distance(target).toFixed(1)}% away from ${fmtPx(target.mark)}.`
    }
    case 'fees':
      return s.fees !== undefined
        ? `You paid ${fmtUsd(s.fees)} in trading fees.`
        : 'Fees are on the Hyperliquid fills page.'
    case 'available':
      return s.available !== undefined
        ? `${fmtUsd(s.available)} available, ${fmtUsd(s.marginUsed ?? 0)} used as margin.`
        : `Your account is worth ${fmtUsd(s.accountValue)}.`
  }
}

/** % from the mark to the liquidation price. */
const distance = (p: Position) => (p.liq ? Math.abs((p.liq - p.mark) / p.mark) * 100 : Infinity)

const amount = (n: number) => String(n >= 100 ? Math.round(n) : Number(n.toPrecision(3)))

function walletsAnswer(w: WalletsResponse | undefined): string {
  if (!w?.wallets.length)
    return 'No wallet set. Add your public Trust Wallet or Gram Wallet address in the settings.'
  const lines = w.wallets.map(x => {
    if (x.error) return `${x.app}: unreachable right now.`
    const assets = x.assets.map(a => `${amount(a.amount)} ${a.symbol}`).join(', ') || 'empty'
    return `${x.app}: ${assets}${x.usd !== undefined ? ` (~${fmtUsd(x.usd)})` : ''}.`
  })
  if (w.usd !== undefined && w.wallets.length > 1)
    lines.push(
      `Total ~${fmtUsd(w.usd)}${w.network === 'testnet' ? ' on testnet' : w.network === 'demo' ? ' (demo)' : w.network === 'mixed' ? ' (testnet + mainnet)' : ''}.`,
    )
  return lines.join(' ')
}

function betsAnswer(bets: Bet[]): string {
  if (!bets.length) return 'No bets yet. Say "odds", then "bet 10 dollars on yes".'
  const staked = bets.reduce((s, b) => s + b.usd, 0)
  const value = bets.reduce((s, b) => s + (b.value ?? b.usd), 0)
  const best = [...bets].sort((a, b) => (b.pnl ?? 0) - (a.pnl ?? 0))[0]
  return [
    `${bets.length} paper bet${bets.length > 1 ? 's' : ''}: ${fmtUsd(staked)} staked, worth ${fmtUsd(value)} (${fmtSigned(value - staked)}).`,
    `Best: ${best.side.toUpperCase()} on "${best.question.slice(0, 40)}" ${fmtSigned(best.pnl ?? 0)}.`,
  ].join(' ')
}
