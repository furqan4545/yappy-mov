// Makes the copies of the real things for the 3D world. See dress.ts, and "real things" in kit/lib/3d.js, which shows them.
// Pages, faces and photos stay what they are: they glow on a screen or are printed on paper there. Two kinds need work first:
// - A logo gets a body. The browser draws every part of it by itself, the edge of each part is followed, and the 3D world cuts
//   these outlines out of thick material. So it works for every svg (strokes, gradients, cut-outs) and for a png with a clear ground.
// - A clip is cut into still pictures, because every frame of the film has to be drawable by itself, in any order.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ffmpeg, probe } from '../../exec.ts'
import { openChrome, type Tab } from './chrome.ts'
import type { Dress, DressInput } from './dress.ts'
import type { Real, RealState } from './types.ts'

/** What the 3D world finds in a state on top of its picture. */
export interface State3d extends RealState {
  /**
   * A logo as outlines, in widths of the logo: 0,0 is its middle, y goes up. Each part has its colour, how many parts lie under
   * it, and its lines [x, y, x, y, ...]: the outer one first, then its holes.
   */
  solid?: Part[]
  /** A logo: the ground it can be read on, and how much of it is nearly black (0 to 1), which gets lost on a dark wall. */
  ground?: string
  dark?: number
  /** A clip: its still pictures are <path>001.jpg to n, so many in a second. */
  stills?: { path: string; n: number; fps: number }
}
export interface Part {
  c: string
  up: number
  lines: number[][]
}

/** Seconds of a clip that are kept, and still pictures at most. A scene is much shorter. */
const CLIP = { seconds: 24, most: 300, side: 960 }
/** A photo straight from a camera is much bigger than any picture in the film. */
const PHOTO = 2400

export const dress: Dress = async o => {
  const name = (r: Real) => `assets/real/${r.id.replace(/[^\w.-]/g, '-')}-3d`
  mkdirSync(join(o.root, 'assets', 'real'), { recursive: true })
  /** One thing that can't be made is shown as it is, and the others go on. */
  const each = async (r: Real, work: (s: State3d) => Promise<void>) => {
    for (const s of r.states as State3d[]) {
      try {
        await work(s)
      } catch (err) {
        if (o.signal?.aborted) throw err
        console.error(`${r.id} keeps its own look: ${(err as Error).message.slice(0, 200)}`)
      }
    }
  }
  for (const r of o.reals) {
    if (r.kind === 'clip') await each(r, s => cutClip(o, s, name(r), r.seconds))
    else if (r.kind === 'photo' || r.kind === 'person') await each(r, s => smaller(o, s, `${name(r)}.jpg`))
  }
  const logos = o.reals.filter(r => r.kind === 'logo')
  if (!logos.length) return
  const chrome = await openChrome(o.signal)
  try {
    const tab = await chrome.tab()
    for (const r of logos) await each(r, s => cutOut(o, tab, s, `${name(r)}.png`))
  } finally {
    void chrome.close()
  }
}

async function cutClip(o: DressInput, s: State3d, path: string, known?: number): Promise<void> {
  const p = await probe(join(o.root, s.file))
  const seconds = Math.min(CLIP.seconds, known || p.duration)
  if (!(seconds > 0)) throw new Error('it has no length')
  const fps = Math.max(8, Math.min(30, Math.floor(CLIP.most / seconds)))
  mkdirSync(join(o.root, path), { recursive: true })
  await ffmpeg(['-t', String(seconds), '-i', join(o.root, s.file), '-an', '-vf', `fps=${fps},scale=w='min(${CLIP.side},iw)':h='min(${CLIP.side},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`, '-frames:v', String(CLIP.most), '-q:v', '4', join(o.root, path, '%03d.jpg')], { signal: o.signal, timeoutMs: 60_000 })
  const first = await probe(join(o.root, path, '001.jpg'))
  const n = Math.min(CLIP.most, Math.max(1, Math.floor(seconds * fps)))
  // The last picture can be missing when the clip ends a moment earlier than it says.
  let have = n
  while (have > 1 && !existsSync(join(o.root, path, `${String(have).padStart(3, '0')}.jpg`))) have--
  Object.assign(s, { w: first.width, h: first.height, look: `${path}/001.jpg`, stills: { path: `${path}/`, n: have, fps } } satisfies Partial<State3d>)
}

async function smaller(o: DressInput, s: State3d, to: string): Promise<void> {
  if (!s.w || !s.h) {
    const p = await probe(join(o.root, s.file))
    Object.assign(s, { w: p.width, h: p.height })
  }
  if (Math.max(s.w, s.h) <= PHOTO) return
  await ffmpeg(['-i', join(o.root, s.file), '-frames:v', '1', '-vf', `scale=${PHOTO}:${PHOTO}:force_original_aspect_ratio=decrease`, '-q:v', '2', join(o.root, to)], { signal: o.signal, timeoutMs: 30_000 })
  s.look = to
}

