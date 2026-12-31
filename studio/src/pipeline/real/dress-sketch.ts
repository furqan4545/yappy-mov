// Makes the copies of the real things for the pencil drawing. See dress.ts.
//
// Everything is drawn from the picture itself, with the same pencil as the rest of the film (kit/lib/sketch.js): contour lines, and tone as
// graphite with hatching in it. A photo becomes two sheets, the lines and the tone, so that a scene can draw first the one and then the
// other. A logo keeps its own colours as coloured pencil. A page keeps every letter. The grain of the paper comes from the film.
//
// The work is done in a thread of its own, because the studio answers the phone while a film is made.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { crc32, deflateSync } from 'node:zlib'
import { ffmpeg, probe } from '../../exec.ts'
import { openChrome } from './chrome.ts'
import type { Dress } from './dress.ts'
import type { RealState } from './types.ts'

/** What Kit.real() finds next to `look`. All paths are inside the project. */
export interface Pencil {
  /** The drawing in one or two sizes, so that a stroke is a stroke at any size on the page. */
  sizes?: { w: number; h: number; lines: string; tone: string; tint?: string }[]
  /** A clip as a flip book: this many drawings for one second. */
  flip?: { w: number; h: number; files: string[]; rate: number }
  /** Pages: the part that is new since the state before, in CSS pixels. */
  fresh?: [number, number, number, number]
}
type Drawn = RealState & { pencil?: Pencil }

interface Job {
  kind: 'photo' | 'page' | 'logo' | 'clip'
  /** The picture, and for a page also the state before it. */
  from: string
  before?: string
  /** Where the copies go, without their endings. */
  to: string
  w: number
  h: number
  seconds?: number
  face?: boolean
  ink: Rgb
}
type Rgb = [number, number, number]

/** How wide a drawing of a photo is, and the small one for when it hangs on a wall. */
const BIG = 1000
const SMALL = 460
/** The flip book: drawings in one second, and how many at most. */
const RATE = 5
const LEAVES = 18

