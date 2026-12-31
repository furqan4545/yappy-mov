// Makes the copies of the real things for the cartoon. See dress.ts. The cartoon is flat colour and thick ink, so a face and a photo
// become a few flat tones with ink where it is darkest, a head is cut out along its edge when that comes out clean, a logo gets the
// line its sticker is cut along, and a clip becomes a sheet of drawings, fifteen a second like everything else that moves here.
// Pages and logos keep every dot and colour. What is measured goes next to `look`, in `cartoon`: kit/lib/cartoon.js reads it.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ffmpeg, probe } from '../../exec.ts'
import { openChrome, type Chrome, type Tab } from './chrome.ts'
import type { Dress } from './dress.ts'
import type { RealState } from './types.ts'

/** What the kit needs to know besides the picture. */
export interface CartoonFacts {
  /** The edge of a logo or a head, as an SVG path in the dots of the state (w x h). */
  edge?: string
  /** Something was typed since the state before: the line of letters, where each letter ends, how many were there already, and an empty bit of the field. */
  typed?: { y: number; h: number; stops: number[]; had: number; empty: number }
  /** A clip as sheets of small pictures: how many a second, how many there are, how they lie on a sheet, how big one is. */
  sheets?: { files: string[]; fps: number; count: number; across: number; down: number; w: number; h: number }
}
export type CartoonState = RealState & { cartoon?: CartoonFacts }

// Pictures as numbers

export interface Dots { w: number; h: number; px: Uint8Array }

/** Reads a picture as red, green, blue, see-through, at this size. */
export async function readDots(dir: string, file: string, w: number, h: number, signal?: AbortSignal): Promise<Dots> {
  const raw = join(dir, 'dots.raw')
  await ffmpeg(['-i', file, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=lanczos`, '-f', 'rawvideo', '-pix_fmt', 'rgba', raw], { signal, timeoutMs: 20_000 })
  return { w, h, px: new Uint8Array(readFileSync(raw)) }
}

export async function saveDots(dir: string, d: Dots, file: string, signal?: AbortSignal): Promise<void> {
  const raw = join(dir, 'out.raw')
  writeFileSync(raw, d.px)
  await ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${d.w}x${d.h}`, '-i', raw, '-frames:v', '1', ...(/\.jpg$/.test(file) ? ['-pix_fmt', 'yuvj444p', '-q:v', '2'] : []), file], { signal, timeoutMs: 20_000 })
}

/** A soft blur, three times a box, across and down. */
export function blur(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  let a = src
  for (let pass = 0; pass < 3; pass++) {
    for (const [n, m, step, line] of [[w, h, 1, w], [h, w, w, 1]] as const) {
      const out = new Float32Array(a.length)
      const r = Math.max(0, Math.min(Math.round(radius), n - 1))
      for (let j = 0; j < m; j++) {
        const at = j * line
        let sum = 0
        for (let i = -r; i <= r; i++) sum += a[at + Math.min(n - 1, Math.max(0, i)) * step]!
        for (let i = 0; i < n; i++) {
          out[at + i * step] = sum / (2 * r + 1)
          sum += a[at + Math.min(n - 1, i + r + 1) * step]! - a[at + Math.max(0, i - r) * step]!
        }
      }
      a = out
    }
  }
  return a
}

/** Paints over small unevenness and keeps edges sharp: every dot takes the mean of the calmest of the four squares it is a corner of. */
export function calm(d: Dots, r: number): Dots {
  const { w, h, px } = d
  const W = w + 1
  const sums = Array.from({ length: 5 }, () => new Float64Array(W * (h + 1)))
  const [R, G, B, L, Q] = sums as [Float64Array, Float64Array, Float64Array, Float64Array, Float64Array]
  for (let y = 0; y < h; y++) {
    const row = [0, 0, 0, 0, 0]
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const c = [px[i]!, px[i + 1]!, px[i + 2]!]
      const l = 0.3 * c[0]! + 0.59 * c[1]! + 0.11 * c[2]!
      const v = [c[0]!, c[1]!, c[2]!, l, l * l]
      const k = (y + 1) * W + x + 1
      for (let q = 0; q < 5; q++) sums[q]![k] = sums[q]![k - W]! + (row[q] = row[q]! + v[q]!)
    }
  }
  const out = new Uint8Array(px.length)
  const box = (s: Float64Array, x0: number, y0: number, x1: number, y1: number) => s[y1 * W + x1]! - s[y0 * W + x1]! - s[y1 * W + x0]! + s[y0 * W + x0]!
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      let least = Infinity
      for (const [dx, dy] of [[-1, -1], [0, -1], [-1, 0], [0, 0]] as const) {
        const x0 = Math.max(0, x + dx * r), y0 = Math.max(0, y + dy * r), x1 = Math.min(w, x + dx * r + r + 1), y1 = Math.min(h, y + dy * r + r + 1)
        const n = (x1 - x0) * (y1 - y0)
        const m = box(L, x0, y0, x1, y1) / n
        const v = box(Q, x0, y0, x1, y1) / n - m * m
        if (v < least) {
          least = v
          out[i] = box(R, x0, y0, x1, y1) / n
          out[i + 1] = box(G, x0, y0, x1, y1) / n
          out[i + 2] = box(B, x0, y0, x1, y1) / n
        }
      }
      out[i + 3] = px[i + 3]!
    }
  return { w, h, px: out }
}

