// Draws image specs on a canvas. The same pixels go to the glasses (PNG bytes,
// converted to 4-bit greyscale by the SDK) and to the companion preview.
// Black = off on the glasses, so we draw light on black and use greys for hierarchy.
import type { ImageSpec } from './layout'

const FONT = '"Inter", "Segoe UI", "Helvetica Neue", "DejaVu Sans", Arial, sans-serif'
const C = { hi: '#ffffff', mid: '#b0b0b0', lo: '#6a6a6a', faint: '#2c2c2c' }

export type Drawn = { png: Uint8Array; dataUrl: string; previewUrl: string }

const cache = new Map<string, Drawn>()

export async function drawSpec(spec: ImageSpec, w: number, h: number, key: string): Promise<Drawn> {
  const hit = cache.get(`${key}|${w}x${h}`)
  if (hit) return hit
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)
  ctx.textBaseline = 'alphabetic'

  if (spec.type === 'chart') drawChart(ctx, spec, w, h)
  else if (spec.type === 'dots') drawDots(ctx, spec, w, h)
  else if (spec.type === 'wave') drawWave(ctx, spec, w, h)
  else if (spec.type === 'hero') drawHero(ctx, spec, w, h)
  else if (spec.type === 'icon') drawIcon(ctx, spec, w, h)
  else if (spec.type === 'logo') drawLogo(ctx, spec, w, h)
  else if (spec.type === 'gesture') drawGesture(ctx, spec, w, h)
  else if (spec.type === 'clock') drawClock(ctx, spec, w, h)
  else if (spec.type === 'spark') drawSpark(ctx, spec, w, h)
  else drawAction(ctx, spec, w, h)

  const dataUrl = canvas.toDataURL('image/png')
  const bin = atob(dataUrl.split(',')[1])
  const png = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) png[i] = bin.charCodeAt(i)
  // Companion preview: same pixels tinted G2 green.
  const tint = document.createElement('canvas')
  tint.width = w
  tint.height = h
  const t = tint.getContext('2d')!
  t.drawImage(canvas, 0, 0)
  t.globalCompositeOperation = 'multiply'
  t.fillStyle = '#3CFA44'
  t.fillRect(0, 0, w, h)
  const out = { png, dataUrl, previewUrl: tint.toDataURL('image/png') }
  cache.set(`${key}|${w}x${h}`, out)
  if (cache.size > 40) cache.delete(cache.keys().next().value!)
  return out
}

function fmtBig(p: number): string {
  if (p >= 10000) return p.toLocaleString('en-US', { maximumFractionDigits: 0 })
  if (p >= 1000) return p.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return p >= 10 ? p.toFixed(2) : p.toFixed(4)
}

