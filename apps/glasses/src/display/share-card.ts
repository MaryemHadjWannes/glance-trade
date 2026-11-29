// The picture posted to Telegram by "share ETH": a G2-style card with the
// position, a 24 h chart with entry / stop / target lines, and the date.
// Drawn on the phone (the Worker has no canvas), sent as PNG.
import type { Network, Position, Quote } from '@hl-glance/shared'
import { chartLevels } from '../core/screens'
import { drawDotText } from './draw'

export type ShareInput = {
  coin: string
  network: Network
  position?: Position
  quote?: Quote
  closes: number[]
  now: number
}

export type ShareCard = { base64: string; caption: string }

const W = 1200
const H = 675
const GREEN = '#3cfa44'
const DIM = 'rgba(60, 250, 68, 0.55)'
const FAINT = 'rgba(60, 250, 68, 0.16)'
const FONT = '"Inter", "Segoe UI", "Helvetica Neue", "DejaVu Sans", Arial, sans-serif'
const NETWORK = { mock: 'DEMO', paper: 'PAPER', testnet: 'TESTNET' } as const

export const fmtPx = (n: number) =>
  n >= 1000
    ? n.toLocaleString('en-US', { maximumFractionDigits: 1 })
    : n.toLocaleString('en-US', { maximumFractionDigits: n >= 10 ? 2 : 4 })