const light = (px: Uint8Array): Float32Array => Float32Array.from({ length: px.length / 4 }, (_, i) => (0.3 * px[i * 4]! + 0.59 * px[i * 4 + 1]! + 0.11 * px[i * 4 + 2]!) / 255)

/** The few tones that fit this picture best, from dark to light. */
export function tones(l: Float32Array, count: number, only?: (i: number) => boolean): number[] {
  const hist = new Float64Array(256)
  for (let i = 0; i < l.length; i++) if (!only || only(i)) hist[Math.min(255, Math.max(0, Math.round(l[i]! * 255)))]!++
  let c = Array.from({ length: count }, (_, k) => (k + 0.5) / count)
  for (let turn = 0; turn < 24; turn++) {
    const sum = new Float64Array(count), n = new Float64Array(count)
    for (let v = 0; v < 256; v++) {
      let best = 0
      for (let k = 1; k < count; k++) if (Math.abs(c[k]! - v / 255) < Math.abs(c[best]! - v / 255)) best = k
      sum[best]! += (hist[v]! * v) / 255
      n[best]! += hist[v]!
    }
    c = c.map((x, k) => (n[k] ? sum[k]! / n[k]! : x))
  }
  return c.sort((a, b) => a - b)
}

const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a || 1e-6)))
  return t * t * (3 - 2 * t)
}

/** Takes away everything that hangs together in fewer dots than this. */
export function noSpecks(on: Float32Array, w: number, h: number, least: number): void {
  const seen = new Uint8Array(on.length)
  const stack: number[] = [], all: number[] = []
  for (let i = 0; i < on.length; i++) {
    if (seen[i] || on[i]! < 0.35) continue
    all.length = 0
    stack.push(i)
    seen[i] = 1
    while (stack.length) {
      const k = stack.pop()!
      all.push(k)
      const x = k % w
      for (const q of [x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1, k - w, k + w]) if (q >= 0 && q < on.length && !seen[q] && on[q]! >= 0.35) (seen[q] = 1), stack.push(q)
    }
    if (all.length < least) for (const k of all) on[k] = 0
  }
  // The soft rim of what is gone goes too.
  const kept = Uint8Array.from(on, v => (v >= 0.35 ? 1 : 0))
  for (let i = 0; i < on.length; i++) if (!kept[i] && on[i]! && !(kept[i - 1] || kept[i + 1] || kept[i - w] || kept[i + w] || kept[i - w - 1] || kept[i + w + 1] || kept[i - w + 1] || kept[i + w - 1])) on[i] = 0
}

/**
 * A photo in flat tones, with ink where the picture itself draws a dark line. How light a dot is comes from soft shapes, so that the
 * edge between two tones is one smooth curve; its colour comes from bigger calm patches, so that a cheek is one colour.
 */
export function flatten(d: Dots, o: { tones: number; ink: [number, number, number]; line?: number; colour?: number; round?: number; lift?: boolean; only?: (i: number) => boolean }): Dots {
  const { w, h } = d
  const size = Math.sqrt(w * h)
  const patch = calm(calm(d, Math.max(2, Math.round(size / 260))), Math.max(2, Math.round(size / 80)))
  const shape = calm(d, Math.max(2, Math.round(size / 230)))
  let l = blur(light(shape.px), w, h, Math.max(1, (o.round ?? 1) * size / 480))
  const g = light(d.px)
  if (o.lift) {
    // A dim face is lit like everybody else in the film.
    const seen = Float32Array.from(l.filter((_, i) => !o.only || o.only(i))).sort()
    const low = seen[Math.floor(seen.length * 0.02)]!, high = seen[Math.floor(seen.length * 0.98)]!
    const k = Math.min(1.5, 0.84 / Math.max(0.2, high - low * 0.6))
    l = l.map(v => Math.min(1, Math.max(0, (v - low * 0.6) * k)))
  }
  const t = tones(l, o.tones, o.only)
  // Dark lines: darker than what lies a little further around.
  const s = Math.max(1, size / 560)
  const near = blur(g, w, h, s), far = blur(g, w, h, s * 3)
  const line = g.map((_, i) => step(0.022, 0.05, far[i]! - near[i]!) * step(0.6, 0.42, near[i]!))
  noSpecks(line, w, h, (size / 60) ** 2)
  const out = new Uint8Array(d.px.length)
  const rich = o.colour ?? 1.1
  for (let i = 0; i < l.length; i++) {
    let v = t[0]!
    for (let k = 1; k < t.length; k++) {
      const mid = (t[k - 1]! + t[k]!) / 2
      v += (t[k]! - t[k - 1]!) * step(mid - 0.009, mid + 0.009, l[i]!)
    }
    const p = i * 4
    const y = 0.3 * patch.px[p]! + 0.59 * patch.px[p + 1]! + 0.11 * patch.px[p + 2]!
    // More light on it makes a colour richer, not paler.
    const k = rich * Math.min(1.6, Math.max(0.75, (v * 255) / Math.max(12, y)))
    for (let c = 0; c < 3; c++) {
      const flat = v * 255 + (patch.px[p + c]! - y) * k
      out[p + c] = Math.min(255, Math.max(0, flat + (o.ink[c]! - flat) * line[i]! * (o.line ?? 1)))
    }
    out[p + 3] = d.px[p + 3]!
  }
  return { w, h, px: out }
}