function drawChart(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'chart' }>,
  w: number,
  h: number,
) {
  const pad = 10
  // top row: symbol + tag, change on the right
  ctx.font = `600 13px ${FONT}`
  ctx.fillStyle = C.mid
  ctx.fillText(`${s.coin}-PERP`, pad, 20)
  const symW = ctx.measureText(`${s.coin}-PERP`).width
  ctx.fillStyle = C.lo
  ctx.fillText(`  ·  ${s.tag}`, pad + symW, 20)

  const up = s.changePct >= 0
  const chg = `${up ? '+' : ''}${s.changePct.toFixed(2)}%`
  ctx.font = `700 15px ${FONT}`
  const chgW = ctx.measureText(chg).width
  ctx.fillStyle = C.hi
  ctx.fillText(chg, w - pad - chgW, 20)
  // triangle
  const tx = w - pad - chgW - 14
  ctx.beginPath()
  if (up) {
    ctx.moveTo(tx, 18)
    ctx.lineTo(tx + 9, 18)
    ctx.lineTo(tx + 4.5, 10)
  } else {
    ctx.moveTo(tx, 10)
    ctx.lineTo(tx + 9, 10)
    ctx.lineTo(tx + 4.5, 18)
  }
  ctx.fill()

  // big price
  ctx.font = `700 34px ${FONT}`
  ctx.fillStyle = C.hi
  ctx.fillText(fmtBig(s.price), pad, 58)

  // sparkline
  const pts = s.closes.length > 1 ? [...s.closes.slice(0, -1), s.price] : []
  const top = 70
  const bottom = h - 8
  if (pts.length < 2) {
    ctx.font = `500 12px ${FONT}`
    ctx.fillStyle = C.lo
    ctx.fillText('loading chart…', pad, (top + bottom) / 2)
    return
  }
  // Levels stretch the range so a stop or target is always on screen.
  const levels = s.levels ?? []
  const all = [...pts, ...levels.map(l => l.price)]
  const min = Math.min(...all)
  const max = Math.max(...all)
  const span = max - min || 1
  const labelW = levels.length ? 34 : 0
  const x = (i: number) => pad + (i / (pts.length - 1)) * (w - pad * 2 - 6 - labelW)
  const y = (v: number) => bottom - ((v - min) / span) * (bottom - top)

  // reference line at the first price (24 h ago)
  ctx.strokeStyle = C.lo
  ctx.lineWidth = 1
  ctx.setLineDash([2, 4])
  ctx.beginPath()
  ctx.moveTo(pad, y(pts[0]) + 0.5)
  ctx.lineTo(w - pad, y(pts[0]) + 0.5)
  ctx.stroke()
  ctx.setLineDash([])

  // area: sparse dot grid under the curve (reads better than a flat fill on 16 greys)
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(x(0), bottom)
  pts.forEach((v, i) => ctx.lineTo(x(i), y(v)))
  ctx.lineTo(x(pts.length - 1), bottom)
  ctx.closePath()
  ctx.clip()
  ctx.fillStyle = C.lo
  for (let gx = pad; gx < w - pad; gx += 4)
    for (let gy = top; gy <= bottom; gy += 4) ctx.fillRect(gx, gy, 1, 1)
  ctx.restore()

  // levels: entry dotted, stop and target dashed, label on the right edge
  ctx.font = `700 10px ${FONT}`
  for (const l of levels) {
    const ly = Math.round(y(l.price)) + 0.5
    ctx.strokeStyle = l.label === 'ENTRY' ? C.lo : C.mid
    ctx.lineWidth = 1
    ctx.setLineDash(l.label === 'ENTRY' ? [1, 3] : [6, 3])
    ctx.beginPath()
    ctx.moveTo(pad, ly)
    ctx.lineTo(w - pad - labelW + 2, ly)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = l.label === 'ENTRY' ? C.mid : C.hi
    ctx.fillText(l.label, w - pad - labelW + 6, Math.min(Math.max(ly + 4, top + 8), bottom))
  }

  // line
  ctx.beginPath()
  pts.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))))
  ctx.strokeStyle = C.hi
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  ctx.stroke()

  // last point
  const lx = x(pts.length - 1)
  const ly = y(pts[pts.length - 1])
  ctx.beginPath()
  ctx.arc(lx, ly, 3.5, 0, Math.PI * 2)
  ctx.fillStyle = C.hi
  ctx.fill()
}

function centerText(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number) {
  ctx.fillText(text, cx - ctx.measureText(text).width / 2, y)
}

function drawHero(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'hero' }>,
  w: number,
  _h: number,
) {
  const cx = w / 2
  ctx.fillStyle = C.mid
  ctx.font = `600 14px ${FONT}`
  ctx.letterSpacing = '2px'
  centerText(ctx, s.label, cx, 22)
  ctx.letterSpacing = '0px'

  // biggest size that fits
  let size = 58
  ctx.font = `700 ${size}px ${FONT}`
  while (ctx.measureText(s.value).width > w - 16 && size > 28) {
    size -= 2
    ctx.font = `700 ${size}px ${FONT}`
  }
  ctx.fillStyle = C.hi
  centerText(ctx, s.value, cx, 92)

  ctx.font = `600 19px ${FONT}`
  const subW = ctx.measureText(s.sub).width
  const tri = s.trend ? 16 : 0
  const x0 = cx - (subW + tri) / 2
  if (s.trend) {
    ctx.beginPath()
    if (s.trend === 'up') {
      ctx.moveTo(x0, 126)
      ctx.lineTo(x0 + 10, 126)
      ctx.lineTo(x0 + 5, 117)
    } else {
      ctx.moveTo(x0, 117)
      ctx.lineTo(x0 + 10, 117)
      ctx.lineTo(x0 + 5, 126)
    }
    ctx.fill()
  }
  ctx.fillStyle = C.mid
  ctx.fillText(s.sub, x0 + tri, 128)
}

