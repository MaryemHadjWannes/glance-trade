// Number formatting for the glasses and the companion page.

export function fmtUsd(n: number, decimals = 2): string {
  const a = Math.abs(n)
  const s = a >= 1000 ? a.toLocaleString('en-US', { maximumFractionDigits: 0 }) : a.toFixed(decimals)
  return `${n < 0 ? '-' : ''}$${s}`
}

/** "+$3.20", "-$1.05"; anything that rounds to zero is "+$0.00", never "-$0.00". */
export const fmtSigned = (n: number): string =>
  `${n >= 0 || Math.abs(n) < 0.005 ? '+' : '-'}${fmtUsd(Math.abs(n))}`

export const fmtPct = (n: number): string => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`

export function fmtPrice(p: number): string {
  if (p >= 10_000) return p.toLocaleString('en-US', { maximumFractionDigits: 0 })
  if (p >= 1_000) return p.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return p >= 10 ? p.toFixed(2) : p.toFixed(4)
}

/** $1.9B · $620M · $48K: big amounts at a glance. */
export function fmtCompact(n: number): string {
  const a = Math.abs(n)
  const [v, unit] =
    a >= 1e9 ? [a / 1e9, 'B'] : a >= 1e6 ? [a / 1e6, 'M'] : a >= 1e3 ? [a / 1e3, 'K'] : [a, '']
  return `${n < 0 ? '-' : ''}$${v >= 100 || !unit ? v.toFixed(0) : v.toFixed(1)}${unit}`
}

/** Hourly funding rate as a yearly percentage: 0.0000125/h → "+11.0% APR". */
export const fmtFundingApr = (hourly: number): string => `${fmtPct(hourly * 24 * 365 * 100)} APR`
