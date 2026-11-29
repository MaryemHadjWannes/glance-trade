// Market widgets used on several screens: the dot-matrix hero, the card line, chart levels.
import type { AccountState, Position } from '@hl-glance/shared'
import type { ChartLevel, ImageBox } from '../../display/layout'
import { fmtCompact, fmtFundingApr, fmtPct, fmtPrice, fmtSigned } from '../format'
import { HERO, HERO_SHORT, sideLabel, spread, TREND_GLYPH, trendOf } from './common'

/** The market's big number: PnL with a position, price without. */
export function marketHero(
  state: AccountState,
  coin: string,
  opts: { chart?: boolean; closes?: number[]; short?: boolean } = {},
): ImageBox {
  const frame = opts.short ? HERO_SHORT : HERO
  const pos = state.positions.find(p => p.coin === coin)
  const quote = state.market.find(m => m.coin === coin)
  const price = pos?.mark ?? quote?.price ?? 0
  const change = quote?.changePct ?? 0
  if (opts.chart) {
    return {
      kind: 'image',
      id: 4,
      name: 'hero',
      ...frame,
      throttleKey: `chart:${coin}`,
      spec: {
        type: 'chart',
        coin,
        price,
        changePct: change,
        closes: opts.closes ?? [],
        tag: pos ? sideLabel(pos) : '24H',
        levels: pos ? chartLevels(pos) : undefined,
      },
    }
  }
  return {
    kind: 'image',
    id: 4,
    name: 'hero',
    ...frame,
    throttleKey: `hero:${coin}`,
    spec: pos
      ? {
          type: 'dots',
          label: 'UNREALIZED PNL',
          value: fmtSigned(pos.pnl),
          sub: fmtPct(pos.pnlPct),
          trend: pos.pnl >= 0 ? 'up' : 'down',
        }
      : {
          type: 'dots',
          label: 'PRICE · NO POSITION',
          value: fmtPrice(price),
          sub: `${fmtPct(change)} 24h`,
          trend: change >= 0 ? 'up' : 'down',
        },
  }
}

/** "▲ 3,412.5  +2.4%            LONG 0.1 · 5x · +$3.46" */
export function marketLine(state: AccountState, coin: string): string {
  const pos = state.positions.find(p => p.coin === coin)
  const quote = state.market.find(m => m.coin === coin)
  const price = pos?.mark ?? quote?.price ?? 0
  const change = quote?.changePct ?? 0
  const left = `${TREND_GLYPH[trendOf(change)]}  ${fmtPrice(price)}   ${fmtPct(change)}`
  const right = pos ? `${sideLabel(pos)} · ${pos.leverage}x · ${fmtSigned(pos.pnl)}` : 'no position'
  return spread(left, right)
}

/** Entry, stop and target lines. A breakeven stop hides the entry line it sits on. */
export function chartLevels(pos: Position): ChartLevel[] {
  const near = (a: number, b: number) => Math.abs(a - b) < pos.entry * 0.002
  const triggers: ChartLevel[] = [
    ...(pos.sl !== undefined ? [{ label: 'SL' as const, price: pos.sl }] : []),
    ...(pos.tp !== undefined ? [{ label: 'TP' as const, price: pos.tp }] : []),
  ]
  return triggers.some(l => near(l.price, pos.entry))
    ? triggers
    : [{ label: 'ENTRY', price: pos.entry }, ...triggers]
}

/** "SL 3,374  ·  TP 3,600     liq ~2,699", only when a stop or target is set. */
export function riskLine(pos: Position | undefined): string | undefined {
  if (!pos || (pos.sl === undefined && pos.tp === undefined)) return undefined
  // Whole numbers stay whole: "SL 3,374", not "SL 3,374.0".
  const px = (n: number) => (Number.isInteger(n) ? n.toLocaleString('en-US') : fmtPrice(n))
  const left = [pos.sl !== undefined && `SL ${px(pos.sl)}`, pos.tp !== undefined && `TP ${px(pos.tp)}`]
    .filter(Boolean)
    .join('  ·  ')
  return spread(left, pos.liq ? `liq ~${px(Math.round(pos.liq))}` : '')
}

/** Under the chart: what a trader checks next — funding, open interest, volume. */
export function statsLine(state: AccountState, coin: string): string {
  const q = state.market.find(m => m.coin === coin)
  if (q?.funding === undefined) return marketLine(state, coin)
  return spread(
    `Funding ${fmtFundingApr(q.funding)}`,
    `OI ${fmtCompact(q.openInterestUsd ?? 0)} · Vol ${fmtCompact(q.volumeUsd ?? 0)}`,
  )
}
