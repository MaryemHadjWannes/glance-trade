#!/usr/bin/env node
// Generates the 24×24 Even Hub store icon from a 12×12 design grid, and the same design as
// docs/logo.svg (G2 green) for the README.
// Store rules: PNG, each pixel fully transparent or opaque #F4F4F4, lit pixels in 2×2 blocks.
// Each design cell becomes one 2×2 block, so the block rule holds by construction.
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

// A rising trade line with an arrow, above a pair of glasses: "your trades, at a glance".
const DESIGN = [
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

const SIZE = 24
const rgba = Buffer.alloc(SIZE * SIZE * 4)
DESIGN.forEach((row, gy) =>
  [...row].forEach((c, gx) => {
    if (c !== '#') return
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) {
        const i = ((gy * 2 + dy) * SIZE + gx * 2 + dx) * 4
        rgba.set([0xf4, 0xf4, 0xf4, 0xff], i)
      }
  }),
)

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = buf => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // RGBA
const raw = Buffer.concat(
  Array.from({ length: SIZE }, (_, y) =>
    Buffer.concat([Buffer.from([0]), rgba.subarray(y * SIZE * 4, (y + 1) * SIZE * 4)]),
  ),
)
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
])
const out = new URL('../apps/glasses/public/icon.png', import.meta.url)
writeFileSync(out, png)
console.log(`Wrote ${out.pathname} (${png.length} bytes)`)

// Same design, any size: one 2×2 square per lit cell.
const cells = DESIGN.flatMap((row, y) =>
  [...row].flatMap((c, x) => (c === '#' ? [`<rect x="${x * 2}" y="${y * 2}" width="2" height="2"/>`] : [])),
)
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" shape-rendering="crispEdges"><g fill="#3cfa44">${cells.join('')}</g></svg>\n`
const logo = new URL('../docs/logo.svg', import.meta.url)
writeFileSync(logo, svg)
console.log(`Wrote ${logo.pathname}`)
