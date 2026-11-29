// Hyperliquid account, position details, recent fills and the on-chain wallets.
import type { AccountState, Wallet, WalletsResponse } from '@hl-glance/shared'
import type { Layout, TextBox } from '../../display/layout'
import { fmtCompact, fmtFundingApr, fmtPct, fmtPrice, fmtSigned, fmtUsd } from '../format'
import {
  ago,
  card,
  fmtAmount,
  footer,
  header,
  HERO_SHORT,
  MenuAction,
  mi,
  networkLabel,
  sideLabel,
  spread,
  VOICE_LANGUAGES,
  type VoiceLanguage,
} from './common'

/** Trust Wallet and Gram Wallet side by side, read-only. */
export function walletsLayout(w: WalletsResponse | undefined): Layout {
  const lines = (x: Wallet) =>
    x.error
      ? [x.app.toUpperCase(), x.chain, 'Unreachable now']
      : [
          x.app.toUpperCase(),
          x.chain,
          x.address,
          x.assets.map(a => `${fmtAmount(a.amount)} ${a.symbol}`).join('  ·  ') || 'Empty',
          ...(x.usd !== undefined ? [`~${fmtUsd(x.usd, 0)}`] : []),
        ]
  const column = (id: number, name: string, x: number, text: string): TextBox => ({
    ...card(text, { tall: true, id, y: 44 }),
    name,
    x,
    w: 266,
    h: 154,
    padding: 6,
  })
  const [a, b] = w?.wallets ?? []
  const net =
    w?.network === 'demo' ? 'demo data' : w?.network === 'mixed' ? 'testnet + mainnet' : (w?.network ?? '')
  return {
    name: 'wallets',
    boxes: [
      ...header('ON-CHAIN WALLETS', w?.usd !== undefined ? `~${fmtUsd(w.usd, 0)}` : '', 4),
      column(
        3,
        'left',
        16,
        a
          ? lines(a).join('\n')
          : w
            ? 'No wallet set.\nAdd a public address\nin the API settings.'
            : 'Loading…',
      ),
      column(5, 'right', 294, b ? lines(b).join('\n') : ''),
      {
        kind: 'text',
        id: 6,
        name: 'info',
        x: 16,
        y: 200,
        w: 544,
        h: 40,
        padding: 4,
        color: 2,
        content: `Read-only  ·  public addresses${net ? `  ·  ${net}` : ''}`,
      },
      footer('tap: back to account  ·  double-tap: home'),
    ],
    menu: [
      mi(MenuAction.Account, '◆', 'Trading account'),
      mi(MenuAction.Refresh, '◇', 'Refresh'),
      mi(MenuAction.Markets, '←', 'Home'),
    ],
  }
}

/** Everything about one market and your position in it, on one glance: two cards and a market line. */
export function detailsLayout(state: AccountState, coin: string): Layout {
  const p = state.positions.find(x => x.coin === coin)
  const q = state.market.find(m => m.coin === coin)
  const px = (n?: number) => (n === undefined ? '—' : fmtPrice(n))
  const [left, right] = p
    ? [
        [
          `Entry  ${px(p.entry)}`,
          `Size  ${fmtUsd(p.notional ?? Math.abs(p.size) * p.mark, 0)}`,
          `PnL  ${fmtSigned(p.pnl)}`,
          `Funding  ${p.funding === undefined ? '—' : fmtSigned(p.funding)}`,
        ],
        [
          `Mark  ${px(p.mark)}`,
          `Margin  ${fmtUsd(p.margin ?? 0, 0)}`,
          `Liq  ~${px(p.liq)}`,
          `SL ${px(p.sl)} · TP ${px(p.tp)}`,
        ],
      ]
    : [
        [`Price  ${px(q?.price)}`, `24 h  ${fmtPct(q?.changePct ?? 0)}`, `Max  ${q?.maxLeverage ?? '—'}x`],
        [
          `OI  ${fmtCompact(q?.openInterestUsd ?? 0)}`,
          `Vol  ${fmtCompact(q?.volumeUsd ?? 0)}`,
          `Funding  ${q?.funding === undefined ? '—' : fmtPct(q.funding * 24 * 365 * 100)}`,
        ],
      ]
  const column = (id: number, name: string, x: number, lines: string[]): TextBox => ({
    ...card(lines.join('\n'), { tall: true, id, y: 44 }),
    name,
    x,
    w: 266,
    h: 150,
  })
  const marketInfo =
    q?.funding !== undefined
      ? `Funding ${fmtFundingApr(q.funding)}  ·  OI ${fmtCompact(q.openInterestUsd ?? 0)}  ·  24 h ${fmtPct(q.changePct)}`
      : 'No position. Say "long 0.1" to open one.'
  return {
    name: 'details',
    boxes: [
      ...header(
        p ? `${coin}-PERP · ${sideLabel(p)} · ${p.leverage}x` : `${coin}-PERP · MARKET`,
        p ? `ROE ${fmtPct(p.pnlPct)}` : networkLabel(state),
        4,
      ),
      column(3, 'left', 16, left),
      column(5, 'right', 294, right),
      {
        kind: 'text',
        id: 6,
        name: 'info',
        x: 16,
        y: 200,
        w: 544,
        h: 40,
        padding: 4,
        color: 2,
        content: p ? marketInfo : 'No position. Say "long 0.1" to open one.',
      },
      footer('swipe: next market  ·  tap: back'),
    ],
    menu: [
      mi(MenuAction.Markets, '←', 'Back to markets'),
      mi(MenuAction.Fills, '▤', 'Recent fills'),
      mi(MenuAction.Words, '≡', 'Words explained'),
    ],
  }
}