// Cutting out a head

/** Colours the way the eye measures distance between them: L, a, b. */
function lab(px: Uint8Array): Float32Array {
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const lin = Float32Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  const out = new Float32Array((px.length / 4) * 3)
  for (let i = 0, o = 0; i < px.length; i += 4, o += 3) {
    const r = lin[px[i]!]!, g = lin[px[i + 1]!]!, b = lin[px[i + 2]!]!
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089)
    out[o] = 116 * y - 16
    out[o + 1] = 500 * (x - y)
    out[o + 2] = 200 * (y - z)
  }
  return out
}

/** The colours of one side, as a few clouds. Answers how likely a colour is. */
function clouds(c: Float32Array, list: number[], count: number): (i: number) => number {
  const mean = Array.from({ length: count }, (_, k) => [0, 1, 2].map(q => c[list[Math.floor(((k + 0.5) / count) * list.length)]! * 3 + q]!))
  const spread = mean.map(() => [1, 1, 1]), share = mean.map(() => 0)
  const skip = Math.max(1, Math.floor(list.length / 4000))
  for (let turn = 0; turn < 8; turn++) {
    const sum = mean.map(() => [0, 0, 0, 0, 0, 0, 0])
    for (let j = 0; j < list.length; j += skip) {
      const i = list[j]! * 3
      let best = 0, least = Infinity
      for (let k = 0; k < count; k++) {
        const m = mean[k]!, far = (c[i]! - m[0]!) ** 2 + (c[i + 1]! - m[1]!) ** 2 + (c[i + 2]! - m[2]!) ** 2
        if (far < least) (least = far), (best = k)
      }
      const s = sum[best]!
      s[6]!++
      for (let q = 0; q < 3; q++) (s[q]! += c[i + q]!), (s[q + 3]! += c[i + q]! ** 2)
    }
    const all = sum.reduce((a, s) => a + s[6]!, 0)
    sum.forEach((s, k) => {
      share[k] = s[6]! / all
      if (s[6]) for (let q = 0; q < 3; q++) (mean[k]![q] = s[q]! / s[6]!), (spread[k]![q] = Math.max(5, s[q + 3]! / s[6]! - (s[q]! / s[6]!) ** 2))
    })
  }
  return i => {
    let p = 1e-9
    for (let k = 0; k < count; k++) {
      const m = mean[k]!, v = spread[k]!
      p += (share[k]! / Math.sqrt(v[0]! * v[1]! * v[2]!)) * Math.exp(-0.5 * ((c[i * 3]! - m[0]!) ** 2 / v[0]! + (c[i * 3 + 1]! - m[1]!) ** 2 / v[1]! + (c[i * 3 + 2]! - m[2]!) ** 2 / v[2]!))
    }
    return p
  }
}

export interface CutOut {
  /** 1 inside, 0 outside, in between at the edge. */
  on: Float32Array
  /** How sure it is, 0 to 1: how much of the edge lies on an edge that is really in the picture, and whether it looks like head and shoulders. */
  sure: number
}

/** Where the face is: brand.ts puts it in the middle, a bit above the centre, so its skin is known, and what looks like it around there is the rest. */
function faceAt(c: Float32Array, w: number, h: number): { x: number; top: number; wide: number } {
  const mid = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1]!
  const core: number[] = []
  for (let y = Math.round(h * 0.3); y < h * 0.5; y++) for (let x = Math.round(w * 0.42); x < w * 0.58; x++) core.push(y * w + x)
  const skin = [0, 1, 2].map(q => mid(core.map(i => c[i * 3 + q]!)))
  const like = (i: number) => Math.abs(c[i * 3]! - skin[0]!) < 34 && Math.hypot(c[i * 3 + 1]! - skin[1]!, c[i * 3 + 2]! - skin[2]!) < 17
  const rows: { y: number; from: number; to: number }[] = []
  for (let y = 0; y < h * 0.62; y++) {
    let n = 0, from = w, to = 0
    for (let x = Math.round(w * 0.1); x < w * 0.9; x++) if (like(y * w + x)) n++, (from = Math.min(from, x)), (to = Math.max(to, x))
    // Eyes, brows and glasses break a row of skin, so only most of it has to be there.
    if (n > w * 0.1 && n > (to - from) * 0.45) rows.push({ y, from, to })
  }
  const inFace = rows.filter(r => r.y > h * 0.25 && r.y < h * 0.52)
  if (inFace.length < h * 0.08) return { x: w / 2, top: h * 0.2, wide: w * 0.36 }
  const widths = inFace.map(r => r.to - r.from).sort((p, q) => p - q)
  const wide = Math.min(w * 0.75, Math.max(w * 0.2, widths[Math.floor(widths.length * 0.8)]!))
  const x = mid(inFace.map(r => (r.from + r.to) / 2))
  // Up from the middle as long as there is skin.
  let top = Math.round(h * 0.38)
  for (let gap = 0; top > 0 && gap < h * 0.03; top--) gap = rows.some(r => r.y === top && r.to - r.from > wide * 0.35) ? 0 : gap + 1
  return { x, top: Math.max(top, h * 0.38 - wide * 0.75), wide }
}