function drawIcon(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'icon' }>,
  w: number,
  h: number,
) {
  const cx = w / 2
  // Without a label the mark is centred and sized to the box (result screen).
  const cy = s.label ? 58 : h / 2
  const ring = s.label ? 40 : Math.min(40, Math.min(w, h) / 2 - 8)
  ctx.strokeStyle = C.hi
  ctx.fillStyle = C.hi
  ctx.lineWidth = 4
  ctx.lineCap = 'round'

  // outer ring
  ctx.beginPath()
  ctx.arc(cx, cy, ring, 0, Math.PI * 2)
  ctx.strokeStyle = s.icon === 'wait' ? C.faint : C.lo
  ctx.lineWidth = 3
  ctx.stroke()
  ctx.strokeStyle = C.hi
  ctx.lineWidth = 4

  if (s.icon === 'mic') {
    // capsule
    ctx.beginPath()
    ctx.roundRect(cx - 9, cy - 24, 18, 32, 9)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(cx, cy - 2, 17, 0.15 * Math.PI, 0.85 * Math.PI)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(cx, cy + 15)
    ctx.lineTo(cx, cy + 24)
    ctx.stroke()
    // level bars
    const bars = [8, 16, 24, 14, 6]
    bars.forEach((bh, i) => {
      ctx.fillRect(cx + 58 + i * 8, cy - bh / 2, 4, bh)
      ctx.fillRect(cx - 62 - i * 8, cy - bh / 2, 4, bh)
    })
  } else if (s.icon === 'wait') {
    ctx.beginPath()
    ctx.arc(cx, cy, 40, -Math.PI / 2, Math.PI * 0.35)
    ctx.lineWidth = 5
    ctx.stroke()
    ;[-16, 0, 16].forEach((dx, i) => {
      ctx.globalAlpha = 0.4 + i * 0.3
      ctx.beginPath()
      ctx.arc(cx + dx, cy, 4.5, 0, Math.PI * 2)
      ctx.fill()
    })
    ctx.globalAlpha = 1
  } else if (s.icon === 'ok') {
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.moveTo(cx - 18, cy + 1)
    ctx.lineTo(cx - 5, cy + 14)
    ctx.lineTo(cx + 20, cy - 14)
    ctx.stroke()
  } else {
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.moveTo(cx - 14, cy - 14)
    ctx.lineTo(cx + 14, cy + 14)
    ctx.moveTo(cx + 14, cy - 14)
    ctx.lineTo(cx - 14, cy + 14)
    ctx.stroke()
  }

  if (!s.label) return
  ctx.font = `700 15px ${FONT}`
  ctx.fillStyle = C.mid
  ctx.letterSpacing = '3px'
  centerText(ctx, s.label, cx, h - 14)
  ctx.letterSpacing = '0px'
}

function drawAction(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'action' }>,
  w: number,
  _h: number,
) {
  const pad = 12
  // verb pill
  ctx.font = `700 14px ${FONT}`
  ctx.letterSpacing = '2px'
  const vw = ctx.measureText(s.verb).width + 20
  ctx.strokeStyle = C.hi
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(pad, 12, vw, 26, 13)
  ctx.stroke()
  ctx.fillStyle = C.hi
  ctx.fillText(s.verb, pad + 10, 30)
  ctx.letterSpacing = '0px'

  // amount, big
  let size = 40
  ctx.font = `700 ${size}px ${FONT}`
  while (ctx.measureText(s.amount).width > w - pad * 2 && size > 22) {
    size -= 2
    ctx.font = `700 ${size}px ${FONT}`
  }
  ctx.fillText(s.amount, pad, 92)

  ctx.font = `500 14px ${FONT}`
  ctx.fillStyle = C.mid
  ctx.fillText(s.sub, pad, 122)
}

// ---- dashboard: clock and market sparklines ----

function drawClock(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'clock' }>,
  w: number,
  h: number,
) {
  ctx.fillStyle = C.hi
  drawDotText(ctx, s.time, { x: 4, y: 4, w: w - 8, h: h - 8 }, 12)
}

/** Price line over the period, a dotted line where it started, and a dot on the last price. */
function drawSpark(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'spark' }>,
  w: number,
  h: number,
) {
  const pts = s.closes.filter(Number.isFinite)
  const pad = 6
  const color = s.bright ? C.hi : C.lo
  if (!pts.length) return // empty row
  if (pts.length < 2) {
    ctx.strokeStyle = color
    ctx.setLineDash([2, 4])
    ctx.beginPath()
    ctx.moveTo(pad, h / 2)
    ctx.lineTo(w - pad, h / 2)
    ctx.stroke()
    ctx.setLineDash([])
    return
  }
  const lo = Math.min(...pts)
  const hi = Math.max(...pts)
  const span = hi - lo || 1
  const x = (i: number) => pad + (i / (pts.length - 1)) * (w - pad * 2 - 6)
  const y = (v: number) => pad + (1 - (v - lo) / span) * (h - pad * 2)
  // Where the period started: above it is up, below it is down.
  ctx.strokeStyle = C.faint
  ctx.lineWidth = 1
  ctx.setLineDash([2, 3])
  ctx.beginPath()
  ctx.moveTo(pad, y(pts[0]))
  ctx.lineTo(w - pad, y(pts[0]))
  ctx.stroke()
  ctx.setLineDash([])
  ctx.strokeStyle = color
  ctx.lineWidth = s.bright ? 2.5 : 1.5
  ctx.lineJoin = 'round'
  ctx.beginPath()
  pts.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))))
  ctx.stroke()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x(pts.length - 1), y(pts.at(-1)!), s.bright ? 3.5 : 2.5, 0, Math.PI * 2)
  ctx.fill()
}