async function cutOut(o: DressInput, tab: Tab, s: State3d, to: string): Promise<void> {
  const file = join(o.root, s.file), vector = /\.svg$/i.test(s.file), raw = readFileSync(file)
  const type = vector ? 'svg+xml' : /\.jpe?g$/i.test(s.file) ? 'jpeg' : /\.webp$/i.test(s.file) ? 'webp' : 'png'
  const got = await tab.js(outlines, `data:image/${type};base64,${raw.toString('base64')}`, vector ? raw.toString('utf8') : '', s.w || 0, s.h || 0)
  writeFileSync(join(o.root, to), Buffer.from(got.png.slice(got.png.indexOf(',') + 1), 'base64'))
  Object.assign(s, { w: s.w || got.w, h: s.h || got.h, look: to, ground: got.ground, dark: got.dark, solid: got.solid } satisfies Partial<State3d>)
}

/** Runs inside the page. Draws every part of the logo by itself and follows its edge. */
async function outlines(url: string, svg: string, w0: number, h0: number): Promise<{ w: number; h: number; png: string; ground: string; dark: number; solid: Part[] }> {
  const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => {
    const i = new Image()
    i.onload = () => ok(i)
    i.onerror = () => no(new Error('the logo can not be drawn'))
    i.src = src
  })
  const whole = await load(url)
  const wide = w0 || whole.naturalWidth || 512, high = h0 || whole.naturalHeight || 512
  const sheet = (side: number) => {
    const k = side / Math.max(wide, high), c = document.createElement('canvas')
    c.width = Math.max(2, Math.round(wide * k))
    c.height = Math.max(2, Math.round(high * k))
    return { c, x: c.getContext('2d', { willReadFrequently: true })! }
  }
  // The picture of the whole logo, sharp enough to fill the frame. It is printed on things and lies on the front of the sign.
  const big = sheet(1600)
  big.x.imageSmoothingQuality = 'high'
  big.x.drawImage(whole, 0, 0, big.c.width, big.c.height)
  const png = big.c.toDataURL('image/png')

  const { c, x } = sheet(1000), W = c.width, H = c.height
  const drawn = (img: HTMLImageElement) => {
    x.clearRect(0, 0, W, H)
    x.drawImage(img, 0, 0, W, H)
    return x.getImageData(0, 0, W, H).data
  }
  const all = drawn(whole)
  let seen = 0, black = 0, light = 0
  for (let i = 0; i < all.length; i += 4) {
    if (all[i + 3]! < 128) continue
    const l = (0.2126 * all[i]! + 0.7152 * all[i + 1]! + 0.0722 * all[i + 2]!) / 255
    seen++
    light += l
    if (l < 0.22) black++
  }
  if (!seen) throw new Error('nothing can be seen on it')

  let parts: Uint8ClampedArray[] = [all]
  if (svg) {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
    const own = [...doc.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line, text, image, use')].filter(e => !e.closest('defs, clipPath, mask, symbol, pattern, marker')) as SVGElement[]
    if (own.length > 1 && own.length <= 60) {
      const alone: Uint8ClampedArray[] = []
      doc.documentElement.style.setProperty('visibility', 'hidden', 'important')
      for (const e of own) {
        e.style.setProperty('visibility', 'visible', 'important')
        alone.push(drawn(await load(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(doc))}`)))
        e.style.removeProperty('visibility')
      }
      parts = alone
    }
  }

  /** The edges of what is there, as closed lines with the inside on the left, in dots of the picture. */
  const edges = (d: Uint8ClampedArray) => {
    const a = (i: number, j: number) => (i < 0 || j < 0 || i >= W || j >= H ? 0 : d[(j * W + i) * 4 + 3]!)
    const R = W + 2, next = new Int32Array(2 * R * (H + 2)).fill(-1)
    const T = (i: number, j: number) => 2 * ((j + 1) * R + i + 1), L = (i: number, j: number) => T(i, j) + 1
    for (let j = -1; j < H; j++)
      for (let i = -1; i < W; i++) {
        const k = (a(i, j) > 127 ? 8 : 0) | (a(i + 1, j) > 127 ? 4 : 0) | (a(i + 1, j + 1) > 127 ? 2 : 0) | (a(i, j + 1) > 127 ? 1 : 0)
        if (k === 0 || k === 15) continue
        const t = T(i, j), b = T(i, j + 1), l = L(i, j), r = L(i + 1, j)
        const go = (p: number, q: number) => { next[p] = q }
        if (k === 8) go(l, t)
        else if (k === 4) go(t, r)
        else if (k === 2) go(r, b)
        else if (k === 1) go(b, l)
        else if (k === 7) go(t, l)
        else if (k === 11) go(r, t)
        else if (k === 13) go(b, r)
        else if (k === 14) go(l, b)
        else if (k === 12) go(l, r)
        else if (k === 3) go(r, l)
        else if (k === 9) go(b, t)
        else if (k === 6) go(t, b)
        else if (k === 5) (go(t, r), go(b, l))
        else (go(l, t), go(r, b))
      }
    // Where exactly the edge crosses between two dots.
    const spot = (e: number): [number, number] => {
      const n = e >> 1, i = (n % R) - 1, j = Math.floor(n / R) - 1, p = a(i, j), q = e & 1 ? a(i, j + 1) : a(i + 1, j), u = p === q ? 0.5 : (127.5 - p) / (q - p)
      return e & 1 ? [i + 0.5, j + 0.5 + u] : [i + 0.5 + u, j + 0.5]
    }
    const loops: [number, number][][] = []
    for (let s = 0; s < next.length; s++) {
      if (next[s]! < 0) continue
      const line: [number, number][] = []
      for (let e = s; next[e]! >= 0; ) {
        line.push(spot(e))
        const n = next[e]!
        next[e] = -1
        e = n
      }
      if (line.length > 8) loops.push(line)
    }
    return loops
  }
  const area = (p: [number, number][]) => p.reduce((s, [x1, y1], k) => { const [x2, y2] = p[(k + 1) % p.length]!; return s + x1 * y2 - x2 * y1 }, 0) / -2
  /** Leaves out every point that is not needed to stay this close to the edge. */
  const thin = (p: [number, number][], off: number) => {
    const keep = new Uint8Array(p.length)
    let far = 0
    p.forEach((q, k) => { if (Math.hypot(q[0] - p[0]![0], q[1] - p[0]![1]) > Math.hypot(p[far]![0] - p[0]![0], p[far]![1] - p[0]![1])) far = k })
    const line = [...p, p[0]!], todo: [number, number][] = [[0, far], [far, p.length]]
    keep[0] = keep[far] = 1
    while (todo.length) {
      const [s, e] = todo.pop()!, [ax, ay] = line[s]!, dx = line[e]![0] - ax, dy = line[e]![1] - ay, l = Math.hypot(dx, dy) || 1e-9
      let best = off, at = -1
      for (let k = s + 1; k < e; k++) {
        const v = Math.abs((line[k]![0] - ax) * dy - (line[k]![1] - ay) * dx) / l
        if (v > best) (best = v), (at = k)
      }
      if (at > 0) (keep[at] = 1), todo.push([s, at], [at, e])
    }
    return p.filter((_, k) => keep[k])
  }
  const inside = (q: [number, number], p: [number, number][]) => {
    let is = false
    for (let k = 0, n = p.length - 1; k < p.length; n = k++) {
      const [ax, ay] = p[k]!, [bx, by] = p[n]!
      if (ay > q[1] !== by > q[1] && q[0] < ((bx - ax) * (q[1] - ay)) / (by - ay) + ax) is = !is
    }
    return is
  }

  const cut = (off: number) => {
    const solid: Part[] = [], over = new Uint8Array(W * H)
    for (const d of parts) {
      let n = 0, r = 0, g = 0, b = 0
      const under = [0, 0, 0, 0, 0, 0, 0, 0]
      for (let i = 0; i < W * H; i++) {
        if (d[i * 4 + 3]! < 128) continue
        n++
        r += d[i * 4]!
        g += d[i * 4 + 1]!
        b += d[i * 4 + 2]!
        under[over[i]!]!++
      }
      if (n < 20) continue
      // What lies on something else stands out a little further.
      let up = 0
      for (let k = 1; k < 8; k++) if (under[k]! > n * 0.02) up = k
      for (let i = 0; i < W * H; i++) if (d[i * 4 + 3]! > 127) over[i] = Math.min(7, up + 1)
      const c = `#${[r, g, b].map(v => Math.round(v / n).toString(16).padStart(2, '0')).join('')}`
      const loops = edges(d).map(p => ({ p: thin(p, off), a: area(p) })).filter(q => Math.abs(q.a) > 14 && q.p.length > 2)
      const flat = (p: [number, number][]) => p.flatMap(([i, j]) => [Number(((i - W / 2) / W).toFixed(5)), Number(((H / 2 - j) / W).toFixed(5))])
      const outer = loops.filter(q => q.a > 0).map(q => ({ ...q, holes: [] as typeof loops }))
      for (const h of loops) {
        if (h.a > 0) continue
        const home = outer.filter(q => q.a > -h.a && inside(h.p[0]!, q.p)).sort((m, k) => m.a - k.a)[0]
        home?.holes.push(h)
      }
      for (const q of outer) solid.push({ c, up, lines: [flat(q.p), ...q.holes.map(h => flat(h.p))] })
    }
    return solid
  }
  let solid = cut(0.35)
  // A drawing full of tiny things would only cost time.
  for (const off of [0.8, 1.6]) if (solid.reduce((n, p) => n + p.lines.reduce((m, l) => m + l.length / 2, 0), 0) > 6000) solid = cut(off)
  return { w: wide, h: high, png, ground: light / seen > 0.62 ? '#171a20' : '#f3f1ec', dark: black / seen, solid }
}