export const dress: Dress = async ({ root, plan, reals, signal }) => {
  const hex = /^#[0-9a-f]{6}$/i.test(plan.look?.ink ?? '') ? plan.look.ink : '#2b2c31'
  let ink = [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)) as Rgb
  if (ink[0] * 0.3 + ink[1] * 0.59 + ink[2] * 0.11 > 90) ink = [43, 44, 49] // the film draws with dark lead, whatever the plan says
  const tmp = mkdtempSync(join(tmpdir(), 'yap-pencil-'))
  try {
    const jobs: { job: Job; state: Drawn; root: string }[] = []
    const logos: { file: string; png: string }[] = []
    for (const r of reals) {
      for (const [k, s] of r.states.entries()) {
        const from = join(root, s.file)
        const to = join(root, 'assets', 'pencil', basename(s.file).replace(/[^\w-]+/g, '-'))
        if (!(s.w > 0 && s.h > 0)) {
          const p = await probe(from).catch(() => null)
          if (!p?.width) continue
          s.w = p.width
          s.h = p.height
        }
        const kind = r.kind === 'page' || r.kind === 'google' ? 'page' : r.kind === 'logo' ? 'logo' : r.kind === 'clip' ? 'clip' : 'photo'
        const job: Job = { kind, from, to, w: s.w, h: s.h, ink, ...(r.seconds ? { seconds: r.seconds } : {}), ...(r.kind === 'person' ? { face: true } : {}), ...(k && kind === 'page' ? { before: join(root, r.states[k - 1]!.file) } : {}) }
        if (kind === 'logo' && /\.svg$/i.test(s.file)) logos.push({ file: from, png: (job.from = join(tmp, `${jobs.length}.png`)) })
        jobs.push({ job, state: s, root })
      }
    }
    if (!jobs.length) return
    mkdirSync(join(root, 'assets', 'pencil'), { recursive: true })
    if (logos.length) await fromSvg(logos, signal)
    await inThread(jobs.map(j => j.job), (k, pencil) => {
      const { state } = jobs[k]!
      const inside = (f: string) => f.slice(root.length + 1)
      const p: Pencil = {
        ...pencil,
        ...(pencil.sizes ? { sizes: pencil.sizes.map(z => ({ ...z, lines: inside(z.lines), tone: inside(z.tone), ...(z.tint ? { tint: inside(z.tint) } : {}) })) } : {}),
        ...(pencil.flip ? { flip: { ...pencil.flip, files: pencil.flip.files.map(inside) } } : {}),
      }
      state.pencil = p
      state.look = p.sizes?.[0]?.tone ?? p.flip?.files[0]
    }, signal)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/** Runs the jobs one after the other. What can't be drawn is left out, the others go on. */
function inThread(jobs: Job[], done: (k: number, pencil: Pencil) => void, signal?: AbortSignal): Promise<void> {
  return new Promise((ok, no) => {
    signal?.throwIfAborted()
    const worker = new Worker(new URL(import.meta.url), { workerData: { pencil: jobs } })
    const stop = () => (worker.terminate(), no(signal?.reason instanceof Error ? signal.reason : new Error('was cancelled')))
    signal?.addEventListener('abort', stop, { once: true })
    const end = (err?: Error) => {
      signal?.removeEventListener('abort', stop)
      if (err) no(err)
      else ok()
    }
    worker.on('message', (m: { k: number; pencil?: Pencil; error?: string }) => {
      if (m.pencil) done(m.k, m.pencil)
      else console.error(`One real thing keeps its own look: ${m.error}`)
    })
    worker.on('error', end)
    worker.on('exit', () => end())
  })
}

/** Logos that are drawings themselves are turned into pictures by the project's own Chrome. */
async function fromSvg(list: { file: string; png: string }[], signal?: AbortSignal): Promise<void> {
  const chrome = await openChrome(signal).catch(() => null)
  if (!chrome) return
  try {
    const tab = await chrome.tab()
    for (const l of list) {
      try {
        const url = `data:image/svg+xml;base64,${readFileSync(l.file).toString('base64')}`
        const png = await tab.js(async (src: string, most: number) => {
          const img = new Image()
          img.src = src
          await img.decode()
          const w = img.naturalWidth || 300, h = img.naturalHeight || 300, k = most / Math.max(w, h)
          const c = document.createElement('canvas')
          c.width = Math.round(w * k)
          c.height = Math.round(h * k)
          c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
          return c.toDataURL('image/png').split(',')[1]!
        }, url, BIG)
        writeFileSync(l.png, Buffer.from(png, 'base64'))
      } catch {} // the logo keeps its own look
    }
  } finally {
    await chrome.close()
  }
}

// ---------------------------------------------------------------- one thing

async function drawn(job: Job): Promise<Pencil> {
  if (job.kind === 'page') return page(job)
  if (job.kind === 'logo') return logo(job)
  if (job.kind === 'clip') return clip(job)
  const sizes: Pencil['sizes'] = []
  for (const [k, wide] of [BIG, SMALL].entries()) {
    const w = Math.round(Math.min(wide, (wide * 1.3 * job.w) / job.h)), h = Math.round((w * job.h) / job.w)
    const rgb = await pixels(job.from, w, h, 'rgb24')
    const d = photo(rgb, w, h, { ink: job.ink, unit: 1, tint: true, face: job.face })
    const name = `${job.to}${k ? '-small' : ''}`
    writePng(`${name}-lines.png`, w, h, 4, d.lines)
    writePng(`${name}-tone.png`, w, h, 4, d.tone)
    if (d.tint) writePng(`${name}-tint.png`, w, h, 4, d.tint)
    sizes.push({ w, h, lines: `${name}-lines.png`, tone: `${name}-tone.png`, ...(d.tint ? { tint: `${name}-tint.png` } : {}) })
  }
  return { sizes }
}

/** A flip book: a few drawings of the clip, one after the other. */
async function clip(job: Job): Promise<Pencil> {
  const w = Math.round(Math.min(560, (560 * 1.5 * job.w) / job.h)), h = Math.round((w * job.h) / job.w)
  const long = Math.min(job.seconds ?? 4, LEAVES / RATE)
  const all = await pixels(job.from, w, h, 'rgb24', ['-t', long.toFixed(2)], `fps=${RATE},`)
  const n = Math.min(LEAVES, Math.floor(all.length / (w * h * 3)))
  if (!n) throw new Error('no pictures in this clip')
  const files: string[] = []
  for (let k = 0; k < n; k++) {
    const d = photo(all.subarray(k * w * h * 3, (k + 1) * w * h * 3), w, h, { ink: job.ink, unit: 1, seed: k })
    // One sheet for both: lines over tone.
    for (let i = 0; i < d.tone.length; i += 4) d.tone[i + 3] = 255 - ((255 - d.tone[i + 3]!) * (255 - d.lines[i + 3]!)) / 255
    files.push(`${job.to}-${k}.png`)
    writePng(files[k]!, w, h, 4, d.tone)
  }
  return { flip: { w, h, files, rate: RATE } }
}

async function pixels(file: string, w: number, h: number, format: 'rgb24' | 'rgba' | 'gray', input: string[] = [], first = ''): Promise<Uint8Array> {
  const dir = mkdtempSync(join(tmpdir(), 'yap-raw-'))
  try {
    const out = join(dir, 'raw')
    const one = first ? [] : ['-frames:v', '1']
    await ffmpeg([...input, '-i', file, ...one, '-vf', `${first}scale=${w}:${h}:flags=area+accurate_rnd`, '-pix_fmt', format, '-f', 'rawvideo', out], { timeoutMs: 60_000 })
    const raw = readFileSync(out)
    const size = w * h * { rgb24: 3, rgba: 4, gray: 1 }[format]
    if (raw.length < size) throw new Error(`${basename(file)} could not be read`)
    return raw
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function writePng(file: string, w: number, h: number, channels: 1 | 4, data: Uint8Array): void {
  mkdirSync(dirname(file), { recursive: true })
  const row = w * channels, raw = Buffer.alloc((row + 1) * h)
  for (let y = 0; y < h; y++) raw.set(data.subarray(y * row, (y + 1) * row), y * (row + 1) + 1)
  const chunk = (type: string, body: Buffer) => {
    const b = Buffer.concat([Buffer.from(type), body]), out = Buffer.alloc(b.length + 8)
    out.writeUInt32BE(body.length, 0)
    b.copy(out, 4)
    out.writeUInt32BE(crc32(b), b.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, channels === 1 ? 0 : 6, 0, 0, 0], 8)
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 4 })), chunk('IEND', Buffer.alloc(0))]))
}

