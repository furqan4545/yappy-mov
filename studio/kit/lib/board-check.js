// Looks at a finished stage (board.js) with numbers instead of eyes: where does nothing happen, which words lie on each other, does
// the finger miss, is something cut off? Nothing is drawn for it. All places are measured in dots of the picture, after the camera.
// BoardCheck.run(B, seconds) gives { quiet: [{ from, to }], hollow: [{ from, to, where }], faults: ["12.4 s: …"] }. The studio runs it, see stage/inspect.ts.
(function () {
  const { PI, abs, min, max, hypot, sin, cos, ceil, floor, round } = Math
  const STEP = 0.05
  const W = 1080
  const H = 1920

  // What counts as something happening. Everything on the stage floats up to 15 dots a second, so that is nothing.
  const MOVES = 45 // dots a second: 40 dots within the time that nothing may happen
  const FAR = 40 // dots
  const PUSH = 400_000 // visible dots times the way they go: a small tag that travels 40, a badge that travels 100
  const APPEARS = 120 // to come or go is worth as much as this way
  const QUIET = 0.9 // seconds

  // When something is a fault.
  const EDGE = 8
  const EMPTY = 0.06
  // The whole height is used. A quarter of the picture with less than this in it is empty, and nobody looks at that for longer than this.
  const QUARTER = 0.09
  const HOLLOW = 1
  // A film that was begun with an older stage keeps its own.
  const { MID = 700, WORDS = 1322 } = window.Board
  const CAMERA = 700
  const LIGHT = 0.36 // white letters on something brighter than this can't be read
  const MISS = 60

  const sum = a => a.reduce((x, y) => x + y, 0)
  const at2 = n => (round(n * 100) / 100).toFixed(2).replace(/0$/, '')

  // ---------------------------------------------------------------- places

  /** Four corners, one after the other: [x, y, x, y, …]. */
  const corners = (x, y, w, h, r = 0) => {
    const c = cos((r * PI) / 180) / 2
    const s = sin((r * PI) / 180) / 2
    const [ax, ay, bx, by] = [w * c, w * s, -h * s, h * c]
    return [x - ax - bx, y - ay - by, x + ax - bx, y + ay - by, x + ax + bx, y + ay + by, x - ax + bx, y - ay + by]
  }
  const PICTURE = [0, 0, W, 0, W, H, 0, H]
  const area = p => {
    let a = 0
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]
    return abs(a) / 2
  }
  const boxOf = p => {
    const b = [Infinity, Infinity, -Infinity, -Infinity]
    for (let i = 0; i < p.length; i += 2) (b[0] = min(b[0], p[i])), (b[1] = min(b[1], p[i + 1])), (b[2] = max(b[2], p[i])), (b[3] = max(b[3], p[i + 1]))
    return b
  }
  const within = p => {
    const b = boxOf(p)
    return b[0] >= 0 && b[1] >= 0 && b[2] <= W && b[3] <= H
  }
  /** What two shapes with straight sides have in common. */
  const both = (p, q) => {
    let out = p
    for (let i = 0; i < q.length && out.length; i += 2) {
      const [ax, ay] = [q[i], q[i + 1]]
      const [bx, by] = [q[(i + 2) % q.length], q[(i + 3) % q.length]]
      const side = (x, y) => (bx - ax) * (y - ay) - (by - ay) * (x - ax)
      const next = []
      for (let k = 0; k < out.length; k += 2) {
        const [cx, cy] = [out[k], out[k + 1]]
        const [dx, dy] = [out[(k + 2) % out.length], out[(k + 3) % out.length]]
        const [c, d] = [side(cx, cy), side(dx, dy)]
        if (c >= 0) next.push(cx, cy)
        if (c >= 0 !== d >= 0) next.push(cx + ((dx - cx) * c) / (c - d), cy + ((dy - cy) * c) / (c - d))
      }
      out = next
    }
    return out
  }
  const seenOf = p => (within(p) ? area(p) : area(both(p, PICTURE)))
  const holds = (p, x, y) => {
    for (let i = 0, j = 6; i < 8; j = i, i += 2) if ((p[i] - p[j]) * (y - p[j + 1]) - (p[i + 1] - p[j + 1]) * (x - p[j]) < 0) return false
    return true
  }
  /** The farthest any corner went. */
  const wayOf = (p, q) => {
    let d = 0
    for (let i = 0; i < 8; i += 2) d = max(d, hypot(p[i] - q[i], p[i + 1] - q[i + 1]))
    return d
  }
  /** How far a point is from a shape, 0 inside it. */
  const gapTo = (p, x, y) => {
    if (holds(p, x, y)) return 0
    let d = Infinity
    for (let i = 0, j = 6; i < 8; j = i, i += 2) {
      const [ex, ey] = [p[i] - p[j], p[i + 1] - p[j + 1]]
      const k = max(0, min(1, ((x - p[j]) * ex + (y - p[j + 1]) * ey) / (ex * ex + ey * ey || 1)))
      d = min(d, hypot(x - p[j] - k * ex, y - p[j + 1] - k * ey))
    }
    return d
  }

  // ---------------------------------------------------------------- brightness

  const linear = v => ((v /= 255), v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const shine = (r, g, b) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
  /** [how bright, how solid] of a colour in the way the browser writes it. */
  const paint = css => {
    const c = /rgba?\(([^)]+)\)/.exec(css || '')
    if (!c) return null
    const [r, g, b, a = 1] = c[1].split(/[\s,/]+/).filter(Boolean).map(Number)
    return [shine(r, g, b), a]
  }
  const grids = new Map()
  /** The same for a place in a picture, 0 to 1 each way. A picture that can't be read gives nothing. */
  const inPicture = (img, u, v) => {
    if (u < 0 || v < 0 || u >= 1 || v >= 1) return null
    const key = img.src
    if (!grids.has(key)) {
      let grid = null
      try {
        if (img.complete && img.naturalWidth) {
          const c = document.createElement('canvas')
          c.width = 48
          c.height = max(1, min(400, round((48 * img.naturalHeight) / img.naturalWidth)))
          const g = c.getContext('2d', { willReadFrequently: true })
          g.drawImage(img, 0, 0, c.width, c.height)
          grid = { w: c.width, h: c.height, d: g.getImageData(0, 0, c.width, c.height).data }
        }
      } catch {}
      grids.set(key, grid)
    }
    const g = grids.get(key)
    if (!g) return null
    const i = (floor(v * g.h) * g.w + floor(u * g.w)) * 4
    return [shine(g.d[i], g.d[i + 1], g.d[i + 2]), g.d[i + 3] / 255]
  }

  // ---------------------------------------------------------------- one thing over time

  /** Follows one thing or one part of it and writes down when it really does something. */
  class Trail {
    /** `patience`: for how many pictures it may pause and still be on the same way. Letters come one by one. */
    constructor(events, id, patience = 0) {
      Object.assign(this, { events, id, patience, last: null, run: null, still: 0 })
    }
    /** p: its corners, o: how visible, seen: how many dots of it can be seen. No p: it is not there. `turned`: it looks different now. */
    add(t, p, o, seen, turned) {
      const a = this.last
      if (!a) {
        if (p) this.last = { t, p, o, seen }
        // What is there from the first picture on has not come.
        if (p && t > 0) this.step(t - STEP, t, p, p, 0, o, seen)
        return
      }
      if (!p) {
        this.step(a.t, t, a.p, a.p, a.o, 0, a.seen)
        this.end()
        this.last = null
        return
      }
      const goes = wayOf(p, a.p) / (t - a.t) >= MOVES || abs(o - a.o) > 0.06 || turned
      if (goes) this.step(a.t, t, a.p, p, a.o, o, max(a.seen, seen), turned)
      else if (++this.still > this.patience) this.end()
      this.last = { t, p, o, seen }
    }
    step(from, to, p, q, o, o2, seen, turned) {
      this.run ||= { from, to, p, o, way: 0, fade: 0, seen: 0 }
      const r = this.run
      this.still = 0
      r.to = to
      r.way = max(r.way, wayOf(q, r.p))
      r.fade = max(r.fade, abs(o2 - r.o), turned ? 0.4 : 0)
      r.seen = max(r.seen, seen)
    }
    end() {
      const r = this.run
      this.run = null
      if (r && (r.way >= FAR || r.fade >= 0.3) && r.seen * (r.way + APPEARS * r.fade) >= PUSH) this.events.push({ from: r.from, to: r.to, id: this.id })
    }
  }

  /** Follows everything inside a box that changes by itself: badges, layers, pages that turn, letters, numbers, bars. */
  class Inside {
    /** `roots`: only these parts of the box and what is in them. */
    constructor(events, id, box, roots) {
      Object.assign(this, { events, id, box, roots, all: box.getElementsByTagName('*'), parts: [], count: -1 })
    }
    static face(e) {
      if (e instanceof SVGElement && !e.firstElementChild) return e.outerHTML
      return e.style.cssText + (e.firstElementChild ? '' : e.textContent)
    }
    static shown(e) {
      const s = e.style
      return s.display === 'none' || s.visibility === 'hidden' ? 0 : s.opacity === '' ? 1 : +s.opacity
    }
    /** The place it takes. A page has no height of its own, only its pictures have. */
    static room(e) {
      const r = e.getBoundingClientRect()
      if ((r.width >= 1 && r.height >= 1) || !e.firstElementChild) return r
      const all = [...e.children].map(c => c.getBoundingClientRect())
      const [left, top] = [min(...all.map(c => c.left)), min(...all.map(c => c.top))]
      return { left, top, width: max(...all.map(c => c.right)) - left, height: max(...all.map(c => c.bottom)) - top }
    }
    /** `size`: how big a dot of the box is in the picture. `dots` says how many dots of a rectangle in the box can be seen. */
    look(t, size, dots) {
      if (this.all.length !== this.count) {
        const had = new Map(this.parts.map(x => [x.e, x]))
        const every = this.roots ? this.roots().flatMap(e => [e, ...e.querySelectorAll('*')]) : [...this.all]
        this.parts = every.filter(e => !e.closest('defs,mask,style')).map(e => had.get(e) || { e, face: null, trail: null, still: 0 })
        this.count = this.all.length
      }
      let other = false
      let base = null
      for (const x of this.parts) {
        const face = Inside.face(x.e)
        const changed = x.face !== null && x.face !== face
        const words = changed && !x.e.firstElementChild ? x.e.textContent : null
        x.face = face
        if (changed) other = true
        // Only what has ever changed is measured, and only until it rests.
        if (!changed && !x.trail) {
          x.words = x.words ?? (x.e.firstElementChild ? null : x.e.textContent)
          if (x.first === undefined) x.first = Inside.shown(x.e)
          continue
        }
        if (!changed && x.still > 3) continue
        x.still = changed ? 0 : x.still + 1
        base ||= this.box.getBoundingClientRect()
        const r = Inside.room(x.e)
        const [x0, y0] = [r.left - base.left, r.top - base.top]
        const room = [x0 + r.width / 2, y0 + r.height / 2, r.width, r.height]
        const seen = dots(x0, y0, r.width, r.height)
        x.trail ||= new Trail(this.events, this.id, 3)
        // Its way inside the box. That the box itself moves or grows, or the camera comes closer, is followed elsewhere.
        if (!x.trail.run) {
          x.size = size
          if (x.trail.last) x.trail.last.p = corners(...x.room.map(v => v * size))
        }
        x.room = room
        const p = corners(...room.map(v => v * x.size))
        x.trail.last ||= { p, o: x.first ?? 0, seen }
        x.trail.last.t = t - STEP
        const turned = changed && ((words !== null && words !== x.words) || (x.e instanceof SVGElement && !x.e.firstElementChild && wayOf(p, x.trail.last.p) < 1))
        x.words = words ?? x.words
        x.trail.add(t, p, Inside.shown(x.e), seen, turned)
      }
      return other
    }
    end() {
      for (const x of this.parts) x.trail?.end()
    }
  }

  /** Where words stand in a box, in its own dots, measured from its middle. */
  function wordsIn(box, w, h) {
    const base = box.getBoundingClientRect()
    const out = []
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    for (let n = walk.nextNode(); n && out.length < 80; n = walk.nextNode()) {
      if (!n.data.trim()) continue
      let o = 1
      for (let e = n.parentElement; e && e !== box; e = e.parentElement) o *= Inside.shown(e)
      if (o < 0.4) continue
      range.selectNodeContents(n)
      for (const r of range.getClientRects()) {
        // A line box is higher than its letters.
        const low = r.height * 0.18
        if (r.width > 4) out.push([r.left - base.left - w / 2, r.top - base.top - h / 2 + low, r.width, r.height - low * 2])
      }
    }
    return out
  }

  // ---------------------------------------------------------------- the check

  function run(B, seconds) {
    const length = min(seconds, B.length || seconds)
    const n = max(1, ceil(seconds / STEP))
    const time = k => min(k * STEP, seconds)
    // After its own end the film stands still.
    const film = k => min(time(k), length)
    const events = []
    const faults = []
    const fault = (t, text) => faults.push({ t, text: `${at2(t)} s: ${text}` })

    const cam = []
    for (let k = 0; k <= n; k++) {
      const t = film(k)
      const [x, vx] = B.cam.x.at(t)
      const [y, vy] = B.cam.y.at(t)
      const [z, vz] = B.cam.z.at(t)
      const [r, vr] = B.cam.r ? B.cam.r.at(t) : [0, 0]
      cam.push({ x, y, z, r, vx, vy, vz, vr, c: cos((r * PI) / 180), s: sin((r * PI) / 180) })
    }
    const camAt = t => {
      const r = B.cam.r ? B.cam.r.v(t) : 0
      return { x: B.cam.x.v(t), y: B.cam.y.v(t), z: B.cam.z.v(t), c: cos((r * PI) / 180), s: sin((r * PI) / 180) }
    }
    /** From the stage into the picture. */
    const see = (c, p) => {
      const out = new Array(p.length)
      for (let i = 0; i < p.length; i += 2) {
        const [x, y] = [(p[i] - c.x) * c.z, (p[i + 1] - c.y) * c.z]
        out[i] = 540 + x * c.c - y * c.s
        out[i + 1] = MID + x * c.s + y * c.c
      }
      return out
    }
    const poseAt = (th, t, c) => {
      const q = th.pose(t)
      return { q, p: see(c, corners(q.x, q.y, q.w * q.s, q.h * q.s, q.r)) }
    }
    /** A rectangle on a thing, measured from its middle, in the picture. */
    const part = ({ k, q }, x, y, w, h) => {
      const [dx, dy] = [(x + w / 2) * q.s, (y + h / 2) * q.s]
      const [c, s] = [cos((q.r * PI) / 180), sin((q.r * PI) / 180)]
      return see(cam[k], corners(q.x + dx * c - dy * s, q.y + dx * s + dy * c, w * q.s, h * q.s, q.r))
    }
    const depth = (th, t) => {
      let z = th.z
      for (const k of th.zs || []) if (t >= k.at) z = k.z
      return z
    }

    // Everything is measured in the stage's own dots.
    B.world.style.transform = 'none'

    // Which things are there at each moment, where, and whether they rest.
    const now = Array.from({ length: n + 1 }, () => [])
    const paths = new Map()
    for (const th of B.order) {
      const path = []
      paths.set(th, path)
      const box = th.box
      // A few kinds are always the same and have nothing inside that changes.
      const inner = th.draws && th.draws.length ? new Inside(events, th.id, box) : null
      const ownWords = !/^(tile|emoji|screen|tag)$/.test(th.kind) && box.textContent.trim()
      let words = null
      const old = box.style.transform
      let ready = false
      for (let k = 0; k <= n; k++) {
        const t = film(k)
        if (th.k && th.k.o.v(t) < 0.02) {
          if (path[k - 1]) inner?.end()
          path.push(null)
          continue
        }
        const { q, p } = poseAt(th, t, cam[k])
        const o = max(0, min(1, q.o))
        const seen = o < 0.02 ? 0 : seenOf(p)
        const me = { th, k, t, p, q, o, seen, full: area(p), z: depth(th, t), soft: th.dim ? th.dim.v(t) > 1.5 : false, words: null, slow: false, rest: false }
        if (inner || ownWords) {
          if (!ready) {
            box.style.display = 'block'
            box.style.transform = 'none'
            ready = true
          }
          if (th.sized) (box.style.width = `${q.w}px`), (box.style.height = `${q.h}px`)
          for (const d of th.draws || []) d(t, q)
          const other = inner ? inner.look(time(k), q.s * cam[k].z, (x, y, w, h) => min(seen, seenOf(part(me, x - q.w / 2, y - q.h / 2, w, h))) * o) : false
          if (ownWords) {
            if (other || !words) words = wordsIn(box, q.w, q.h)
            me.words = words
          }
        }
        path.push(me)
        if (o >= 0.1 && seen > 0) now[k].push(me)
      }
      inner?.end()
      if (ready) box.style.transform = old
      // It rests when it is still about there two pictures later. A little "yes" in between is no way.
      path.forEach((me, k) => {
        const [a, b] = [path[max(0, k - 2)], path[min(n, k + 2)]]
        if (!me || !a || !b || wayOf(a.p, b.p) > 25 || wayOf(a.p, me.p) > 25) return
        me.slow = min(a.o, b.o, me.o) > 0.3
        me.rest = min(a.o, b.o, me.o) > 0.6 && !me.soft
      })
    }

    /** How much of it is not hidden behind something solid. */
    const free = me => {
      const over = now[me.k].filter(x => x.z > me.z && x.o > 0.9 && x.th.kind !== 'emoji')
      if (!over.length) return 1
      let open = 0
      const p = me.p
      for (const u of [0.1, 0.5, 0.9])
        for (const v of [0.12, 0.5, 0.88]) {
          const x = p[0] + (p[2] - p[0]) * u + (p[6] - p[0]) * v
          const y = p[1] + (p[3] - p[1]) * u + (p[7] - p[1]) * v
          if (!over.some(o => holds(o.p, x, y))) open++
        }
      return open / 9
    }
    for (const [th, path] of paths) {
      const trail = new Trail(events, th.id)
      for (const [k, me] of path.entries()) {
        if (!me || me.o < 0.1 || !me.seen) {
          trail.add(time(k), null)
          continue
        }
        const a = trail.last
        const goes = !a || wayOf(me.p, a.p) / STEP >= MOVES || abs(me.o - a.o) > 0.06
        trail.add(time(k), me.p, me.o, goes ? me.seen * free(me) : a.seen)
      }
      trail.end()
    }

    // Lines, pointers and whatever else lives on the stage without being one of its things.
    const own = new Set(B.order.map(th => th.box))
    const rows = [...B.lines.querySelectorAll('g')].map(g => ({ g, line: g.querySelector(':scope > path'), ends: null, gone: null, since: null }))
    const loose = new Inside(events, 'stage', B.world, () => [...B.world.children].filter(e => e !== B.lines && !own.has(e)))
    const ends = d => {
      const v = (d || '').match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) || []
      return v.length < 4 ? null : [v.slice(0, 2), v.slice(-2)]
    }
    for (let k = 0; k <= n; k++) {
      const t = film(k)
      for (const l of B.links) l(t)
      loose.look(time(k), cam[k].z, (x, y, w, h) => seenOf(see(cam[k], corners(x + w / 2, y + h / 2, w, h))))
      for (const row of rows) {
        const on = +row.g.style.opacity > 0.5 && row.g.style.visibility !== 'hidden'
        if (!on) {
          row.since = row.gone = null
          continue
        }
        const d = ends(row.line?.getAttribute('d'))
        if (!d) continue
        if (row.since === null) {
          row.since = t
          const p = see(cam[k], [...d[0], ...d[1]])
          // A line that is drawn is something that happens, as long as it takes.
          if (hypot(p[0] - p[2], p[1] - p[3]) > 150) events.push({ from: t - STEP, to: t + 0.35, id: 'line' })
        }
        // The line does not say what it ties together, but it begins and ends exactly in the middle of those two.
        row.ends ||= d.map(([x, y]) => B.order.filter(th => {
          const q = th.pose(t)
          return abs(q.x - x) < 0.02 && abs(q.y - y) < 0.02
        }))
        const lost = row.ends.map(list => list.length > 0 && list.every(th => {
          const me = paths.get(th)[k]
          return !me || me.o < 0.15 || me.seen < me.full * 0.1
        }))
        if (!lost.includes(true)) row.gone = null
        else {
          row.gone ??= { from: t, told: false }
          if (!row.gone.told && t - row.gone.from > 0.2 - 1e-6) {
            row.gone.told = true
            const names = row.ends.map(l => l[0]?.id ?? '?')
            fault(row.gone.from, `the line from "${names[0]}" to "${names[1]}" is shown while "${names[lost.indexOf(true)]}" is not there.`)
          }
        }
      }
    }
    loose.end()

    // ------------------------------------------------------------ the finger

    const hands = [...B.world.children].filter(e => !own.has(e) && !e.id && +e.style.zIndex >= 900 && e.querySelector('svg'))
    const tipAt = (t, near) => {
      for (const l of B.links) l(t)
      let best = null
      for (const e of hands) {
        const m = /translate\((-?[\d.e-]+)px, ?(-?[\d.e-]+)px\)/.exec(e.style.transform)
        if (!m || +e.style.opacity < 0.3) continue
        const p = { x: +m[1] + 12, y: +m[2] + 8 }
        const d = near ? hypot(p.x - near.x, p.y - near.y) : 0
        if (!best || d < best.d) best = { ...p, d }
      }
      return best
    }
    const pages = B.order.filter(th => th.presses && th.spot)
    const pressed = pages.flatMap(th => th.presses.map(p => ({ th, at: p.at, r: p.r, met: false })))
    for (const h of B.hands || []) {
      if (h.at > seconds) continue
      const tip = tipAt(h.at, h) || { x: h.x + 12, y: h.y + 8 }
      const c = camAt(h.at)
      const [x, y] = see(c, [tip.x, tip.y])
      events.push({ from: h.at - 0.05, to: h.at + 0.2, id: 'press' })
      const places = pressed.filter(p => abs(p.at - h.at) <= 0.15).map(p => {
        p.met = true
        const s = p.th.spot(p.r, h.at)
        return { name: `the place on "${p.th.id}" that is pressed`, d: gapTo(see(c, corners(s.x, s.y, s.w, s.h, p.th.pose(h.at).r)), x, y) }
      })
      if (!places.length) {
        const there = B.order.filter(th => th.k.o.v(h.at) > 0.3).map(th => ({ th, d: gapTo(poseAt(th, h.at, c).p, x, y) }))
        // What answers with a little "yes" is what was meant.
        const says = there.filter(({ th }) => th.kicks.some(k => k.ds && k.at - h.at > -0.1 && k.at - h.at < 0.25))
        for (const { th, d } of says.length ? says : there) places.push({ name: `"${th.id}"`, d })
      }
      const best = places.sort((a, b) => a.d - b.d)[0]
      if (!best) fault(h.at, 'the pointer presses where nothing is.')
      else if (best.d > MISS) fault(h.at, `the pointer presses ${round(best.d)} dots away from ${best.name}.`)
    }
    for (const p of pressed) {
      if (p.at > seconds) continue
      events.push({ from: p.at - 0.05, to: p.at + 0.2, id: p.th.id })
      const tip = p.met ? null : tipAt(p.at)
      if (!tip) continue
      const near = B.hands.filter(h => abs(h.at - p.at) < 1).sort((a, b) => abs(a.at - p.at) - abs(b.at - p.at))[0]
      if (near) {
        fault(p.at, `a place on "${p.th.id}" is pressed, but the pointer presses at ${at2(near.at)} s. Both need the same moment.`)
        continue
      }
      const c = camAt(p.at)
      const s = p.th.spot(p.r, p.at)
      const d = gapTo(see(c, corners(s.x, s.y, s.w, s.h, p.th.pose(p.at).r)), ...see(c, [tip.x, tip.y]))
      if (d > MISS) fault(p.at, `a place on "${p.th.id}" is pressed while the pointer is ${round(d)} dots away.`)
    }

    // ------------------------------------------------------------ nothing happens

    const quiet = []
    let done = 0
    for (const e of events.sort((a, b) => a.from - b.from)) {
      if (e.from - done > QUIET) quiet.push({ from: done, to: e.from })
      done = max(done, e.to)
    }
    if (seconds - done > QUIET) quiet.push({ from: done, to: seconds })
    if (B.paper) {
      // A person who gestures and a clip that plays are something to look at too, for a while.
      const lives = k => now[k].some(me => (me.th.kind === 'person' || me.th.film) && me.o > 0.5 && me.seen > 250_000)
      const calm = quiet.splice(0).filter(q => {
        const ks = Array.from({ length: max(1, floor((q.to - q.from) / STEP)) }, (_, i) => min(n, ceil(q.from / STEP) + i))
        return q.to - q.from > (ks.filter(lives).length > ks.length * 0.8 ? 2.6 : 1.3)
      })
      quiet.push(...calm)
    }

    /** Collects how long something is true without a break. */
    const stretches = () => {
      const open = new Map()
      const out = []
      return {
        mark(key, k, data) {
          const s = open.get(key)
          if (s && k - s.last <= 2) (s.last = k), (s.data = data ?? s.data)
          else {
            if (s) out.push(s)
            open.set(key, { key, first: k, last: k, data })
          }
        },
        all: long => [...out, ...open.values()].map(s => ({ ...s, long: (s.last - s.first) * STEP })).filter(s => s.long > long + 1e-6),
        /** Only the longest one of each: the same thing is not told twice. */
        longer(long) {
          const best = new Map()
          for (const s of this.all(long)) if (!(best.get(s.key)?.long >= s.long)) best.set(s.key, s)
          return [...best.values()]
        },
      }
    }

    // ------------------------------------------------------------ words on words, words cut off

    const kind = th => (/^(tag|card|screen|tile|photo)$/.test(th.kind) ? `the ${th.kind === 'screen' ? 'page' : th.kind} "${th.id}"` : `"${th.id}"`)
    /** The places of the letters in the picture. */
    const letters = me => {
      const { q, th } = me
      if (th.kind === 'tag') {
        // A tag is as high as 1.95 letters and has 0.75 of one free on both sides.
        const size = th.p.h / 1.95
        return [[-q.w / 2 + size * 0.7, -size * 0.4, q.w - size * 1.4, size * 0.8]]
      }
      return me.words || []
    }
    const lettersAt = me => (me.letters ||= letters(me).map(r => part(me, ...r)))
    const written = me => me.th.kind === 'tag' || (me.words && me.words.length > 0)
    const over = stretches()
    const cut = stretches()
    for (let k = 1; k <= n; k++) {
      const texts = now[k].filter(me => me.rest && written(me)).sort((a, b) => a.z - b.z)
      for (let i = 0; i < texts.length; i++)
        for (let j = i + 1; j < texts.length; j++) {
          const [low, top] = [texts[i], texts[j]]
          const [a, b] = [boxOf(low.p), boxOf(top.p)]
          if (a[0] > b[2] || b[0] > a[2] || a[1] > b[3] || b[1] > a[3]) continue
          const all = lettersAt(low)
          const hit = sum(all.map(p => area(both(p, top.p))))
          if (hit > 0.04 * sum(all.map(area)) && hit > 250) over.mark(`${top.th.id}\n${low.th.id}`, k, [top, low])
        }
      for (const me of now[k]) {
        if (!me.rest || !(written(me) || me.th.kind === 'screen') || within(me.p)) continue
        const b = boxOf(me.p)
        const out = [['left', -b[0]], ['right', b[2] - W], ['upper', -b[1]], ['lower', b[3] - H]].sort((x, y) => y[1] - x[1])[0]
        // A page is meant to run out of the lower edge, and one that is bigger than the picture out of all of them.
        if (me.th.kind === 'screen' && (out[0] === 'lower' || b[2] - b[0] > W || b[3] - b[1] > H || out[1] < 40)) continue
        if (out[1] > EDGE) cut.mark(`${me.th.id}\n${out[0]}`, k, out[1])
      }
    }
    for (const s of over.longer(0.4)) fault(time(s.first), `${kind(s.data[0].th)} lies on the words of ${kind(s.data[1].th)} for ${s.long.toFixed(1)} seconds.`)
    for (const s of cut.longer(0.3)) {
      const [id, side] = s.key.split('\n')
      fault(time(s.first), `${kind(B.things.get(id))} is cut off by the ${side} edge of the picture (${round(s.data)} dots) for ${s.long.toFixed(1)} seconds.`)
    }

    // ------------------------------------------------------------ behind the caption

    const colours = [...(B.art.firstElementChild?.style.background || '').matchAll(/rgba?\([^)]+\)/g)].map(m => paint(m[0])[0])
    const ground = colours.length ? (colours[0] + colours[colours.length - 1] * 2) / 3 : 0.05
    if (B.said.length && !B.paper && ground > LIGHT) fault(0, 'the ground is so bright that the white words of the caption can’t be read.')
    // Where each word of a caption stands. Without them the whole strip counts.
    const plain = s => s.replace(/\s/g, '')
    const lines = B.said.map((ph, i) => {
      const box = [...B.front.children].find(e => plain(e.textContent) === plain(ph.words.map(w => w[0]).join('')))
      const words = box ? [...box.querySelectorAll('span')].map((e, j) => ({ at: ph.words[j]?.[1] ?? ph.from, x: box.offsetLeft + e.offsetLeft, y: box.offsetTop + e.offsetTop, w: e.offsetWidth, h: e.offsetHeight })).filter(w => w.w) : []
      return { ph, to: min(ph.to, B.said[i + 1]?.from ?? Infinity), words: words.length ? words : [{ at: ph.from, x: 60, y: WORDS, w: 960, h: 198 }] }
    })
    /** How bright and how solid a thing is at one point of the picture. */
    const lookAt = (me, x, y) => {
      const { th, q, p } = me
      const [ux, uy, vx, vy] = [p[2] - p[0], p[3] - p[1], p[6] - p[0], p[7] - p[1]]
      const u = ((x - p[0]) * ux + (y - p[1]) * uy) / (ux * ux + uy * uy || 1)
      const v = ((x - p[0]) * vx + (y - p[1]) * vy) / (vx * vx + vy * vy || 1)
      if (u < 0 || v < 0 || u > 1 || v > 1) return null
      if (/^(emoji|photo)$/.test(th.kind)) {
        // A clip can't be looked into, so nothing is said about it.
        const img = th.box.querySelector('img')
        return img && inPicture(img, u, v)
      }
      const flat = paint(th.box.style.background || th.box.style.backgroundColor) || [1, th.kind === 'screen' ? 1 : 0]
      if (th.kind !== 'screen' || !th.page) return flat
      const f = (q.w / th.W) * th.zoom.v(me.t)
      const sheet = [...th.page.children].find(e => e.tagName === 'IMG')
      return (sheet && inPicture(sheet, (u * q.w) / f / th.W + th.across.v(me.t) / th.W, (v * q.h / f + th.scroll.v(me.t)) / parseFloat(sheet.style.height))) || flat
    }
    const behind = stretches()
    // On paper the words are black or white, whatever stands behind them, and lie on a breath of paper by themselves.
    for (const { ph, to, words } of B.paper ? [] : lines)
      for (let k = max(1, ceil(ph.from / STEP)); k <= n && time(k) < to; k++) {
        const t = time(k)
        if ((B.plates || []).some(p => ph.from < p.until - 0.05 && ph.to > p.from + 0.05)) break
        const said = words.filter(w => t >= w.at)
        const under = now[k].filter(me => me.slow && boxOf(me.p)[3] > WORDS).sort((a, b) => a.z - b.z)
        if (!said.length || !under.length) continue
        let all = 0
        let bright = 0
        const who = new Map()
        for (const w of said)
          for (let y = w.y + w.h * 0.25; y < w.y + w.h * 0.9; y += 16)
            for (let x = w.x + 6; x < w.x + w.w; x += 16) {
              all++
              let l = ground
              let top = null
              let clash = false
              for (const me of under) {
                const c = lookAt(me, x, y)
                if (!c) continue
                const a = c[1] * me.o
                l = l * (1 - a) + c[0] * a
                if (a > 0.25) (top = me), (clash = written(me) && lettersAt(me).some(p => holds(p, x, y)))
              }
              // Letters on letters are worse than letters on something bright.
              // The dark breath around the letters takes away a good part of the light.
              if (top && (l * 0.6 + ground * 0.4 > LIGHT || clash)) (bright += clash ? 3 : 1), who.set(top.th.id, (who.get(top.th.id) || 0) + 1)
            }
        if (bright > all * 0.12) behind.mark(ph, k, [...who].sort((a, b) => b[1] - a[1])[0][0])
      }
    for (const s of behind.longer(0.5)) fault(time(s.first), `${kind(B.things.get(s.data))} rests behind the caption "${s.key.words.map(w => w[0]).join(' ')}" for ${s.long.toFixed(1)} seconds, so its white words can’t be read. Give them a dark plate there (B.plate), put something darker in front of it, or let it end above y ${WORDS - 30}.`)

    // ------------------------------------------------------------ comes and goes

    const short = []
    for (const [th, path] of paths) {
      const there = t => {
        const { q, p } = poseAt(th, t, camAt(t))
        return q.o >= 0.2 && seenOf(p) > area(p) * 0.25 && area(p) > 3000
      }
      for (let k = 1; k <= n; k++) {
        const is = j => path[j] && path[j].o >= 0.2 && path[j].seen > path[j].full * 0.25 && path[j].full > 3000
        if (!is(k) || is(k - 1)) continue
        let e = k
        while (e < n && is(e + 1)) e++
        // Up to here it is only known to a twentieth of a second.
        if (e < n && (e - k) * STEP < 0.4) {
          let [a, b] = [time(k), time(e)]
          while (a > time(k - 1) && there(a - 0.01)) a -= 0.01
          while (b < time(e + 1) && there(b + 0.01)) b += 0.01
          if (b - a < 0.35) short.push({ a, long: b - a, th })
        }
        k = e
      }
      const keys = th.k?.o.keys || []
      keys.forEach((key, i) => {
        const next = keys[i + 1]
        if (!i || !key.jump || key.v > 0.05 || !next || next.v < 0.2 || next.at - key.at > 0.01 || key.at > seconds) return
        const before = key.at - 0.01
        const { q, p } = poseAt(th, before, camAt(before))
        if (q.o > 0.3 && seenOf(p) > 0) fault(key.at, `${kind(th)} is asked to come, but it is still there, so it jumps. Let it go first, or use to().`)
      })
    }

    short.sort((x, y) => x.a - y.a)
    for (let i = 0; i < short.length; ) {
      // Many of a kind are one mistake.
      let e = i + 1
      while (e < short.length && short[e].a - short[e - 1].a < 0.5) e++
      const group = short.slice(i, e)
      const long = max(...group.map(x => x.long)).toFixed(2)
      fault(group[0].a, group.length === 1 ? `${kind(group[0].th)} comes and is gone again after ${long} seconds.` : `${group.map(x => `"${x.th.id}"`).join(', ')} come and are gone again after ${long} seconds or less.`)
      i = e
    }

    // ------------------------------------------------------------ an empty picture

    const CELL = 40
    const [cols, high] = [W / CELL, H / CELL]
    const quarter = high / 4
    const bare = stretches()
    const empty = stretches()
    const grid = new Uint8Array(cols * high)
    for (let k = 0; k <= n; k += 2) {
      grid.fill(0)
      let full = 0
      const need = cols * high * EMPTY
      for (const me of now[k]) {
        if (me.o < 0.2) continue
        const b = boxOf(me.p)
        for (let y = max(0, floor(b[1] / CELL)); y < min(high, ceil(b[3] / CELL)); y++)
          for (let x = max(0, floor(b[0] / CELL)); x < min(cols, ceil(b[2] / CELL)); x++)
            if (!grid[y * cols + x] && holds(me.p, (x + 0.5) * CELL, (y + 0.5) * CELL)) (grid[y * cols + x] = 1), full++
      }
      if (full < need) bare.mark('empty', k)
      for (let q = 0; q < 4; q++) {
        let there = 0
        for (let c = q * quarter * cols; c < (q + 1) * quarter * cols; c++) there += grid[c]
        if (there < QUARTER * quarter * cols) empty.mark(q, k)
      }
    }
    // ------------------------------------------------------------ the same thing again and again

    if (B.paper) {
      const shown = new Map()
      for (let k = 0; k <= n; k++) {
        const here = new Set()
        for (const me of now[k]) {
          if (me.o < 0.4 || !(me.seen > 20_000)) continue
          const is = me.th.kind === 'person' ? null : me.th.is || (me.th.kind === 'tag' && me.th.text)
          if (is) here.add(is)
        }
        for (const is of here) {
          const s = shown.get(is) || { long: 0, times: 0, last: -99, first: k }
          if (k - s.last > 6) s.times++
          s.long += STEP
          s.last = k
          shown.set(is, s)
        }
      }
      const most = max(6.5, seconds * 0.13)
      for (const [is, s] of shown) {
        if (s.long > most) fault(time(s.first), `"${is}" is in the picture for ${s.long.toFixed(1)} seconds of the film. That is too much of one thing: at most ${most.toFixed(1)}. Send it away and show the next thought with something else.`)
        else if (s.times > 2) fault(time(s.first), `"${is}" comes ${s.times} times. A thing comes once, and at most once more with a new meaning.`)
      }
    }

    const names = ['the upper quarter', 'the second quarter', 'the third quarter', 'the lower quarter']
    const hollow = empty.all(B.paper ? 2.4 : HOLLOW).map(s => ({ from: round(time(s.first) * 100) / 100, to: round(time(s.last) * 100) / 100, where: `${names[s.key]} (y ${(s.key * H) / 4} to ${((s.key + 1) * H) / 4})` })).sort((a, b) => a.from - b.from)
    for (const s of bare.all(0.5)) fault(time(s.first), `the picture is nearly empty for ${s.long.toFixed(1)} seconds.`)

    // ------------------------------------------------------------ the camera

    let fast = null
    const tooFast = []
    for (let k = 0; k <= n; k++) {
      const c = cam[k]
      // The way the picture runs half a picture away from its middle, where things usually are.
      const grow = c.vz / max(0.05, c.z)
      const turn = (c.vr * PI) / 180
      const speed = max(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
        const [ax, ay] = [x * 400, y * 500]
        const [mx, my] = [-(c.vx * c.c - c.vy * c.s) * c.z, -(c.vx * c.s + c.vy * c.c) * c.z]
        return hypot(mx + ax * grow - ay * turn, my + ay * grow + ax * turn)
      }))
      if (speed <= CAMERA) fast = null
      else if (fast) fast.top = max(fast.top, speed)
      else tooFast.push((fast = { t: time(k), top: speed }))
    }
    for (const f of tooFast) fault(f.t, `the camera moves ${round(f.top / 50) * 50} dots a second. More than ${CAMERA} makes people dizzy: give it more time, or a shorter way.`)
    const jolts = B.cam.jolts.map(j => j.at).filter(t => t < seconds).sort((a, b) => a - b)
    // Back and forth in one breath is the same as shaking.
    for (const track of [B.cam.x, B.cam.y]) {
      const turns = []
      let from = track.v(0)
      let way = 0
      for (let k = 1; k <= n; k++) {
        const v = track.v(film(k))
        if (way && Math.sign(v - from) !== way && abs(v - from) > 12) turns.push(time(k)), (way = -way), (from = v)
        else if (!way && abs(v - from) > 12) (way = Math.sign(v - from)), (from = v)
        else if (way > 0 ? v > from : v < from) from = v
      }
      jolts.push(...turns)
    }
    jolts.sort((a, b) => a - b)
    for (let i = 0; i < jolts.length; i++) {
      let e = i
      while (e + 1 < jolts.length && jolts[e + 1] - jolts[i] < 1) e++
      if (e - i < 2) continue
      fault(jolts[i], `the picture shakes: ${e - i + 1} jolts within a second. One is enough.`)
      i = e
    }

    B.draw?.(B.t)
    return {
      quiet: quiet.map(q => ({ from: round(max(0, q.from) * 100) / 100, to: round(q.to * 100) / 100 })),
      hollow,
      faults: faults.sort((a, b) => a.t - b.t).map(f => f.text),
    }
  }

  window.BoardCheck = { run }
})()