/** The last executions: side, size, price, and realized PnL (or the fee when opening). */
export function fillsLayout(state: AccountState, now: number): Layout {
  const fills = state.fills ?? []
  const lines = fills.slice(0, 5).map(f => {
    const left = `${ago(now - f.at).padEnd(4)} ${f.side === 'buy' ? 'BUY ' : 'SELL'} ${f.size} ${f.coin} @ ${fmtPrice(f.price)}`
    return spread(left, f.closedPnl ? fmtSigned(f.closedPnl) : `fee ${fmtUsd(f.fee)}`, 52)
  })
  return {
    name: 'fills',
    boxes: [
      ...header(
        'RECENT FILLS',
        state.fees !== undefined ? `fees ${fmtUsd(state.fees)}` : `${fills.length}`,
        4,
      ),
      { ...card(lines.length ? lines.join('\n') : 'No fills yet.', { tall: true, y: 46 }), h: 196 },
      footer('tap: back'),
    ],
    menu: [mi(MenuAction.Markets, '←', 'Back to markets')],
  }
}

export function accountLayout(state: AccountState, lang: VoiceLanguage = 'en', focus = false): Layout {
  const lines =
    state.available !== undefined
      ? [
          spread(`Available ${fmtUsd(state.available, 0)}`, `Margin ${fmtUsd(state.marginUsed ?? 0, 0)}`, 52),
          state.realizedPnl !== undefined
            ? spread(`Realized ${fmtSigned(state.realizedPnl)}`, `Fees ${fmtUsd(state.fees ?? 0)}`, 52)
            : spread(`Unrealized ${fmtSigned(state.totalPnl)}`, `${state.positions.length} open`, 52),
        ].join('\n')
      : state.positions.length
        ? state.positions
            .slice(0, 2)
            .map(p => spread(`${p.coin}  ${sideLabel(p)}`, fmtSigned(p.pnl), 52))
            .join('\n')
        : 'No open position'
  return {
    name: 'account',
    boxes: [
      ...header(`HYPERLIQUID ACCOUNT · ${networkLabel(state)}`, `${state.positions.length} open`),
      {
        kind: 'image',
        id: 4,
        name: 'hero',
        ...HERO_SHORT,
        throttleKey: 'account',
        spec: {
          type: 'dots',
          label: 'ACCOUNT VALUE',
          value: fmtUsd(state.accountValue, 0),
          sub: `PnL ${fmtSigned(state.totalPnl)}`,
          trend: state.totalPnl >= 0 ? 'up' : 'down',
        },
      },
      card(lines, { tall: true }),
      footer('tap: back'),
    ],
    menu: [
      mi(MenuAction.Markets, '←', 'Back to markets'),
      mi(MenuAction.Wallets, '◇', 'On-chain wallets'),
      mi(MenuAction.Fills, '▤', 'Recent fills'),
      mi(MenuAction.Language, 'ⓐ', `Voice: ${VOICE_LANGUAGES[lang]}`),
      mi(MenuAction.Focus, focus ? '●' : '○', focus ? 'Focus mode: on' : 'Focus mode: off'),
      mi(MenuAction.Words, '≡', 'Words explained'),
      mi(MenuAction.Refresh, '◇', 'Refresh'),
      mi(MenuAction.ShowHints, '①', 'Gesture guide'),
    ],
  }
}