// ---------------------------------------------------------------- numbers

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v)
const step = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const hash = (a: number, b = 0) => {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296
}

/** Soft focus, three quick passes in both directions. */
function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.round(sigma * 0.94))
  let a = Float32Array.from(src), b = new Float32Array(src.length)
  const n = 1 / (2 * r + 1)
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      const o = y * w
      let sum = a[o]! * r
      for (let x = 0; x < r; x++) sum += a[o + Math.min(w - 1, x)]!
      for (let x = 0; x < w; x++) {
        sum += a[o + Math.min(w - 1, x + r)]!
        b[o + x] = sum * n
        sum -= a[o + Math.max(0, x - r)]!
      }
    }
    // Down the picture whole rows at a time, which is kind to the memory.
    const sum = new Float32Array(w)
    for (let x = 0; x < w; x++) sum[x] = b[x]! * r
    for (let y = 0; y < r; y++) for (let x = 0, o = Math.min(h - 1, y) * w; x < w; x++) sum[x]! += b[o + x]!
    for (let y = 0; y < h; y++) {
      const o = y * w, plus = Math.min(h - 1, y + r) * w, minus = Math.max(0, y - r) * w
      for (let x = 0; x < w; x++) {
        const s = sum[x]! + b[plus + x]!
        a[o + x] = s * n
        sum[x] = s - b[minus + x]!
      }
    }
  }
  return a
}

/** Smooth inside a surface, sharp at its edge. */
function guided(p: Float32Array, w: number, h: number, sigma: number, eps: number): Float32Array {
  const sq = p.map(v => v * v), m = blur(p, w, h, sigma), c = blur(sq, w, h, sigma)
  const a = new Float32Array(p.length), b = new Float32Array(p.length)
  for (let i = 0; i < p.length; i++) {
    const va = Math.max(0, c[i]! - m[i]! * m[i]!)
    a[i] = va / (va + eps)
    b[i] = m[i]! * (1 - a[i]!)
  }
  const ma = blur(a, w, h, sigma), mb = blur(b, w, h, sigma)
  return p.map((v, i) => ma[i]! * v + mb[i]!)
}

/** The biggest (or smallest) value within r. */
function reach(src: Float32Array, w: number, h: number, r: number, most: boolean): Float32Array {
  const sign = most ? 1 : -1
  const line = (get: (i: number) => number, set: (i: number, v: number) => void, n: number) => {
    const size = 2 * r + 1, len = n + 2 * r, f = new Float32Array(len), g = new Float32Array(len), v = new Float32Array(len)
    for (let i = 0; i < len; i++) v[i] = sign * get(clamp(i - r, 0, n - 1))
    for (let i = 0; i < len; i++) f[i] = i % size ? Math.max(f[i - 1]!, v[i]!) : v[i]!
    for (let i = len - 1; i >= 0; i--) g[i] = i === len - 1 || (i + 1) % size === 0 ? v[i]! : Math.max(g[i + 1]!, v[i]!)
    for (let i = 0; i < n; i++) set(i, sign * Math.max(g[i]!, f[i + 2 * r]!))
  }
  const mid = new Float32Array(src.length), out = new Float32Array(src.length)
  for (let y = 0; y < h; y++) line(i => src[y * w + i]!, (i, v) => (mid[y * w + i] = v), w)
  for (let x = 0; x < w; x++) line(i => mid[i * w + x]!, (i, v) => (out[i * w + x] = v), h)
  return out
}

// ---------------------------------------------------------------- the pencil