/**
 * Finds the person in a portrait: head in the middle, a bit above the centre, shoulders below (that is how brand.ts crops them). The two
 * sides pull at every dot by its colour and its place, and neighbours that look alike hold together, until everything is still.
 */
export function person(d: Dots): CutOut {
  const { w, h } = d
  const c = lab(calm(d, 2).px)
  const n = w * h
  const f = faceAt(c, w, h)
  // Where somebody is when their face is there. 1 is certain, 0 can't be.
  const place = new Float32Array(n)
  const sure = new Int8Array(n)
  const chin = f.top + 1.18 * f.wide
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = (x - f.x) / f.wide, v = (y - f.top) / f.wide
      // An egg: round on top with room for hair or a hat, narrow at the chin.
      const head = Math.hypot(u / (v < 0.45 ? 0.66 : 0.66 - 0.2 * step(0.45, 1.2, v)), (v - 0.38) / (v < 0.38 ? 0.98 : 0.86))
      const below = (y - chin) / f.wide
      const body = below > -0.25 ? Math.abs(u) / (0.3 + 1.05 * step(-0.05, 0.75, below)) : 9
      const near = Math.min(head, body)
      place[y * w + x] = 0.05 + 0.9 * step(1.3, 0.72, near)
      if ((Math.abs(u) < 0.26 && v > 0.12 && v < 1) || (below > 0.5 && Math.abs(u) < 0.2)) sure[y * w + x] = 1
      else if (near > 1.9 && below < 0.1) sure[y * w + x] = -1
    }
  // Neighbours: right and down.
  let mean = 0
  const apart = (i: number, j: number) => (c[i * 3]! - c[j * 3]!) ** 2 + (c[i * 3 + 1]! - c[j * 3 + 1]!) ** 2 + (c[i * 3 + 2]! - c[j * 3 + 2]!) ** 2
  for (let i = 0; i < n - w - 1; i++) mean += apart(i, i + 1) + apart(i, i + w)
  const beta = 1 / Math.max(2, mean / n)
  const right = new Float32Array(n), down = new Float32Array(n)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (x < w - 1) right[i] = 0.004 + Math.exp(-beta * apart(i, i + 1))
      if (y < h - 1) down[i] = 0.004 + Math.exp(-beta * apart(i, i + w))
    }
  // Hair as dark as the wall behind it: first what lies where a head is counts for much, then less and less, until the line lies on real edges.
  let best: CutOut | null = null
  for (const trust of [1.1, 0.9, 0.75, 0.6, 0.45]) {
    const on = Float32Array.from(place)
    for (let turn = 0; turn < 5; turn++) {
      const inside: number[] = [], outside: number[] = []
      for (let i = 0; i < n; i++) (sure[i]! > 0 || (sure[i] === 0 && on[i]! > 0.5) ? inside : outside).push(i)
      if (inside.length < 50 || outside.length < 50) break
      const a = clouds(c, inside, 7), b = clouds(c, outside, 7)
      const pull = new Float32Array(n), to = new Float32Array(n)
      for (let i = 0; i < n; i++) {
        if (sure[i]) (pull[i] = 5), (to[i] = sure[i]! > 0 ? 1 : 0)
        else {
          const odds = Math.log(a(i) / b(i)) * 0.7 + Math.log(place[i]! / (1 - place[i]!)) * Math.max(trust, 1 - turn * 0.2)
          to[i] = 1 / (1 + Math.exp(-Math.min(9, Math.max(-9, odds))))
          pull[i] = 0.05 * Math.min(1, Math.abs(odds) / 2)
        }
      }
      // Everybody goes to the middle of what pulls at them, again and again, a bit further each time so that it is soon over.
      for (let round = 0; round < 160; round++)
        for (const odd of [0, 1])
          for (let y = 0; y < h; y++)
            for (let x = (y + odd) % 2; x < w; x += 2) {
              const i = y * w + x
              let sum = pull[i]! * to[i]!, all = pull[i]!
              if (x > 0) (sum += right[i - 1]! * on[i - 1]!), (all += right[i - 1]!)
              if (x < w - 1) (sum += right[i]! * on[i + 1]!), (all += right[i]!)
              if (y > 0) (sum += down[i - w]! * on[i - w]!), (all += down[i - w]!)
              if (y < h - 1) (sum += down[i]! * on[i + w]!), (all += down[i]!)
              on[i] = Math.min(1, Math.max(0, on[i]! + 1.85 * (sum / all - on[i]!)))
            }
    }
    const done = tidy(on, w, h, f.wide)
    const good = rate(done, c, w, h)
    if (!best || good > best.sure) best = { on: done, sure: good }
    if (good > 0.9) break
  }
  return best!
}

type Mask = { on: Uint8Array; w: number; h: number }