// ---- dot-matrix digits ----

/** 5×7 glyphs (narrower for punctuation), one string per row, "1" = lit dot. */
const GLYPHS: Record<string, string[]> = {
  '0': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  $: ['00100', '01111', '10100', '01110', '00101', '11110', '00100'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  '.': ['0', '0', '0', '0', '0', '0', '1'],
  ',': ['00', '00', '00', '00', '01', '01', '10'],
  ':': ['0', '0', '1', '0', '1', '0', '0'],
  ' ': ['000', '000', '000', '000', '000', '000', '000'],
}

/** Glyph columns for a string; unknown characters are skipped. */
function dotColumns(text: string): string[][] {
  return [...text.replace(/−/g, '-')].map(ch => GLYPHS[ch]).filter((g): g is string[] => !!g)
}

/** Draws text as dot-matrix digits centred in the box; returns the dot cell size used. */
export function drawDotText(
  ctx: CanvasRenderingContext2D,
  text: string,
  box: { x: number; y: number; w: number; h: number },
  maxCell = 9,
): number {
  const glyphs = dotColumns(text)
  if (!glyphs.length) return 0
  const cols = glyphs.reduce((n, g) => n + g[0].length, 0) + glyphs.length - 1
  const cell = Math.max(2, Math.min(maxCell, Math.floor(box.w / cols), Math.floor(box.h / 7)))
  const r = cell * 0.4
  let x = box.x + (box.w - cols * cell) / 2
  const y = box.y + (box.h - 7 * cell) / 2
  for (const g of glyphs) {
    g.forEach((row, ry) =>
      [...row].forEach((bit, rx) => {
        if (bit !== '1') return
        ctx.beginPath()
        ctx.arc(x + rx * cell + cell / 2, y + ry * cell + cell / 2, r, 0, Math.PI * 2)
        ctx.fill()
      }),
    )
    x += (g[0].length + 1) * cell
  }
  return cell
}

function drawDots(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'dots' }>,
  w: number,
  h: number,
) {
  const cx = w / 2
  ctx.fillStyle = C.mid
  ctx.font = `600 13px ${FONT}`
  ctx.letterSpacing = '2px'
  centerText(ctx, s.label, cx, 16)
  ctx.letterSpacing = '0px'

  ctx.fillStyle = C.hi
  const bottom = s.sub ? h - 28 : h - 6
  drawDotText(ctx, s.value, { x: 6, y: 24, w: w - 12, h: bottom - 24 })

  if (!s.sub) return
  ctx.font = `600 16px ${FONT}`
  const subW = ctx.measureText(s.sub).width
  const tri = s.trend ? 15 : 0
  const x0 = cx - (subW + tri) / 2
  const base = h - 8
  ctx.fillStyle = C.hi
  if (s.trend === 'up') {
    ctx.beginPath()
    ctx.moveTo(x0, base - 2)
    ctx.lineTo(x0 + 10, base - 2)
    ctx.lineTo(x0 + 5, base - 11)
    ctx.fill()
  } else if (s.trend === 'down') {
    ctx.beginPath()
    ctx.moveTo(x0, base - 11)
    ctx.lineTo(x0 + 10, base - 11)
    ctx.lineTo(x0 + 5, base - 2)
    ctx.fill()
  }
  ctx.fillStyle = C.mid
  ctx.fillText(s.sub, x0 + tri, base)
}

/** Listening bars, Even AI style. The seed varies the pattern between frames. */
function drawWave(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'wave' }>,
  w: number,
  h: number,
) {
  const bars = Math.floor(w / 8)
  ctx.fillStyle = C.hi
  for (let i = 0; i < bars; i++) {
    const v = Math.abs(Math.sin(i * 1.7 + s.seed * 0.9) * Math.cos(i * 0.45 + s.seed))
    const bh = Math.max(4, Math.round(v * (h - 6)))
    ctx.beginPath()
    ctx.roundRect(i * 8 + 2, (h - bh) / 2, 4, bh, 2)
    ctx.fill()
  }
}