interface Rows {
  /** Degrees, like in the kit: -52 is how the whole film is hatched. */
  angle: number
  gap: number
  /** From this darkness on the strokes are there, and here they are at their widest. */
  from: number
  full: number
  /** Stroke width as a share of the gap, thinnest and widest. */
  thin: number
  wide: number
  o: number
  seed: number
}
/** Strokes for a tone, as a hand lays them: rows that wobble, end unevenly and press harder where it is dark. Gives how much lead is there, 0 to 1. */
function hatching(tone: Float32Array, w: number, h: number, sets: Rows[], unit: number): Float32Array {
  const out = new Float32Array(tone.length)
  for (const s of sets) {
    const a = (s.angle * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), gap = s.gap * unit
    const long = 190 * unit
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, t = tone[i]!
      if (t < s.from - 0.06) continue
      const u = x * ca + y * sa
      // The wrist turns a little: rows are long, soft bows.
      const v = -x * sa + y * ca + 5 * unit * Math.sin(u / (150 * unit) + s.seed) + 1.6 * unit * Math.sin(u / (37 * unit) + y / (90 * unit))
      const row = Math.floor(v / gap)
      let best = 0
      for (let r = row - 1; r <= row + 1; r++) {
        const j = hash(r, s.seed), mid = (r + 0.5 + (j - 0.5) * 0.5) * gap
        const l = long * (0.7 + 0.8 * hash(r, s.seed + 1)), at = u / l + hash(r, s.seed + 2) * 9, part = Math.floor(at), f = at - part
        const from = s.from + (hash(r * 7 + part, s.seed + 3) - 0.5) * 0.1
        if (t < from) continue
        const ends = Math.min(1, Math.min(f, 1 - f) * (l / (14 * unit)) + 0.25)
        const press = clamp((t - from) / (s.full - from))
        const half = (gap * (s.thin + (s.wide - s.thin) * press) * ends * (0.8 + 0.4 * hash(r, s.seed + 4))) / 2
        const d = Math.abs(v - mid), c = clamp(half + 0.6 - d) * (0.72 + 0.28 * press)
        if (c > best) best = c
      }
      if (best > 0) out[i] = 1 - (1 - out[i]!) * (1 - best * s.o)
    }
  }
  return out
}

const GRAPHITE: Rows[] = [
  { angle: -52, gap: 9.5, from: 0.13, full: 0.55, thin: 0.24, wide: 0.6, o: 0.62, seed: 1 },
  { angle: -45, gap: 8.5, from: 0.4, full: 0.8, thin: 0.28, wide: 0.62, o: 0.6, seed: 11 },
  { angle: -14, gap: 10, from: 0.62, full: 0.95, thin: 0.26, wide: 0.6, o: 0.55, seed: 21 },
]

/** Clean contour lines: dark where the picture has an edge, joined up along the edge, without crumbs. */
function contours(g: Float32Array, w: number, h: number, o: { fine: number; bold: number; keep: number }): Float32Array {
  const n = w * h
  // Which way the edges run.
  const soft = blur(g, w, h, 1.2), E = new Float32Array(n), F = new Float32Array(n), G = new Float32Array(n)
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x
    const gx = soft[i + 1]! - soft[i - 1]! + 0.5 * (soft[i + 1 - w]! - soft[i - 1 - w]! + soft[i + 1 + w]! - soft[i - 1 + w]!)
    const gy = soft[i + w]! - soft[i - w]! + 0.5 * (soft[i + w - 1]! - soft[i - w - 1]! + soft[i + w + 1]! - soft[i - w + 1]!)
    E[i] = gx * gx
    F[i] = gx * gy
    G[i] = gy * gy
  }
  const e = blur(E, w, h, 3), f = blur(F, w, h, 3), k = blur(G, w, h, 3)
  const tx = new Float32Array(n), ty = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const a = 0.5 * Math.atan2(2 * f[i]!, e[i]! - k[i]!)
    tx[i] = -Math.sin(a)
    ty[i] = Math.cos(a)
  }
  const out = new Float32Array(n)
  for (const [sigma, low, high, most] of [[o.fine, 0.006, 0.026, 0.92], [o.bold, 0.012, 0.045, 1]] as const) {
    const a = blur(g, w, h, sigma), b = blur(g, w, h, sigma * 1.7), d = new Float32Array(n)
    for (let i = 0; i < n; i++) d[i] = b[i]! - a[i]!
    // Along the edge: what goes on is a line, what stands alone goes.
    const len = Math.round(sigma * 4)
    const line = new Float32Array(n)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (d[i]! < -0.02) continue
      let sum = d[i]!, weight = 1
      for (const dir of [1, -1]) {
        let px = x, py = y, dx = tx[i]! * dir, dy = ty[i]! * dir
        for (let s = 1; s <= len; s++) {
          px += dx
          py += dy
          const qx = Math.round(px), qy = Math.round(py)
          if (qx < 0 || qy < 0 || qx >= w || qy >= h) break
          const j = qy * w + qx, m = 1 - s / (len + 1)
          sum += d[j]! * m
          weight += m
          const c = tx[j]! * dx + ty[j]! * dy < 0 ? -1 : 1
          dx = tx[j]! * c
          dy = ty[j]! * c
        }
      }
      line[i] = step(low, high, sum / weight) * most
    }
    crumbs(line, w, h, o.keep * sigma)
    for (let i = 0; i < n; i++) if (line[i]! > out[i]!) out[i] = line[i]!
  }
  return out
}