/** Everything that can be reached from these dots without leaving the free ones. */
function flood(w: number, h: number, free: (i: number) => boolean, from: number[]): Uint8Array {
  const seen = new Uint8Array(w * h)
  const stack = from.filter(i => free(i))
  for (const i of stack) seen[i] = 1
  while (stack.length) {
    const i = stack.pop()!, x = i % w
    for (const q of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (q >= 0 && q < w * h && !seen[q] && free(q)) (seen[q] = 1), stack.push(q)
  }
  return seen
}

/** Makes what has this value bigger by r, round, so that corners stay soft. */
function grow({ on, w, h }: Mask, r: number, v: 0 | 1): Mask {
  const out = on.slice(), reach: number[] = []
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) reach.push(dx, dy)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (on[i] !== v || (x > 0 && x < w - 1 && y > 0 && y < h - 1 && on[i - 1] === v && on[i + 1] === v && on[i - w] === v && on[i + w] === v)) continue
      for (let k = 0; k < reach.length; k += 2) {
        const a = x + reach[k]!, b = y + reach[k + 1]!
        if (a >= 0 && a < w && b >= 0 && b < h) out[b * w + a] = v
      }
    }
  return { on: out, w, h }
}

/** What is inside the outermost line: no holes. */
const filled = (m: Mask): Uint8Array => {
  const { w, h, on } = m
  const rim = [...Array.from({ length: w }, (_, x) => [x, (h - 1) * w + x]).flat(), ...Array.from({ length: h }, (_, y) => [y * w, y * w + w - 1]).flat()]
  return flood(w, h, i => !on[i], rim).map(v => 1 - v)
}

/** The piece with the face in it, without holes, notches and thin bits. */
function tidy(raw: Float32Array, w: number, h: number, wide: number): Float32Array {
  const one = flood(w, h, i => raw[i]! > 0.5, [Math.round(h * 0.42) * w + Math.round(w / 2)])
  // With room around it. The body goes on below the picture.
  const r = Math.round(w * 0.045), thin = Math.round(wide * 0.1), p = r + thin + 2
  const W = w + 2 * p, H = h + 2 * p
  let m: Mask = { w: W, h: H, on: new Uint8Array(W * H) }
  for (let y = 0; y < H - p; y++) for (let x = 0; x < w; x++) if (y >= p && one[Math.min(h - 1, y - p) * w + x]) m.on[y * W + x + p] = 1
  for (let y = H - p; y < H; y++) for (let x = 0; x < W; x++) m.on[y * W + x] = m.on[(H - p - 1) * W + x]!
  m = grow(grow(m, r, 1), r, 0)
  m = grow(grow(m, thin, 0), thin, 1)
  const full = filled(m)
  return blur(Float32Array.from({ length: w * h }, (_, i) => full[(Math.floor(i / w) + p) * W + (i % w) + p]!), w, h, 1)
}

/** Does the line lie on edges that are really there, and does it go round a head and shoulders? */
function rate(on: Float32Array, c: Float32Array, w: number, h: number): number {
  const at = (x: number, y: number) => on[y * w + x]! > 0.5
  let edge = 0, real = 0, area = 0, top = h
  const row: number[] = []
  for (let y = 0; y < h; y++) {
    let sum = 0
    for (let x = 0; x < w; x++) if (at(x, y)) sum++, (top = Math.min(top, y))
    row.push(sum / w)
    area += sum
  }
  for (let y = 5; y < h - 5; y++) for (let x = 5; x < w - 5; x++) {
    if (!at(x, y) || (at(x - 1, y) && at(x + 1, y) && at(x, y - 1) && at(x, y + 1))) continue
    // Straight out of the picture, away from the inside.
    let dx = 0, dy = 0
    for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (!at(x + a, y + b)) (dx += a), (dy += b)
    const l = Math.hypot(dx, dy) || 1
    let most = 0
    for (const s of [2, 3, 4, 5]) {
      const i = (Math.round(y - (dy / l) * s) * w + Math.round(x - (dx / l) * s)) * 3, j = (Math.round(y + (dy / l) * (s - 1)) * w + Math.round(x + (dx / l) * (s - 1))) * 3
      most = Math.max(most, Math.hypot(c[i]! - c[j]!, c[i + 1]! - c[j + 1]!, c[i + 2]! - c[j + 2]!))
    }
    edge++
    real += step(3, 9, most)
  }
  const head = Math.max(...row.slice(0, Math.round(h * 0.45)))
  const low = row[h - 4]!
  const shape = [area / (w * h) > 0.18, area / (w * h) < 0.86, top < h * 0.3, head > 0.2, head < 0.92, low > 0.35].every(Boolean)
  return shape && edge > w ? real / edge : 0
}

/**
 * The line round everything that is on, as an SVG path. k is how many of the target's dots one dot of this picture is. Loops smaller
 * than `least` dots are left out.
 */