const fmtUsd = (n: number) => `${n < 0 ? '-' : '+'}$${Math.abs(n).toFixed(2)}`
const fmtPct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`

/** "22 Nov 2026 · 21:45 CET" in the phone's time zone. */
export function stamp(now: number): string {
  const d = new Date(now)
  const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })
  return `${date} · ${time}`
}

/** Text that goes with the picture (also readable on its own). */
export function shareCaption(i: ShareInput): string {
  const p = i.position
  const price = p?.mark ?? i.quote?.price ?? 0
  const parts = p
    ? [
        `${i.coin}-PERP ${p.size > 0 ? 'LONG' : 'SHORT'} ${Math.abs(p.size)} @ ${fmtPx(p.entry)}`,
        `mark ${fmtPx(price)}`,
        `PnL ${fmtUsd(p.pnl)} (${fmtPct(p.pnlPct)})`,
        ...(p.sl !== undefined ? [`SL ${fmtPx(p.sl)}`] : []),
        ...(p.tp !== undefined ? [`TP ${fmtPx(p.tp)}`] : []),
      ]
    : [`${i.coin}-PERP ${fmtPx(price)} (${fmtPct(i.quote?.changePct ?? 0)} 24 h)`]
  return `${parts.join(' · ')} · ${NETWORK[i.network].toLowerCase()} · ${stamp(i.now)}`
}

export function renderShareCard(i: ShareInput): ShareCard {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const p = i.position
  const price = p?.mark ?? i.quote?.price ?? 0

  // Background: black with the faint dot grid of the glasses display.
  ctx.fillStyle = '#030603'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = 'rgba(60, 250, 68, 0.05)'
  for (let x = 6; x < W; x += 12) for (let y = 6; y < H; y += 12) ctx.fillRect(x, y, 2, 2)

  // Frame like a G2 card.
  roundRect(ctx, 28, 28, W - 56, H - 56, 26)
  ctx.strokeStyle = DIM
  ctx.lineWidth = 3
  ctx.stroke()

  // Header: product + mode left, date right.
  ctx.fillStyle = GREEN
  ctx.font = `700 26px ${FONT}`
  ctx.fillText('GLANCE TRADE', 64, 86)
  const tag = `  ·  ${NETWORK[i.network]}`
  ctx.fillStyle = DIM
  ctx.fillText(tag, 64 + ctx.measureText('GLANCE TRADE').width, 86)
  ctx.font = `500 24px ${FONT}`
  const when = stamp(i.now)
  ctx.fillText(when, W - 64 - ctx.measureText(when).width, 86)

  // Left column: market, side, big PnL in dot-matrix, stats.
  ctx.fillStyle = GREEN
  ctx.font = `700 44px ${FONT}`
  ctx.fillText(`${i.coin}-PERP`, 64, 160)
  ctx.font = `600 28px ${FONT}`
  ctx.fillStyle = DIM
  ctx.fillText(
    p ? `${p.size > 0 ? 'LONG' : 'SHORT'} ${Math.abs(p.size)}  ·  ${p.leverage}x` : 'NO POSITION · 24H',
    64,
    204,
  )

  ctx.font = `700 22px ${FONT}`
  ctx.fillStyle = DIM
  ctx.fillText(p ? 'UNREALIZED PNL' : 'PRICE', 64, 262)
  ctx.fillStyle = GREEN
  drawDotText(ctx, p ? fmtUsd(p.pnl) : fmtPx(price), { x: 52, y: 276, w: 520, h: 132 }, 16)
  ctx.font = `700 30px ${FONT}`
  const sub = p ? fmtPct(p.pnlPct) : fmtPct(i.quote?.changePct ?? 0)
  ctx.fillText(`${(p ? p.pnl : (i.quote?.changePct ?? 0)) >= 0 ? '▲' : '▼'} ${sub}`, 64, 452)

  const stats: [string, string][] = p
    ? [
        ['ENTRY', fmtPx(p.entry)],
        ['MARK', fmtPx(price)],
        ['STOP', p.sl !== undefined ? fmtPx(p.sl) : '—'],
        ['TARGET', p.tp !== undefined ? fmtPx(p.tp) : '—'],
        ['LIQ', p.liq ? `~${fmtPx(p.liq)}` : '—'],
      ]
    : [
        ['PRICE', fmtPx(price)],
        ['24H', fmtPct(i.quote?.changePct ?? 0)],
      ]
  stats.forEach(([label, value], k) => {
    const x = 64 + (k % 3) * 176
    const y = 520 + Math.floor(k / 3) * 70
    ctx.font = `600 18px ${FONT}`
    ctx.fillStyle = DIM
    ctx.fillText(label, x, y)
    ctx.font = `700 28px ${FONT}`
    ctx.fillStyle = GREEN
    ctx.fillText(value, x, y + 32)
  })

  // Right column: 24 h chart with levels.
  drawChart(ctx, { x: 620, y: 130, w: 516, h: 470 }, i.closes, price, p)

  // Footer.
  ctx.font = `500 20px ${FONT}`
  ctx.fillStyle = DIM
  const foot = 'Shared from Even G2 glasses  ·  24 h, 15 min candles'
  ctx.fillText(foot, W - 64 - ctx.measureText(foot).width, H - 52)

  const base64 = canvas.toDataURL('image/png').split(',')[1]
  return { base64, caption: shareCaption(i) }
}

function drawChart(
  ctx: CanvasRenderingContext2D,
  box: { x: number; y: number; w: number; h: number },
  closes: number[],
  price: number,
  p?: Position,
) {
  roundRect(ctx, box.x, box.y, box.w, box.h, 18)
  ctx.strokeStyle = FAINT
  ctx.lineWidth = 2
  ctx.stroke()
  const pts = closes.length > 1 ? [...closes.slice(0, -1), price] : []
  if (pts.length < 2) {
    ctx.font = `500 22px ${FONT}`
    ctx.fillStyle = DIM
    ctx.fillText('chart unavailable', box.x + 24, box.y + box.h / 2)
    return
  }
  const levels: [string, number][] = p ? chartLevels(p).map(l => [l.label, l.price]) : []
  const all = [...pts, ...levels.map(l => l[1])]
  const min = Math.min(...all)
  const max = Math.max(...all)
  const span = max - min || 1
  const left = box.x + 20
  const right = box.x + box.w - 90
  const top = box.y + 30
  const bottom = box.y + box.h - 30
  const x = (k: number) => left + (k / (pts.length - 1)) * (right - left)
  const y = (v: number) => bottom - ((v - min) / span) * (bottom - top)

  // area dots under the curve
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(x(0), bottom)
  pts.forEach((v, k) => ctx.lineTo(x(k), y(v)))
  ctx.lineTo(x(pts.length - 1), bottom)
  ctx.closePath()
  ctx.clip()
  ctx.fillStyle = FAINT
  for (let gx = left; gx < right; gx += 8)
    for (let gy = top; gy <= bottom; gy += 8) ctx.fillRect(gx, gy, 3, 3)
  ctx.restore()

  // levels
  ctx.font = `700 18px ${FONT}`
  for (const [label, v] of levels) {
    const ly = Math.round(y(v)) + 0.5
    ctx.strokeStyle = label === 'ENTRY' ? DIM : GREEN
    ctx.lineWidth = 2
    ctx.setLineDash(label === 'ENTRY' ? [3, 8] : [14, 8])
    ctx.beginPath()
    ctx.moveTo(left, ly)
    ctx.lineTo(right + 8, ly)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = label === 'ENTRY' ? DIM : GREEN
    ctx.fillText(label, right + 16, ly + 6)
  }

  // price line + last point with a halo
  ctx.beginPath()
  pts.forEach((v, k) => (k ? ctx.lineTo(x(k), y(v)) : ctx.moveTo(x(k), y(v))))
  ctx.strokeStyle = GREEN
  ctx.lineWidth = 4
  ctx.lineJoin = 'round'
  ctx.shadowColor = GREEN
  ctx.shadowBlur = 12
  ctx.stroke()
  ctx.shadowBlur = 0
  const lx = x(pts.length - 1)
  const ly = y(price)
  ctx.beginPath()
  ctx.arc(lx, ly, 14, 0, Math.PI * 2)
  ctx.fillStyle = FAINT
  ctx.fill()
  ctx.beginPath()
  ctx.arc(lx, ly, 7, 0, Math.PI * 2)
  ctx.fillStyle = GREEN
  ctx.fill()

  // 24 h high / low, written next to the points themselves
  ctx.font = `600 18px ${FONT}`
  ctx.fillStyle = DIM
  const hi = pts.indexOf(Math.max(...pts))
  const lo = pts.indexOf(Math.min(...pts))
  const label = (k: number, dy: number) => {
    const t = fmtPx(pts[k])
    const tx = Math.min(Math.max(x(k) - ctx.measureText(t).width / 2, left), right - ctx.measureText(t).width)
    ctx.fillText(t, tx, Math.min(Math.max(y(pts[k]) + dy, top + 4), bottom + 24))
  }
  label(hi, -14)
  label(lo, 28)
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