/** Takes away specks: lines that are too short to have been drawn. */
function crumbs(line: Float32Array, w: number, h: number, least: number): void {
  const seen = new Uint8Array(line.length), stack = new Int32Array(line.length)
  for (let s = 0; s < line.length; s++) {
    if (seen[s] || line[s]! < 0.3) continue
    let top = 0, count = 0
    stack[top++] = s
    seen[s] = 1
    while (count < top) {
      const i = stack[count++]!, x = i % w
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < line.length && !seen[j] && line[j]! >= 0.3) (seen[j] = 1), (stack[top++] = j)
    }
    if (top < least) for (let q = 0; q < top; q++) line[stack[q]!] = 0
  }
  // What is left between the lines is haze.
  for (let i = 0; i < line.length; i++) if (!seen[i] && line[i]! < 0.12) line[i] = 0
}

interface PhotoLook {
  ink: Rgb
  unit: number
  tint?: boolean
  face?: boolean
  seed?: number
}
/** A photo, drawn from life: contour lines on one sheet, tone on the other, and the same tone with its strongest colour in coloured pencil. */
export function photo(rgb: Uint8Array, w: number, h: number, o: PhotoLook): { lines: Uint8Array; tone: Uint8Array; tint?: Uint8Array } {
  const n = w * h, y0 = new Float32Array(n), cb = new Float32Array(n), cr = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const r = rgb[i * 3]! / 255, g = rgb[i * 3 + 1]! / 255, b = rgb[i * 3 + 2]! / 255
    y0[i] = 0.299 * r + 0.587 * g + 0.114 * b
    cb[i] = b - y0[i]!
    cr[i] = r - y0[i]!
  }
  // Two colours of the same brightness are two different greys for a pencil: the warm one is the darker one.
  const mid = (a: Float32Array) => a.reduce((s, v) => s + v, 0) / n
  const mb = mid(cb), mr = mid(cr)
  let g = y0.map((v, i) => v - 0.22 * (cr[i]! - mr) + 0.08 * (cb[i]! - mb))
  // Light and dark as far apart as the paper allows, and small forms a little clearer.
  const hist = new Float64Array(512)
  for (const v of g) hist[Math.round(clamp((v + 0.5) / 2) * 511)]!++
  const at = (share: number) => { let s = 0, k = 0; while (k < 511 && (s += hist[k]!) < share * n) k++; return (k / 511) * 2 - 0.5 }
  const lo = at(0.01), hi = Math.max(lo + 0.12, at(0.985))
  g = g.map(v => clamp((v - lo) / (hi - lo)))
  const wide = blur(g, w, h, w / 26)
  g = g.map((v, i) => clamp(v + 0.45 * (v - wide[i]!)))

  // How dark the pencil gets there. Half of it is what the eye sees, half how a drawing is shared out: much paper, some grey, few darks.
  const count = new Float64Array(256)
  for (const v of g) count[Math.round(v * 255)]!++
  const rank = new Float32Array(256)
  let below = 0
  for (let k = 0; k < 256; k++) { rank[k] = (below + count[k]! / 2) / n; below += count[k]! }
  const share = (r: number) => (r > 0.62 ? 0 : r > 0.3 ? 0.42 * (1 - (r - 0.3) / 0.32) : 0.42 + 0.5 * (1 - r / 0.3) ** 1.3)
  const flat = guided(g, w, h, Math.max(3, w / 160), 0.003)
  // Where nothing is sharp nobody draws much: a sky, a wall, what is out of focus.
  const busy = new Float32Array(n)
  for (let i = 1; i < n - w; i++) busy[i] = Math.min(0.25, Math.abs(g[i]! - g[i - 1]!) + Math.abs(g[i]! - g[i + w]!))
  const near = blur(busy, w, h, w / 22)
  const sorted = Float32Array.from({ length: 2000 }, (_, k) => near[Math.floor((k / 2000) * n)]!).sort()
  const much = Math.max(0.004, sorted[1500]!)
  const tone = flat.map((v, i) => {
    const d = 0.5 * (1 - v) ** 1.15 + 0.5 * share(rank[Math.round(clamp(v) * 255)]!)
    return clamp(d) * (0.3 + 0.7 * step(0.12, 0.6, near[i]! / much))
  })

  const lines = contours(guided(g, w, h, 3, o.face ? 0.0035 : 0.006), w, h, { fine: 1.6 * o.unit, bold: 3.1 * o.unit, keep: o.face ? 40 : 60 })
  const lead = hatching(tone, w, h, GRAPHITE.map(s => ({ ...s, seed: s.seed + (o.seed ?? 0) * 31 })), o.unit)
  const sheet = (fill: (i: number) => number, c: Rgb = o.ink) => {
    const out = new Uint8Array(n * 4)
    for (let i = 0; i < n; i++) {
      out[i * 4] = c[0]
      out[i * 4 + 1] = c[1]
      out[i * 4 + 2] = c[2]
      out[i * 4 + 3] = Math.round(clamp(fill(i)) * 255)
    }
    return out
  }
  const grey = (i: number, k = 1) => 1 - (1 - 0.5 * step(0.05, 0.95, tone[i]!) * k) * (1 - lead[i]! * k)
  const res: ReturnType<typeof photo> = { lines: sheet(i => lines[i]!), tone: sheet(i => grey(i)) }
  if (o.tint) {
    const c = strongest(rgb, w, h, near, much)
    if (c) {
      const pencil = hatching(c.where, w, h, [{ angle: -44, gap: 12, from: 0.3, full: 0.6, thin: 0.7, wide: 0.95, o: 0.5, seed: 31 }, { angle: -50, gap: 15, from: 0.55, full: 0.9, thin: 0.3, wide: 0.6, o: 0.45, seed: 41 }], o.unit)
      const tint = res.tone.slice()
      for (let i = 0; i < n; i++) {
        const m = c.where[i]!
        if (m < 0.04) continue
        // Under the coloured pencil only the darks stay.
        const under = grey(i, 1 - 0.8 * m), over = 1 - (1 - 0.46 * m) * (1 - pencil[i]!)
        const a = 1 - (1 - under) * (1 - over), k = under * 0.8 / Math.max(0.001, a)
        for (let q = 0; q < 3; q++) tint[i * 4 + q] = Math.round(c.colour[q]! * (1 - k) + o.ink[q]! * k)
        tint[i * 4 + 3] = Math.round(a * 255)
      }
      res.tint = tint
    }
  }
  return res
}