export function outline(on: ArrayLike<number>, w: number, h: number, k: number, o: { least?: number; soft?: number } = {}): string {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : on[y * w + x]!)
  // Every square of four dots that the line crosses gives a piece of it. A point is known by the side of the square it lies on.
  const next = new Map<string, string>(), points = new Map<string, [number, number]>()
  const across = (a: number, b: number) => (0.5 - a) / (b - a)
  for (let y = -1; y < h; y++)
    for (let x = -1; x < w; x++) {
      const [a, b, c, d] = [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)]
      const kind = (a > 0.5 ? 8 : 0) | (b > 0.5 ? 4 : 0) | (c > 0.5 ? 2 : 0) | (d > 0.5 ? 1 : 0)
      if (!kind || kind === 15) continue
      const side = (s: 't' | 'r' | 'b' | 'l'): string => {
        const id = s === 't' ? `h${x},${y}` : s === 'b' ? `h${x},${y + 1}` : s === 'l' ? `v${x},${y}` : `v${x + 1},${y}`
        if (!points.has(id)) points.set(id, s === 't' ? [x + across(a, b), y] : s === 'b' ? [x + across(d, c), y + 1] : s === 'l' ? [x, y + across(a, d)] : [x + 1, y + across(b, c)])
        return id
      }
      const go = (from: 't' | 'r' | 'b' | 'l', to: 't' | 'r' | 'b' | 'l') => next.set(side(from), side(to))
      // The inside is always on the same hand.
      switch (kind) {
        case 1: go('l', 'b'); break
        case 2: go('b', 'r'); break
        case 3: go('l', 'r'); break
        case 4: go('r', 't'); break
        case 5: go('l', 't'); go('r', 'b'); break
        case 6: go('b', 't'); break
        case 7: go('l', 't'); break
        case 8: go('t', 'l'); break
        case 9: go('t', 'b'); break
        case 10: go('t', 'r'); go('b', 'l'); break
        case 11: go('t', 'r'); break
        case 12: go('r', 'l'); break
        case 13: go('r', 'b'); break
        case 14: go('b', 'l'); break
      }
    }
  const out: string[] = []
  while (next.size) {
    const start = next.keys().next().value!
    const loop: [number, number][] = []
    for (let id: string | undefined = start; id !== undefined; ) {
      loop.push(points.get(id)!)
      const to: string | undefined = next.get(id)
      next.delete(id)
      id = to === start ? undefined : to
    }
    const area = Math.abs(loop.reduce((sum, p, i) => sum + p[0] * loop[(i + 1) % loop.length]![1] - loop[(i + 1) % loop.length]![0] * p[1], 0) / 2)
    if (loop.length < 8 || area < (o.least ?? 12)) continue
    // Even out the steps of the dots, then keep only the points that matter.
    let p = loop
    for (let turn = 0; turn < (o.soft ?? 2); turn++) p = p.map((q, i) => { const a = p[(i + p.length - 1) % p.length]!, b = p[(i + 1) % p.length]!; return [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4] })
    const half = Math.floor(p.length / 2)
    const few = [...fewer(p.slice(0, half + 1), 0.45), ...fewer([...p.slice(half), p[0]!], 0.45).slice(1, -1)]
    const f = (v: number) => String(Math.round((v + 0.5) * k * 10) / 10)
    const n = few.length
    let d = `M${f(few[0]![0])} ${f(few[0]![1])}`
    for (let i = 0; i < n; i++) {
      const [a, b, c, e] = [few[(i + n - 1) % n]!, few[i]!, few[(i + 1) % n]!, few[(i + 2) % n]!]
      // A soft curve through the points. At a real corner the handles are short, so it stays a corner.
      const len = Math.hypot(c[0] - b[0], c[1] - b[1])
      const hand = (u: [number, number], v: [number, number]) => Math.min(1 / 6, (0.34 * len) / Math.max(1e-6, Math.hypot(v[0] - u[0], v[1] - u[1])))
      const s = hand(a, c), t = hand(b, e)
      d += `C${f(b[0] + (c[0] - a[0]) * s)} ${f(b[1] + (c[1] - a[1]) * s)} ${f(c[0] - (e[0] - b[0]) * t)} ${f(c[1] - (e[1] - b[1]) * t)} ${f(c[0])} ${f(c[1])}`
    }
    out.push(`${d}Z`)
  }
  return out.join('')
}

/** Leaves out points that lie nearer than `far` to the straight line between the ones that stay. */
function fewer(p: [number, number][], far: number): [number, number][] {
  if (p.length < 3) return p
  const [a, b] = [p[0]!, p[p.length - 1]!]
  const l = Math.hypot(b[0] - a[0], b[1] - a[1])
  let most = 0, where = 0
  for (let i = 1; i < p.length - 1; i++) {
    const q = p[i]!
    const d = l < 1e-6 ? Math.hypot(q[0] - a[0], q[1] - a[1]) : Math.abs((b[0] - a[0]) * (a[1] - q[1]) - (a[0] - q[0]) * (b[1] - a[1])) / l
    if (d > most) (most = d), (where = i)
  }
  return most <= far ? [a, b] : [...fewer(p.slice(0, where + 1), far).slice(0, -1), ...fewer(p.slice(where), far)]
}

// One thing after the other

interface Job { root: string; dir: string; signal?: AbortSignal }
const INK: [number, number, number] = [36, 28, 48]
const FPS = 15
const LONGEST = 20

async function face(job: Job, s: CartoonState, id: string, k: number): Promise<void> {
  const file = join(job.root, s.file)
  if (!s.w || !s.h) ({ width: s.w, height: s.h } = await probe(file))
  const tall = s.h / s.w
  const cut = person(await readDots(job.dir, file, 240, Math.round(240 * tall), job.signal))
  const w = Math.min(1000, Math.max(800, s.w)), h = Math.round(w * tall)
  const dots = await readDots(job.dir, file, w, h, job.signal)
  // Only the person counts for the choice of tones, never the wall behind them.
  const inside = (i: number) => cut.on[Math.min(Math.round(240 * tall) - 1, Math.floor((Math.floor(i / w) / h) * Math.round(240 * tall))) * 240 + Math.floor(((i % w) / w) * 240)]! > 0.5
  const flat = flatten(dots, { tones: 6, ink: INK, lift: true, round: 1.3, ...(cut.sure > 0.5 ? { only: inside } : {}) })
  const look = `assets/real/${id}-${k + 1}-cartoon.jpg`
  await saveDots(job.dir, flat, join(job.root, look), job.signal)
  s.look = look
  // Where the edge is only a guess, the head stays in its picture and is shown in a frame.
  if (cut.sure > 0.8) s.cartoon = { edge: outline(cut.on, 240, Math.round(240 * tall), s.w / 240, { least: 900, soft: 6 }) }
}

