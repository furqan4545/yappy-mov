// Makes the small textures of the explainer style. node sprites.mjs <out dir>
import { deflateSync, crc32 } from 'node:zlib'
import { writeFileSync } from 'node:fs'
const out = process.argv[2]
let a = 12345
const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]); const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(b) >>> 0); return Buffer.concat([l, b, c]) }
function png(name, w, h, bits, palette, pixel) {
  const row = Math.ceil((w * bits) / 8)
  const raw = Buffer.alloc((row + 1) * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = pixel(x, y)
    const bit = x * bits
    raw[y * (row + 1) + 1 + (bit >> 3)] |= v << (8 - bits - (bit & 7))
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = bits; head[9] = 3
  const file = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', Buffer.from(palette.flatMap(p => p.slice(0, 3)))), chunk('tRNS', Buffer.from(palette.map(p => p[3]))), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
  writeFileSync(`${out}/${name}`, file)
  console.log(name, file.length)
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const dark = [14, 16, 34], lit = [255, 246, 228]
// Sprayed shade, thick in the lower right corner and gone by the upper left.
const spray = (x, y, n) => Math.pow(smooth(0.3, 1.02, (x + y * 1.15) / (n * 2.15)), 1.35)
// Each grain is spread a little over its neighbours: softer to look at, and far lighter once it is video.
const soft = (w, h, chance) => { const g = Array.from({ length: h + 1 }, (_, y) => Array.from({ length: w + 1 }, (_, x) => +(rnd() < chance(x, y)))); return (x, y) => Math.min(3, Math.round(((g[y][x] * 2 + g[y][x + 1] + g[y + 1][x]) / 4) * 3)) }
const four = color => [0, 85, 170, 255].map(a => [...color, a])
png('shade.png', 480, 480, 2, four(dark), soft(480, 480, (x, y) => spray(x, y, 480) * 0.92))
png('light.png', 480, 480, 2, four(lit), soft(480, 480, (x, y) => spray(479 - x, 479 - y, 480) * 0.92))
// The shadow under a thing: 16 steps, broken up so no rings show.
png('contact.png', 384, 96, 4, Array.from({ length: 16 }, (_, k) => [...dark, k * 17]), (x, y) => {
  const r = Math.hypot((x - 191.5) / 192, (y - 47.5) / 48)
  const v = Math.pow(1 - smooth(0, 1, r), 1.15) * 15
  return Math.min(15, Math.max(0, Math.floor(v + (r < 1 ? rnd() : 0))))
})
// The same shade for walls, floors and skies: smooth, one sheet over the whole frame.
png('field.png', 540, 864, 4, Array.from({ length: 16 }, (_, k) => [...dark, k * 17]), (x, y) => Math.min(15, Math.floor(Math.pow(smooth(0.2, 1.1, (x / 540) * 0.45 + (y / 864) * 0.55), 1.15) * 11 + rnd())))