/** The one colour of a picture that an eye goes to, and where it is. */
function strongest(rgb: Uint8Array, w: number, h: number, near: Float32Array, much: number): { colour: Rgb; where: Float32Array } | null {
  const n = w * h, hue = new Float32Array(n), sat = new Float32Array(n), votes = new Float64Array(72)
  for (let i = 0; i < n; i++) {
    const r = rgb[i * 3]!, g = rgb[i * 3 + 1]!, b = rgb[i * 3 + 2]!, top = Math.max(r, g, b), c = top - Math.min(r, g, b)
    hue[i] = !c ? 0 : top === r ? (((g - b) / c + 6) % 6) * 12 : top === g ? ((b - r) / c + 2) * 12 : ((r - g) / c + 4) * 12
    sat[i] = c / (0.55 * top + 115)
    const x = (i % w) / w - 0.5, y = Math.floor(i / w) / h - 0.5
    votes[Math.floor(hue[i]!) % 72]! += sat[i]! ** 2.5 * step(0.1, 0.7, near[i]! / much) * (1.2 - 1.6 * (x * x + y * y))
  }
  const smooth = votes.map((_, k) => [-2, -1, 0, 1, 2].reduce((s, d) => s + votes[(k + d + 72) % 72]! * (3 - Math.abs(d)), 0))
  const peak = smooth.indexOf(Math.max(...smooth))
  if (smooth[peak]! / 9 < n * 0.0006) return null // a picture without colour
  let where = new Float32Array(n), high = 0
  const far = (i: number) => Math.min(Math.abs(hue[i]! - peak - 0.5), 72 - Math.abs(hue[i]! - peak - 0.5))
  const strong = [...Array(4000).keys()].map(k => Math.floor((k / 4000) * n)).filter(i => far(i) < 3).map(i => sat[i]!).sort((a, b) => a - b)
  high = Math.max(0.16, strong[Math.floor(strong.length * 0.85)] ?? 0.3)
  for (let i = 0; i < n; i++) where[i] = (1 - step(2.2, 5.5, far(i))) * step(high * 0.58, high * 0.9, sat[i]!)
  // Whole surfaces, no freckles.
  where = blur(guided(where, w, h, Math.max(3, w / 150), 0.02), w, h, 1).map((v, i) => step(0.35, 0.7, v) * step(0.04, 0.62, near[i]! / much))
  const sum = [0, 0, 0]
  let weight = 0
  for (let i = 0; i < n; i += 3) if (where[i]! > 0.6) { for (let q = 0; q < 3; q++) sum[q]! += rgb[i * 3 + q]!; weight++ }
  if (weight * 3 < n * 0.004) return null
  return { colour: lively(sum.map(v => v / weight) as Rgb), where }
}