async function photo(job: Job, s: CartoonState, id: string, k: number): Promise<void> {
  const file = join(job.root, s.file)
  const p = await probe(file)
  if (!s.w || !s.h) (s.w = p.width), (s.h = p.height)
  const size = Math.min(1.9, Math.max(1, 900 / Math.min(p.width, p.height)), 1700 / Math.max(p.width, p.height))
  const w = Math.round(p.width * size), h = Math.round(p.height * size)
  const flat = flatten(await readDots(job.dir, file, w, h, job.signal), { tones: 9, ink: INK, round: 0.7 })
  const look = `assets/real/${id.replace(/[^\w-]+/g, '-')}-${k + 1}-cartoon.jpg`
  await saveDots(job.dir, flat, join(job.root, look), job.signal)
  s.look = look
}

/** Where the letters stand that were typed since the state before. */
async function typing(job: Job, s: CartoonState, before: CartoonState): Promise<void> {
  const field = (st: RealState) => st.spots.filter(q => /^(input|textarea)/i.test(q.tag) && q.text.trim()).sort((a, b) => b.w - a.w)
  const old = field(before)
  const here = field(s)
  // The same field with other letters in it, or the only field there is. A new field further down only shows what it is for.
  const now = here.find(q => old.some(o => o.text !== q.text && Math.abs(o.x - q.x) < 12 && Math.abs(o.y - q.y) < 12)) ?? (here.length === 1 && old.length === 1 && here[0]!.text !== old[0]!.text ? here[0] : undefined)
  if (!now) return
  const W = Math.round(now.w * 2), H = Math.round(now.h * 2)
  const raw = join(job.dir, 'field.raw')
  const p = await probe(join(job.root, s.file))
  const z = p.width / s.w
  await ffmpeg(['-i', join(job.root, s.file), '-frames:v', '1', '-vf', `crop=${Math.round(now.w * z)}:${Math.round(now.h * z)}:${Math.round(now.x * z)}:${Math.round(now.y * z)},scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'gray', raw], { signal: job.signal, timeoutMs: 20_000 })
  const g = readFileSync(raw)
  const count = new Uint32Array(256)
  for (const v of g) count[v]!++
  const ground = count.indexOf(Math.max(...count))
  // Not the rim of the field, and not the small label that stands in it.
  const other = s.spots.filter(q => q !== now && q.y >= now.y - 2 && q.y + q.h <= now.y + now.h + 2 && q.x < now.x + now.w && q.x + q.w > now.x && q.h < now.h * 0.6 && q.text !== now.text)
  const free = (x: number, y: number) => x > 10 && y > 6 && x < W - 10 && y < H - 6 && !other.some(q => x / 2 + now.x >= q.x - 1 && x / 2 + now.x <= q.x + q.w + 1 && y / 2 + now.y >= q.y - 1 && y / 2 + now.y <= q.y + q.h + 1)
  const ink = (x: number, y: number) => free(x, y) && Math.abs(g[y * W + x]! - ground) > 45
  // The line of letters is the tallest band with ink in it.
  const bands: [number, number][] = []
  for (let y = 0; y < H; y++) {
    let any = false
    for (let x = 0; x < W && !any; x++) any = ink(x, y)
    const last = bands[bands.length - 1]
    if (any) last && y - last[1] < 5 ? (last[1] = y) : bands.push([y, y])
  }
  const band = bands.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0]
  if (!band || band[1] - band[0] < 8) return
  const cols = Array.from({ length: W }, (_, x) => { for (let y = band[0]; y <= band[1]; y++) if (ink(x, y)) return true; return false })
  const from = cols.indexOf(true)
  let to = from
  // It ends where a gap is wider than any space: what comes then is a button or a sign.
  for (let x = from, gap = 0; x < W && gap < (band[1] - band[0]) * 1.4; x++) cols[x] ? ((to = x), (gap = 0)) : gap++
  // Every letter ends near the place its width says, in the gap next to it.
  const text = [...now.text]
  const wide = (c: string) => (/[ijlt.,:;'!|fr ]/.test(c) ? 0.55 : /[mwMW@]/.test(c) ? 1.6 : /[A-Z]/.test(c) ? 1.25 : 1)
  const all = text.reduce((a, c) => a + wide(c), 0)
  let sum = 0
  const stops = text.map((c, i) => {
    sum += wide(c)
    const guess = from + ((to - from) * sum) / all
    if (i === text.length - 1) return to + 3
    const reach = Math.max(3, ((to - from) / all) * 0.5)
    for (let d = 0; d <= reach; d++) for (const x of [Math.round(guess - d), Math.round(guess + d)]) if (!cols[x]) return x
    return Math.round(guess)
  })
  const typed = old.map(o => o.text).find(t => now.text.startsWith(t))
  const even = (v: number) => Math.round(v * 10) / 10
  s.cartoon = { ...s.cartoon, typed: { y: even(now.y + band[0] / 2 - 2), h: even((band[1] - band[0]) / 2 + 4), stops: [from - 2, ...stops].map(x => even(now.x + x / 2)), had: typed ? [...typed].length : 0, empty: even(now.x + Math.min(W - 24, to + 14) / 2) } }
}

/** The line round a logo. An SVG is drawn once by Chrome, everything else can be read. */
async function logo(job: Job, s: CartoonState, chrome: () => Promise<Tab>): Promise<void> {
  const file = join(job.root, s.file)
  const k = 420 / Math.max(s.w, s.h)
  const w = Math.max(8, Math.round(s.w * k)), h = Math.max(8, Math.round(s.h * k))
  let alpha: Uint8Array
  if (/\.svg$/i.test(s.file)) {
    const got = await (await chrome()).js(async (src: string, w: number, h: number) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const g = c.getContext('2d')!
      g.drawImage(img, 0, 0, w, h)
      const px = g.getImageData(0, 0, w, h).data
      let out = ''
      for (let i = 3; i < px.length; i += 4) out += String.fromCharCode(px[i]!)
      return btoa(out)
    }, `data:image/svg+xml;base64,${readFileSync(file).toString('base64')}`, w, h)
    alpha = new Uint8Array(Buffer.from(got, 'base64'))
  } else alpha = (await readDots(job.dir, file, w, h, job.signal)).px.filter((_, i) => i % 4 === 3)
  // Parts that nearly touch are one piece of paper.
  const pad = 14, W = w + 2 * pad, H = h + 2 * pad
  let m: Mask = { w: W, h: H, on: new Uint8Array(W * H) }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha[y * w + x]! > 90) m.on[(y + pad) * W + x + pad] = 1
  m = grow(grow(m, 6, 1), 6, 0)
  const d = outline(blur(Float32Array.from(filled(m)), W, H, 1), W, H, 1, { least: 20, soft: 2 })
  // Back from the bigger sheet to the dots of the logo.
  let n = 0
  const edge = d.replace(/-?[\d.]+/g, v => String(Math.round((Number(v) - pad) * (n++ % 2 ? s.h / h : s.w / w) * 10) / 10))
  if (edge) s.cartoon = { edge }
}

/** A clip as sheets of small pictures. They are all there when the film is drawn, whichever moment is asked for. */
async function clip(job: Job, s: CartoonState, id: string, k: number): Promise<number> {
  const file = join(job.root, s.file)
  const p = await probe(file)
  if (!s.w || !s.h) (s.w = p.width), (s.h = p.height)
  const size = Math.min(1, 720 / Math.max(p.width, p.height))
  const w = Math.round((p.width * size) / 2) * 2, h = Math.round((p.height * size) / 2) * 2
  const name = `${id.replace(/[^\w-]+/g, '-')}-${k + 1}-cartoon`
  const long = Math.min(LONGEST, p.duration || LONGEST)
  await ffmpeg(['-t', String(long), '-i', file, '-an', '-vf', `fps=${FPS},scale=${w}:${h}:flags=lanczos,tile=4x4,format=yuvj420p`, '-q:v', '4', '-start_number', '1', join(job.root, 'assets/real', `${name}-%d.jpg`)], { signal: job.signal, timeoutMs: 60_000 })
  const files: string[] = []
  while (existsSync(join(job.root, 'assets/real', `${name}-${files.length + 1}.jpg`))) files.push(`assets/real/${name}-${files.length + 1}.jpg`)
  if (!files.length) throw new Error('no picture could be read from it')
  s.cartoon = { sheets: { files, fps: FPS, count: Math.max(1, Math.min(files.length * 16, Math.floor(long * FPS))), across: 4, down: 4, w, h } }
  return p.duration
}

export const dress: Dress = async ({ root, reals, signal }) => {
  const dir = mkdtempSync(join(tmpdir(), 'yap-cartoon-'))
  mkdirSync(join(root, 'assets', 'real'), { recursive: true })
  const job: Job = { root, dir, signal }
  let open: Promise<Chrome> | null = null
  const chrome = async () => (await (open ??= openChrome(signal))).tab()
  try {
    for (const r of reals)
      for (const [k, s] of (r.states as CartoonState[]).entries()) {
        // One thing that doesn't work out is shown the way it is, and the others go on.
        try {
          if (r.kind === 'person') await face(job, s, r.id, k)
          else if (r.kind === 'photo') await photo(job, s, r.id, k)
          else if (r.kind === 'logo') await logo(job, s, chrome)
          else if (r.kind === 'clip') {
            const long = await clip(job, s, r.id, k)
            r.seconds ??= long
          }
          else if (k) await typing(job, s, r.states[k - 1]!)
        } catch (err) {
          signal?.throwIfAborted()
          console.error(`${r.id} keeps its own look: ${(err as Error).message.slice(0, 200)}`)
        }
      }
  } finally {
    rmSync(dir, { recursive: true, force: true })
    if (open) await (open as Promise<Chrome>).then(c => c.close(), () => {})
  }
}