/** The app icon's design (scripts/make-icon.mjs): a rising trade line above a pair of glasses. */
const ICON = [
  '.........###',
  '..........##',
  '.........#.#',
  '..#.....#...',
  '.#.#...#....',
  '#...#.#.....',
  '.....#......',
  '.###....###.',
  '#...####...#',
  '#...#..#...#',
  '#...#..#...#',
  '.###....###.',
]

function drawLogo(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'logo' }>,
  w: number,
  h: number,
) {
  // The app icon in dots, like the G2 dot-matrix numbers, with the name under it.
  const cell = Math.floor((h - 30) / ICON.length)
  const x0 = (w - ICON[0]!.length * cell) / 2
  const y0 = 2
  ctx.fillStyle = C.hi
  ICON.forEach((row, r) =>
    [...row].forEach((c, col) => {
      if (c !== '#') return
      ctx.beginPath()
      ctx.arc(x0 + col * cell + cell / 2, y0 + r * cell + cell / 2, cell * 0.42, 0, Math.PI * 2)
      ctx.fill()
    }),
  )
  ctx.font = `700 13px ${FONT}`
  centerText(ctx, s.label, w / 2, h - 10)
}

/** The temple touchpad as a long rounded bar, with the gesture drawn on it. */
function drawGesture(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'gesture' }>,
  w: number,
  h: number,
) {
  const cx = w / 2
  const cy = h / 2
  const padW = 200
  const padH = 44
  // touchpad
  ctx.strokeStyle = C.lo
  ctx.lineWidth = 2
  // Rounded bar drawn by hand (older WebViews lack CanvasRenderingContext2D.roundRect).
  const r = padH / 2
  ctx.beginPath()
  ctx.moveTo(cx - padW / 2 + r, cy - r)
  ctx.lineTo(cx + padW / 2 - r, cy - r)
  ctx.arc(cx + padW / 2 - r, cy, r, -Math.PI / 2, Math.PI / 2)
  ctx.lineTo(cx - padW / 2 + r, cy + r)
  ctx.arc(cx - padW / 2 + r, cy, r, Math.PI / 2, (3 * Math.PI) / 2)
  ctx.stroke()
  // dotted texture inside the pad
  ctx.fillStyle = C.faint
  for (let x = cx - padW / 2 + 16; x < cx + padW / 2 - 12; x += 8)
    for (let y = cy - padH / 2 + 10; y < cy + padH / 2 - 6; y += 8) ctx.fillRect(x, y, 2, 2)

  const finger = (x: number, r = 9) => {
    ctx.fillStyle = C.hi
    ctx.beginPath()
    ctx.arc(x, cy, r, 0, Math.PI * 2)
    ctx.fill()
  }
  const ripple = (x: number, radii: number[]) => {
    ctx.strokeStyle = C.mid
    ctx.lineWidth = 2
    for (const r of radii) {
      ctx.beginPath()
      ctx.arc(x, cy, r, 0, Math.PI * 2)
      ctx.stroke()
    }
  }
  const chevron = (x: number, dir: 1 | -1) => {
    ctx.strokeStyle = C.hi
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(x - 7 * dir, cy - 9)
    ctx.lineTo(x, cy)
    ctx.lineTo(x - 7 * dir, cy + 9)
    ctx.stroke()
  }

  if (s.gesture === 'tap') {
    ripple(cx, [17, 27])
    finger(cx)
  } else if (s.gesture === 'double') {
    ripple(cx - 22, [16])
    ripple(cx + 22, [16])
    finger(cx - 22, 7)
    finger(cx + 22, 7)
  } else if (s.gesture === 'swipe') {
    // motion trail from left to right, finger at the end, arrows both ways
    ctx.fillStyle = C.lo
    for (let i = 0; i < 5; i++) {
      ctx.beginPath()
      ctx.arc(cx - 40 + i * 12, cy, 2 + i * 0.8, 0, Math.PI * 2)
      ctx.fill()
    }
    finger(cx + 30)
    chevron(cx - padW / 2 - 18, -1)
    chevron(cx + padW / 2 + 18, 1)
  } else {
    // menu: tap then hold, drawn as a finger inside a progress ring
    ctx.strokeStyle = C.lo
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(cx, cy, 22, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = C.hi
    ctx.beginPath()
    ctx.arc(cx, cy, 22, -Math.PI / 2, Math.PI)
    ctx.stroke()
    finger(cx)
  }
}