/** A colour as a coloured pencil has it: full, not dark, not pale. */
function lively(c: Rgb): Rgb {
  const top = Math.max(...c), low = Math.min(...c)
  const k = Math.max(214, Math.min(244, top)) / Math.max(1, top), pull = top - low < 25 ? 1 : 0.8
  return c.map(v => Math.round(clamp((v - (low * (1 - pull)) * ((top - v) / Math.max(1, top - low))) * k, 0, 255))) as Rgb
}

// ---------------------------------------------------------------- logos

/** A clean outline, filled with strokes in its own colours. White parts stay paper. */
async function logo(job: Job): Promise<Pencil> {
  const sizes: Pencil['sizes'] = []
  for (const [k, most] of [820, 300].entries()) {
    const s = most / Math.max(job.w, job.h), iw = Math.max(8, Math.round(job.w * s)), ih = Math.max(8, Math.round(job.h * s)), pad = 14
    const raw = await pixels(job.from, iw, ih, 'rgba'), w = iw + 2 * pad, h = ih + 2 * pad, n = w * h
    const px = new Uint8Array(n * 4)
    for (let y = 0; y < ih; y++) px.set(raw.subarray(y * iw * 4, (y + 1) * iw * 4), ((y + pad) * w + pad) * 4)
    clearGround(px, w, h, pad)
    const d = drawLogo(px, w, h, job.ink, k ? 0.72 : 1)
    const name = `${job.to}${k ? '-small' : ''}`
    for (const part of ['lines', 'tone', 'tint'] as const) writePng(`${name}-${part}.png`, w, h, 4, d[part])
    sizes.push({ w, h, lines: `${name}-lines.png`, tone: `${name}-tone.png`, tint: `${name}-tint.png` })
  }
  return { sizes }
}

/** A logo that came on a white card loses the card. */
function clearGround(px: Uint8Array, w: number, h: number, pad: number): void {
  const at = (x: number, y: number) => (y * w + x) * 4
  const corners = [at(pad + 1, pad + 1), at(w - pad - 2, pad + 1), at(pad + 1, h - pad - 2), at(w - pad - 2, h - pad - 2)]
  if (!corners.every(i => px[i + 3]! > 240 && Math.min(px[i]!, px[i + 1]!, px[i + 2]!) > 238)) return
  // Only the white that touches the edge: a white letter inside the logo stays.
  const seen = new Uint8Array(w * h), stack = corners.map(i => i / 4)
  for (const s of stack) seen[s] = 1
  while (stack.length) {
    const i = stack.pop()!, light = Math.min(px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!)
    px[i * 4 + 3] = Math.round(255 * clamp((255 - light) / 40))
    if (light < 236) continue
    for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < seen.length && !seen[j] && px[j * 4 + 3]!) (seen[j] = 1), stack.push(j)
  }
}

export function drawLogo(px: Uint8Array, w: number, h: number, ink: Rgb, unit: number): { lines: Uint8Array; tone: Uint8Array; tint: Uint8Array } {
  const n = w * h, alpha = new Float32Array(n), dark = new Float32Array(n), colour = new Float32Array(n)
  const on = [new Float32Array(n), new Float32Array(n), new Float32Array(n), alpha]
  let area = 0, light = 0
  for (let i = 0; i < n; i++) {
    const a = (alpha[i] = px[i * 4 + 3]! / 255), c = [0, 1, 2].map(q => (px[i * 4 + q]! / 255) * a + 1 - a)
    for (let q = 0; q < 3; q++) on[q]![i] = c[q]!
    dark[i] = 1 - (0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!)
    colour[i] = Math.max(...c) - Math.min(...c)
    if (a > 0.5) (area++, (light += 1 - dark[i]!))
  }
  // A white logo is made for dark places. On paper it is filled in.
  const pale = area > 0 && light / area > 0.94
  const fill = new Float32Array(n)
  for (let i = 0; i < n; i++) fill[i] = pale ? alpha[i]! : clamp(Math.max(dark[i]! * 1.25, colour[i]! * 1.05)) * step(0.1, 0.6, alpha[i]!)
  // The outline: wherever two colours meet, as wide as a pencil.
  const r = Math.max(1, Math.round(2.2 * unit)), edge = new Float32Array(n)
  for (const c of on) {
    const soft = blur(c, w, h, 1), a = reach(soft, w, h, r, true), b = reach(soft, w, h, r, false)
    for (let i = 0; i < n; i++) edge[i] = Math.max(edge[i]!, step(0.13, 0.3, a[i]! - b[i]!))
  }
  const line = blur(edge, w, h, 0.9).map(v => step(0.25, 0.8, v))
  const shade = fill.map(v => (v > 0.06 ? 0.35 + 0.65 * v : 0))
  const strokes = hatching(shade, w, h, [{ angle: -48, gap: 11, from: 0.2, full: 0.85, thin: 0.62, wide: 0.95, o: 0.62, seed: 5 }, { angle: -53, gap: 14, from: 0.5, full: 1, thin: 0.35, wide: 0.7, o: 0.55, seed: 15 }], unit)
  const lead = hatching(shade, w, h, GRAPHITE, unit)
  const lines = new Uint8Array(n * 4), tone = new Uint8Array(n * 4), tint = new Uint8Array(n * 4)
  // The colour of a stroke never mixes with the white next to it.
  const pure = [0, 1, 2].map(q => reach(on[q]!.map((v, i) => (fill[i]! > 0.3 && alpha[i]! > 0.9 ? v : 2)), w, h, 2, false))
  for (let i = 0; i < n; i++) {
    for (let q = 0; q < 3; q++) lines[i * 4 + q] = tone[i * 4 + q] = ink[q]!
    const c = [0, 1, 2].map(q => (pure[q]![i]! > 1 ? on[q]![i]! : pure[q]![i]!) * 255) as Rgb
    const grey = Math.max(...c) - Math.min(...c) < 26 || pale
    for (let q = 0; q < 3; q++) tint[i * 4 + q] = grey ? ink[q]! : Math.round(c[q]!)
    lines[i * 4 + 3] = Math.round(line[i]! * 255)
    tone[i * 4 + 3] = Math.round(255 * (1 - (1 - 0.5 * fill[i]!) * (1 - lead[i]!)))
    tint[i * 4 + 3] = Math.round(255 * (fill[i]! < 0.05 ? 0 : 1 - (1 - 0.55 * Math.min(1, fill[i]! * 1.3)) * (1 - strokes[i]!)))
  }
  return { lines, tone, tint }
}

