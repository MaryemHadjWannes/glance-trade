// Trading words, explained in one or two short sentences: the glasses' Words pages and
// spoken questions ("what is a stop?", "c'est quoi le funding ?", "ما معنى التصفية").

export type Term = {
  id: string
  title: string
  text: string
  /** English words that name it, longest first (French and Arabic are translated before). */
  words: string[]
}

export const GLOSSARY: Term[] = [
  { id: 'long', title: 'Long', text: 'You buy. You gain when the price goes up.', words: ['long', 'buy'] },
  {
    id: 'short',
    title: 'Short',
    text: 'You sell first. You gain when the price goes down.',
    words: ['short', 'sell'],
  },
  {
    id: 'pnl',
    title: 'PnL',
    text: 'Profit and loss. Unrealized while the position is open, realized once it is closed.',
    words: ['pnl', 'p and l', 'profit', 'loss'],
  },
  {
    id: 'roe',
    title: 'ROE',
    text: 'Return on equity: PnL divided by your margin. At 5x, a 2% price move is 10% ROE.',
    words: ['roe', 'return on equity'],
  },
  {
    id: 'leverage',
    title: 'Leverage',
    text: '5x means $100 of margin holds a $500 position. Gains and losses move 5 times faster.',
    words: ['leverage', 'levier'],
  },
  {
    id: 'margin',
    title: 'Margin',
    text: 'Money locked to keep positions open. Available is what is left for new trades.',
    words: ['margin', 'available', 'marge'],
  },
  {
    id: 'stop',
    title: 'Stop (SL)',
    text: 'Stop-loss: closes the position by itself if the price reaches your level. It caps the loss.',
    words: ['stop loss', 'stop', 'sl'],
  },
  {
    id: 'target',
    title: 'Target (TP)',
    text: 'Take-profit: closes the position by itself at your price, to lock in the gain.',
    words: ['take profit', 'target', 'tp'],
  },
  {
    id: 'breakeven',
    title: 'Breakeven',
    text: 'Your entry price. With a stop at breakeven the trade can no longer lose, apart from fees.',
    words: ['breakeven', 'break even'],
  },
  {
    id: 'liq',
    title: 'Liquidation',
    text: 'Price where the exchange closes your position because the margin is used up. Stay far from it.',
    words: ['liquidation', 'liq'],
  },
  {
    id: 'funding',
    title: 'Funding',
    text: 'Hourly payment between longs and shorts that keeps the perp near the real price. Positive: longs pay.',
    words: ['funding'],
  },
  {
    id: 'perp',
    title: 'Perp',
    text: 'Perpetual future: a contract that follows the coin price with no expiry date, like ETH-PERP.',
    words: ['perpetual', 'perp'],
  },
  {
    id: 'entry',
    title: 'Entry · Mark',
    text: 'Entry: your average price. Mark: the fair price now, used for PnL and liquidation.',
    words: ['entry', 'mark'],
  },
  {
    id: 'fees',
    title: 'Fees',
    text: 'Hyperliquid takes 0.045% of each market order. Paper mode charges the same.',
    words: ['fees', 'fee'],
  },
  {
    id: 'oi',
    title: 'Open interest',
    text: 'Value of all open positions in a market. Volume is what traded in the last 24 h.',
    words: ['open interest', 'oi', 'volume'],
  },
  {
    id: 'paper',
    title: 'Paper',
    text: 'Live prices, pretend money. Nothing real is at risk.',
    words: ['paper', 'demo'],
  },
]

/** The term a sentence is about, if any ("what does stop loss mean" → Stop). */
export function findTerm(text: string): Term | undefined {
  const t = text.toLowerCase()
  let best: { term: Term; len: number } | undefined
  for (const term of GLOSSARY)
    for (const w of term.words)
      if (new RegExp(`\\b${w}\\b`).test(t) && (!best || w.length > best.len)) best = { term, len: w.length }
  return best?.term
}