// ---------------------------------------------------------------- pages

/** A page, copied with care: every letter stands where it stood and stays sharp, surfaces are hatched, pale grounds are paper. */
async function page(job: Job): Promise<Pencil> {
  const w = Math.round(job.w * SHARP), h = Math.round(job.h * SHARP), css = SHARP
  const y = await pixels(job.from, w, h, 'gray')
  const out = copyPage(y, w, h, css, job.ink)
  writePng(`${job.to}-copy.png`, w, h, 1, out)
  const one = { w, h, lines: `${job.to}-copy.png`, tone: `${job.to}-copy.png` }
  if (!job.before) return { sizes: [one] }
  // What is new on it, for the hand that writes it.
  const q = 2, sw = Math.round(job.w / q), sh = Math.round(job.h / q)
  const now = await pixels(job.from, sw, sh, 'gray'), was = await pixels(job.before, sw, sh, 'gray')
  let a = 1e9, b = 1e9, c = -1, d = -1
  for (let i = 0; i < now.length; i++) if (Math.abs(now[i]! - was[i]!) > 14) { const x = i % sw, r = (i - x) / sw; if (x < a) a = x; if (x > c) c = x; if (r < b) b = r; if (r > d) d = r }
  return { sizes: [one], ...(c < 0 ? {} : { fresh: [a * q, b * q, (c - a + 1) * q, (d - b + 1) * q] }) }
}
/** Dots of the copy for one CSS pixel. */
const SHARP = 2.5

export function copyPage(y: Uint8Array, w: number, h: number, css: number, ink: Rgb): Uint8Array {
  const n = w * h, d = new Float32Array(n)
  for (let i = 0; i < n; i++) d[i] = 1 - y[i]! / 255
  // The surface without its letters, and the letters without their surface.
  const r = Math.round(5 * css)
  const ground = blur(reach(reach(d, w, h, r, false), w, h, r, true), w, h, css * 0.6)
  const lead = hatching(ground, w, h, [{ angle: -52, gap: 5.2, from: 0.09, full: 0.5, thin: 0.26, wide: 0.62, o: 0.6, seed: 1 }, { angle: -45, gap: 4.6, from: 0.45, full: 0.85, thin: 0.35, wide: 0.75, o: 0.6, seed: 11 }], css)
  const black = ink[0] * 0.299 + ink[1] * 0.587 + ink[2] * 0.114, out = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const g = ground[i]!, t = d[i]! - g
    let a = g < 0.05 ? 0 : 1 - (1 - 0.62 * g) * (1 - lead[i]!)
    if (g > 0.62) a = Math.max(a, 0.86)
    // Letters and lines: a pale one is still a line somebody drew.
    if (t > 0.03) a = Math.max(a, clamp(Math.max(t * 1.2 + 0.12, step(0.03, 0.12, t) * 0.42)))
    else if (t < -0.12) a *= 1 - clamp(-t * 1.3)
    out[i] = Math.round(255 - a * (255 - black))
  }
  return out
}

// ---------------------------------------------------------------- the thread that draws

if (!isMainThread && workerData?.pencil) {
  for (const [k, job] of (workerData.pencil as Job[]).entries()) {
    try {
      parentPort!.postMessage({ k, pencil: await drawn(job) })
    } catch (err) {
      parentPort!.postMessage({ k, error: String((err as Error).message).slice(0, 200) })
    }
  }
}
