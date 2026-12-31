// The pencil. Everything the "sketch" style draws with, on window.Kit. The guide (styles/sketch.md) is the manual.
// Drawings are lists of marks (fills, lines, hatching). A mark list is a pure function of its settings, and what is on
// screen at a moment is a pure function of timeline time: each scene has one clock (Kit.page) that redraws what moves.
(function () {
  const Kit = (window.Kit = window.Kit || {})
  const { sin, cos, abs, min, max, hypot, atan2, sqrt, PI, floor, ceil, round, sign } = Math
  const rad = a => (a * PI) / 180
  const clamp = (v, a = 0, b = 1) => min(b, max(a, v))
  const lerp = (a, b, t) => a + (b - a) * t
  const smooth = t => t * t * (3 - 2 * t)
  const n1 = v => round(v * 10) / 10
  const INK = 'var(--ink)'
  const COLOURS = { ink: INK, accent: 'var(--accent)', second: 'var(--second)', paper: '#fff' }
  const colour = c => COLOURS[c] || c || INK
  const LIGHT = [0.62, 0.78] // light falls from the top left, so shade gathers at the bottom right

  const hash = (a, b = 0) => {
    let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35)
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296
  }
  const wave = (seed, x) => lerp(hash(seed, floor(x)), hash(seed, floor(x) + 1), smooth(x - floor(x))) * 2 - 1
  const seedOf = s => [...String(s)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7)

  // ---------------------------------------------------------------- shapes as points

  /** Turns SVG path data into lists of points: [{ pts, closed }]. */
  function flatten(d, size = 1) {
    if (Array.isArray(d)) return Array.isArray(d[0]?.[0]) ? d.map(pts => ({ pts, closed: true })) : [{ pts: d, closed: false }]
    const out = []
    const re = /([MLHVCSQTAZmlhvcsqtaz])|(-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?)/g
    const tokens = []
    for (let m; (m = re.exec(d)); ) tokens.push(m[1] || Number(m[2]))
    let i = 0, x = 0, y = 0, sx = 0, sy = 0, cmd = 'M', px = 0, py = 0, prev = '', cur = null
    const num = () => (typeof tokens[i] === 'number' ? tokens[i++] : (i++, 0))
    const to = (nx, ny) => { if (!cur) { cur = { pts: [[x, y]], closed: false }; out.push(cur) } cur.pts.push([nx, ny]); x = nx; y = ny }
    const bez = (x1, y1, x2, y2, x3, y3) => {
      const x0 = x, y0 = y
      const n = clamp(ceil((hypot(x1 - x0, y1 - y0) + hypot(x2 - x1, y2 - y1) + hypot(x3 - x2, y3 - y2)) * size / 12), 5, 60)
      for (let k = 1; k <= n; k++) {
        const t = k / n, u = 1 - t
        to(u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3)
      }
    }
    const arc = (rx, ry, rot, big, sweep, ex, ey) => {
      const x0 = x, y0 = y
      if (!rx || !ry || (x0 === ex && y0 === ey)) return to(ex, ey)
      const p = rad(rot), dx = (x0 - ex) / 2, dy = (y0 - ey) / 2
      const a = cos(p) * dx + sin(p) * dy, b = -sin(p) * dx + cos(p) * dy
      rx = abs(rx); ry = abs(ry)
      const l = (a * a) / (rx * rx) + (b * b) / (ry * ry)
      if (l > 1) { rx *= sqrt(l); ry *= sqrt(l) }
      const k = (big === sweep ? -1 : 1) * sqrt(max(0, (rx * rx * ry * ry - rx * rx * b * b - ry * ry * a * a) / (rx * rx * b * b + ry * ry * a * a)))
      const cx1 = (k * rx * b) / ry, cy1 = (-k * ry * a) / rx
      const cx = cos(p) * cx1 - sin(p) * cy1 + (x0 + ex) / 2, cy = sin(p) * cx1 + cos(p) * cy1 + (y0 + ey) / 2
      const t0 = atan2((b - cy1) / ry, (a - cx1) / rx)
      let dt = atan2((-b - cy1) / ry, (-a - cx1) / rx) - t0
      if (sweep && dt < 0) dt += 2 * PI
      if (!sweep && dt > 0) dt -= 2 * PI
      const n = clamp(ceil((abs(dt) * max(rx, ry) * size) / 12), 8, 90)
      for (let j = 1; j <= n; j++) { const t = t0 + (dt * j) / n; to(cx + rx * cos(t) * cos(p) - ry * sin(t) * sin(p), cy + rx * cos(t) * sin(p) + ry * sin(t) * cos(p)) }
    }
    while (i < tokens.length) {
      if (typeof tokens[i] === 'string') cmd = tokens[i++]
      else if (cmd === 'Z' || cmd === 'z') { i++; continue }
      const r = cmd >= 'a', C = cmd.toUpperCase(), ox = r ? x : 0, oy = r ? y : 0
      if (C === 'M') { x = ox + num(); y = oy + num(); sx = x; sy = y; cur = null; cmd = r ? 'l' : 'L' }
      else if (C === 'L') to(ox + num(), oy + num())
      else if (C === 'H') to(ox + num(), y)
      else if (C === 'V') to(x, oy + num())
      else if (C === 'C' || C === 'S') {
        const smoothTo = C === 'S' ? (/[CS]/.test(prev) ? [2 * x - px, 2 * y - py] : [x, y]) : [ox + num(), oy + num()]
        const x2 = ox + num(), y2 = oy + num(), ex = ox + num(), ey = oy + num()
        px = x2; py = y2
        bez(smoothTo[0], smoothTo[1], x2, y2, ex, ey)
      } else if (C === 'Q' || C === 'T') {
        const c = C === 'T' ? (/[QT]/.test(prev) ? [2 * x - px, 2 * y - py] : [x, y]) : [ox + num(), oy + num()]
        const ex = ox + num(), ey = oy + num()
        px = c[0]; py = c[1]
        bez(x + (2 / 3) * (c[0] - x), y + (2 / 3) * (c[1] - y), ex + (2 / 3) * (c[0] - ex), ey + (2 / 3) * (c[1] - ey), ex, ey)
      } else if (C === 'A') { const rx = num(), ry = num(), ro = num(), f1 = num(), f2 = num(); arc(rx, ry, ro, f1, f2, ox + num(), oy + num()) }
      else if (C === 'Z') { if (cur) { if (hypot(x - sx, y - sy) > 1) cur.pts.push([sx, sy]); cur.closed = true } x = sx; y = sy; cur = null }
      prev = C
    }
    return out.filter(s => s.pts.length > 1)
  }

  const bounds = polys => {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9
    for (const p of polys) for (const [x, y] of p) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y }
    return { x: a, y: b, w: c - a, h: d - b, cx: (a + c) / 2, cy: (b + d) / 2 }
  }
  const lengthOf = pts => { let l = 0; for (let k = 1; k < pts.length; k++) l += hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); return l }
  const poly = pts => 'M' + pts.map(p => n1(p[0]) + ' ' + n1(p[1])).join('L')

  /** Even steps along a line. */
  function resample(pts, step) {
    const total = lengthOf(pts)
    if (total < 0.5) return pts.slice(0, 2)
    const n = max(2, round(total / step)), out = [pts[0]]
    let k = 1, left = total / n, at = pts[0]
    while (k < pts.length && out.length < n) {
      const seg = hypot(pts[k][0] - at[0], pts[k][1] - at[1])
      if (seg >= left) { at = [lerp(at[0], pts[k][0], left / seg), lerp(at[1], pts[k][1], left / seg)]; out.push(at); left = total / n }
      else { left -= seg; at = pts[k]; k++ }
    }
    out.push(pts[pts.length - 1])
    return out
  }

  /** A hand lifts at corners: one outline becomes several strokes. */
  function strokesOf(sub) {
    const p = sub.pts, out = []
    const corner = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]], m = hypot(...u) * hypot(...v); return m > 0 && (u[0] * v[0] + u[1] * v[1]) / m < 0.72 }
    let from = 0
    for (let k = 1; k < p.length - 1; k++) if (corner(p[k - 1], p[k], p[k + 1])) { out.push(p.slice(from, k + 1)); from = k }
    out.push(p.slice(from))
    // A closed outline without a corner at its start goes on as one stroke.
    if (sub.closed && out.length > 1 && !corner(p[p.length - 2], p[0], p[1])) { const last = out.pop(); out[0] = [...last, ...out[0].slice(1)] }
    return out.filter(s => lengthOf(s) > 1)
  }

  // ---------------------------------------------------------------- marks
  // { k: 'fill', d, c, o, from?, to? }   { k: 'line', pts, w, c, o }   { k: 'hatch', rows, w, c, o }   { k: 'raw', s }

  let serial = 0

  /** One pencil stroke as an outline: thin where it starts and ends, heavier on the shadow side. */
  function ribbon(m, share) {
    const pts = m.r || (m.r = resample(m.pts, clamp((m.len || (m.len = lengthOf(m.pts))) / 6, 3, 9)))
    const len = m.len, upto = len * share, n = pts.length
    const L = [], R = []
    const ta = max(0.1, min(len * 0.35, m.w * 5)), step = len / (n - 1)
    for (let k = 0; k < n; k++) {
      const s = k * step
      const a = pts[max(0, k - 1)], b = pts[min(n - 1, k + 1)], l = hypot(b[0] - a[0], b[1] - a[1]) || 1
      const nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l
      let p = pts[k]
      const end = s > upto
      if (end) { const f = clamp((upto - s + step) / step); p = [lerp(a[0], p[0], f), lerp(a[1], p[1], f)] }
      const taper = m.flat ? 1 : 0.42 + 0.58 * min(1, s / ta, (len - s) / ta)
      const side = m.turn ? 1 + 0.32 * m.turn * (nx * LIGHT[0] + ny * LIGHT[1]) : 1
      const w = (m.w / 2) * taper * side * (1 + 0.2 * wave(m.seed || 3, s / 46))
      L.push([p[0] + nx * w, p[1] + ny * w])
      R.push([p[0] - nx * w, p[1] - ny * w])
      if (end) break
    }
    return poly(L) + 'L' + R.reverse().map(p => n1(p[0]) + ' ' + n1(p[1])).join('L') + 'Z'
  }

  const cost = m => (m.k === 'line' ? (m.len || (m.len = lengthOf(m.pts))) : m.k === 'hatch' ? 60 + m.rows.length * 9 : m.k === 'fill' ? (m.c === '#fff' ? 0 : 60) : 80)

  /** The marks as SVG text. p from 0 to 1 is how much of the drawing the hand has made so far. */
  function render(marks, p = 1) {
    if (p <= 0) return ''
    let s = ''
    if (p < 1) {
      // The hand's order (first: 0 is drawn before 1) can differ from what lies on top of what.
      let total = 0, at = 0
      for (const m of marks) total += cost(m)
      for (const m of [...marks].sort((a, b) => (a.first ?? 5) - (b.first ?? 5))) { m.a = (at / total) * 0.86; at += cost(m); m.b = min(1, (at / total) * 0.86 + 0.14) }
    }
    for (const m of marks) {
      let q = 1
      if (p < 1) {
        q = clamp((p - m.a) / max(0.001, m.b - m.a))
        if (q <= 0) continue
      }
      const o = m.o ?? 1
      if (m.k === 'fill') {
        const f = m.c === '#fff' ? 1 : smooth(q)
        if (m.from) {
          const id = `yg${++serial}`
          s += `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n1(m.from[0])}" y1="${n1(m.from[1])}" x2="${n1(m.to[0])}" y2="${n1(m.to[1])}"><stop offset="0" stop-color="${m.c}" stop-opacity="${m.o0 ?? 0}"/><stop offset="1" stop-color="${m.c}" stop-opacity="${o}"/></linearGradient><path d="${m.d}" fill="url(#${id})" stroke="none"${f < 1 ? ` opacity="${f.toFixed(2)}"` : ''}/>`
        } else s += `<path d="${m.d}" fill="${m.c}" stroke="none"${o * f < 1 ? ` fill-opacity="${(o * f).toFixed(2)}"` : ''}/>`
      } else if (m.k === 'line') s += `<path d="${ribbon(m, q)}" fill="${m.c}" stroke="none"${o < 1 ? ` fill-opacity="${o}"` : ''}/>`
      else if (m.k === 'hatch') {
        const n = m.rows.length, shown = ceil(n * q)
        if (shown) s += `<path d="${m.rows.slice(0, shown).join('')}" fill="none" stroke="${m.c}" stroke-width="${m.w}" stroke-opacity="${o}" stroke-linecap="round"/>`
      } else s += m.s
    }
    return s
  }

  /** Lines for an outline. turn: +1 or -1 is the side the outside of the shape is on. */
  function outline(subs, o) {
    const out = []
    for (const sub of subs) {
      let area = 0
      const p = sub.pts
      if (sub.closed) for (let k = 0; k < p.length; k++) { const a = p[k], b = p[(k + 1) % p.length]; area += a[0] * b[1] - b[0] * a[1] }
      strokesOf(sub).forEach((pts, k) => {
        const len = lengthOf(pts)
        // The pencil runs a little past every corner.
        const over = sub.closed && o.over !== 0 ? min(7, len * 0.04) * (o.over ?? 1) : 0
        if (over && len > 30) {
          const [a, b] = pts, y = pts[pts.length - 2], z = pts[pts.length - 1]
          const la = hypot(b[0] - a[0], b[1] - a[1]) || 1, lz = hypot(z[0] - y[0], z[1] - y[1]) || 1
          pts = [[a[0] - ((b[0] - a[0]) / la) * over, a[1] - ((b[1] - a[1]) / la) * over], ...pts.slice(1, -1), [z[0] + ((z[0] - y[0]) / lz) * over, z[1] + ((z[1] - y[1]) / lz) * over]]
          if (pts.length < 2) return
        }
        out.push({ k: 'line', pts, w: o.w, c: o.c, o: o.o, turn: sub.closed ? sign(area) * -1 : 0, seed: (o.seed || 1) + k * 7 })
      })
    }
    return out
  }

  /** Hatching inside polygons. amount 0 to 1 is how far the shade reaches in from the shadow side; 1 covers everything. */
  function hatch(polys, o = {}) {
    const { angle = -52, gap = 11, amount = 1, light = LIGHT, seed = 1, w = 3.2, c = INK, o: op = 0.62, holes = [], bow = 0.03, reach = 230, rough = 1 } = o
    const box = bounds(polys)
    if (!(box.w > 0) || polys.length === 0) return { k: 'hatch', rows: [], w, c, o: op }
    const a = rad(angle), ca = cos(a), sa = sin(a)
    const turn = p => [p[0] * ca + p[1] * sa, -p[0] * sa + p[1] * ca]
    const back = (u, v) => [u * ca - v * sa, u * sa + v * ca]
    const rot = polys.map(p => p.map(turn)), cut = holes.map(p => p.map(turn))
    const rb = bounds(rot)
    const half = (abs(light[0]) * box.w + abs(light[1]) * box.h) / 2 || 1
    const depth = p => ((p[0] - box.cx) * light[0] + (p[1] - box.cy) * light[1]) / half // -1 lit edge, 1 dark edge
    const cross = (list, v) => {
      const xs = []
      for (const p of list) for (let k = 0; k < p.length; k++) {
        const [x1, y1] = p[k], [x2, y2] = p[(k + 1) % p.length]
        if (y1 <= v !== y2 <= v) xs.push(x1 + ((v - y1) / (y2 - y1)) * (x2 - x1))
      }
      return xs.sort((m, n) => m - n)
    }
    const rows = []
    const edge = 1 - 2 * amount
    let row = 0
    for (let v = rb.y + gap * 0.6; v < rb.y + rb.h; v += gap, row++) {
      const vv = v + (hash(seed, row) - 0.5) * gap * 0.5 * rough
      const xs = cross(rot, vv)
      const spans = []
      for (let k = 0; k + 1 < xs.length; k += 2) spans.push([xs[k], xs[k + 1]])
      const hs = cut.length ? cross(cut, vv) : []
      for (let k = 0; k + 1 < hs.length; k += 2) for (let j = spans.length - 1; j >= 0; j--) {
        const [s, e] = spans[j]
        if (hs[k + 1] <= s || hs[k] >= e) continue
        spans.splice(j, 1, ...[[s, hs[k]], [hs[k + 1], e]].filter(q => q[1] - q[0] > 4))
      }
      for (let [s, e] of spans) {
        if (amount < 1) {
          const ds = depth(back(s, vv)), de = depth(back(e, vv)), lim = edge + (hash(seed + 5, row) - 0.5) * 0.28 * rough
          if (ds < lim && de < lim) continue
          if (ds < lim) s = lerp(s, e, (lim - ds) / (de - ds))
          else if (de < lim) e = lerp(s, e, (lim - ds) / (de - ds))
        }
        const pieces = max(1, round((e - s) / reach))
        for (let k = 0; k < pieces; k++) {
          const j = i => (hash(seed + 11 + i, row * 13 + k) - 0.5) * 9 * rough
          const u1 = lerp(s, e, k / pieces) + (k ? j(1) : 2 + abs(j(1)) * 0.5), u2 = lerp(s, e, (k + 1) / pieces) - (k + 1 < pieces ? j(2) : 2 + abs(j(2)) * 0.5)
          if (u2 - u1 < 5) continue
          const p = back(u1, vv + j(3) * 0.12), q = back(u2, vv + j(4) * 0.12), m = back((u1 + u2) / 2, vv + (u2 - u1) * bow)
          rows.push(`M${n1(p[0])} ${n1(p[1])}Q${n1(m[0])} ${n1(m[1])} ${n1(q[0])} ${n1(q[1])}`)
        }
      }
    }
    return { k: 'hatch', rows, w, c, o: op }
  }

  /** Smudged graphite that gathers on the shadow side. */
  const smudge = (polys, d, o, amount = 0.6, light = LIGHT) => {
    const b = bounds(polys), h = (abs(light[0]) * b.w + abs(light[1]) * b.h) / 2, s = 1 - 2 * amount
    return { k: 'fill', d, c: INK, o, o0: 0, from: [b.cx + light[0] * h * s, b.cy + light[1] * h * s], to: [b.cx + light[0] * h, b.cy + light[1] * h] }
  }

  /** The marks of one closed or open shape. */
  function shapeMarks(o) {
    const subs = o.subs || flatten(o.d)
    const polys = subs.map(s => s.pts)
    const d = subs.map(s => poly(s.pts) + 'Z').join('')
    const seed = o.seed ?? round(abs(polys[0]?.[0]?.[0] || 1) * 3 + abs(polys[0]?.[0]?.[1] || 1) * 7)
    const b = bounds(polys), size = sqrt(max(1, b.w * b.h))
    const gap = o.gap ?? clamp(size / 22, 7, 13)
    const angle = o.angle ?? -52
    const out = []
    if (o.fill !== 'none') out.push({ k: 'fill', d, c: '#fff' })
    if (o.colour) {
      const c = colour(o.colour), a = o.colourAmount ?? 0.85
      out.push({ k: 'fill', d, c, o: 0.34 * a })
      out.push(hatch(polys, { angle: angle + 8, gap: 12, w: 13, o: 0.42 * a, c, seed: seed + 3, bow: 0.02, reach: 320 }))
      out.push(hatch(polys, { angle: angle + 2, gap: 15, w: 8, o: 0.4 * a, c, seed: seed + 9, amount: 0.75, bow: 0.02 }))
    }
    if (o.tone) {
      // Side of the pencil: a grey ground with the strokes still in it.
      const g = clamp(size / 42, 9, 15)
      out.push({ k: 'fill', d, c: INK, o: o.tone * lerp(0.54, 0.44, (g - 9) / 6) })
      out.push(hatch(polys, { angle, gap: g, w: g * 0.86, o: o.tone * lerp(0.42, 0.52, (g - 9) / 6), seed: seed + 1, reach: 300 }))
      if (o.tone > 0.5) out.push(hatch(polys, { angle: angle + 24, gap: 12, w: 6, o: o.tone * 0.4, seed: seed + 2, amount: 0.8 }))
    }
    const shade = o.shade ?? (o.tone ? 0.35 : 0.3)
    if (shade > 0) {
      out.push(smudge(polys, d, 0.34 + shade * 0.2, min(0.95, shade + 0.12)))
      out.push(hatch(polys, { angle, gap, amount: shade, seed, o: o.soft ? 0.38 : 0.6, w: o.soft ? 2.6 : 3.2 }))
      if (shade > 0.25 && !o.soft) out.push(hatch(polys, { angle: angle - 14, gap: gap * 1.15, amount: shade * 0.5, seed: seed + 4, o: 0.6 }))
    }
    if (o.w !== 0) out.push(...outline(subs, { w: o.w ?? 6.5, c: colour(o.line), o: o.lineO, seed, over: o.over }))
    return out
  }

  // ---------------------------------------------------------------- nodes: marks that live on the page

  const nodes = new Map()
  /** Puts marks on the page as a group. live: a function of time that gives the marks. */
  function node(id, marks, live, attrs = '') {
    const key = `k${++serial}`
    nodes.set(key, { marks, live, draws: [], last: null })
    return `<g${id ? ` id="${id}"` : ''} data-mk="${key}"${attrs}>${render(marks || live(0), 1)}</g>`
  }
  Kit._node = node

  const drawnAt = (draws, t) => {
    if (!draws.length) return 1
    let p = draws[0].from
    for (const d of draws) if (t >= d.at) p = lerp(d.from, d.to, d.ease(clamp((t - d.at) / max(0.01, d.dur))))
    return p
  }
  function refresh(el, t) {
    const n = nodes.get(el.getAttribute('data-mk'))
    if (!n) return
    const p = drawnAt(n.draws, t)
    const step = n.live ? n.live.step ?? 12 : 0
    const at = step ? floor(t * step + 1e-4) / step : 0
    const key = `${p.toFixed(3)}|${at}`
    if (key === n.last) return
    n.last = key
    el.innerHTML = render(n.live ? n.live(at) : n.marks, p)
  }

  /** first: when the hand gets to these marks. */
  const tag = (marks, first) => { for (const m of marks) m.first ??= first; return marks }

  /** Where the captions stand the pencil was pressed less: a soft patch and a few strokes of the rubber, no bigger than the
      words. The drawing goes on through it and below it, and only thins out along the last edge, as in a real sketch. */
  const lighter = id => {
    const slab = (dx, dy) => [[200 - dx, 1440], [240 - dx, 1372 - dy], [540, 1360 - dy], [840 + dx, 1372 - dy], [880 + dx, 1440], [840 + dx, 1510 + dy], [540, 1522 + dy], [240 - dx, 1510 + dy]]
    return `<g data-draw="no"><path d="${poly(slab(10, 8))}Z" fill="#fff" fill-opacity=".58" stroke="none" style="filter:blur(48px)"/><path d="${poly(slab(-70, -28))}Z" fill="#fff" fill-opacity=".34" stroke="none" style="filter:blur(30px)"/>${render([hatch([slab(30, 26)], { angle: -52, gap: 27, w: 13, c: '#fff', o: 0.16, rough: 2.6, seed: 21, reach: 900 })])}
<linearGradient id="${id}-low" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".55"/></linearGradient><rect x="-80" y="1770" width="1240" height="240" fill="url(#${id}-low)" stroke="none"/></g>`
  }

  /** Makes the sheet of paper, puts the drawing on it and starts the clock. Call it first, with the SVG text of the scene. */
  Kit.page = function (id, tl, art, o = {}) {
    const all = document.querySelectorAll('[data-composition-id="' + id + '"]')
    const root = all[all.length - 1]
    const f = `${id}-pencil`
    // Pencil needs light paper and dark lead, whatever colours the plan asks for.
    const light = name => { const m = /^#?([0-9a-f]{6})/i.exec(getComputedStyle(root).getPropertyValue(name).trim()); return m ? [0, 2, 4].reduce((t, k, i) => t + (parseInt(m[1].slice(k, k + 2), 16) / 255) * [0.3, 0.59, 0.11][i], 0) : null }
    if ((light('--ground') ?? 1) < 0.68) root.style.setProperty('--ground', '#e6e2d8')
    if ((light('--ink') ?? 0) > 0.35) root.style.setProperty('--ink', '#2b2c31')
    const box = 'x="-40" y="-40" width="1160" height="2000" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"'
    root.insertAdjacentHTML(
      'beforeend',
      `<svg id="${id}-art" data-layout-ignore width="1080" height="1920" viewBox="0 0 1080 1920" style="position:absolute;left:0;top:0;overflow:hidden">
<defs><filter id="${f}" ${box}>
<feTurbulence id="${id}-boil" type="fractalNoise" baseFrequency=".021" numOctaves="2" seed="1" result="quick"/>
<feDisplacementMap in="SourceGraphic" in2="quick" scale="7" xChannelSelector="G" yChannelSelector="R" result="b"/>
<feGaussianBlur in="b" stdDeviation=".75" result="c"/>
<feTurbulence type="fractalNoise" baseFrequency=".27 .30" numOctaves="2" seed="7" result="t"/>
<feColorMatrix in="t" type="matrix" values="1.7 1.3 0 0 -1  1.7 1.3 0 0 -1  1.7 1.3 0 0 -1  0 0 0 0 1" result="tooth"/>
<feColorMatrix in="quick" type="matrix" values="0 0 1.6 0 -.3  0 0 1.6 0 -.3  0 0 1.6 0 -.3  0 0 0 0 1" result="press"/>
<feComposite in="tooth" in2="press" operator="arithmetic" k2=".85" k3=".15" result="grain"/>
<feComposite in="c" in2="grain" operator="arithmetic" k2="1.54" k3=".72" k4="-.63" result="g"/>
<feComponentTransfer in="g"><feFuncR type="linear" slope=".86" intercept=".14"/><feFuncG type="linear" slope=".86" intercept=".14"/><feFuncB type="linear" slope=".86" intercept=".14"/></feComponentTransfer>
</filter></defs>
<g filter="url(#${f})"><rect x="-80" y="-80" width="1240" height="2080" fill="#fff"/><g id="${id}-cam" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${art}</g>
${o.fade === false ? '' : lighter(id)}</g></svg>
<div data-layout-ignore style="position:absolute;inset:0;background:url(lib/sketch/paper.jpg) 0 0/768px;mix-blend-mode:multiply"></div>
<div data-layout-ignore style="position:absolute;inset:0;background:radial-gradient(130% 90% at 38% 34%,#fff 35%,#e9e6e0 100%);mix-blend-mode:multiply"></div>
<div data-layout-ignore style="position:absolute;inset:0;background:var(--ground);mix-blend-mode:multiply"></div>`,
    )
    const cam = document.getElementById(id + '-cam')
    const boil = document.getElementById(id + '-boil')
    const length = Kit.said ? Kit.said(id).length || 4 : 4
    const tick = t => {
      boil.setAttribute('seed', 1 + (floor(t * 8 + 1e-4) % 5))
      cam.querySelectorAll('[data-mk]').forEach(e => refresh(e, t))
    }
    const clock = { v: -1, get t() { return this.v }, set t(v) { this.v = v; tick(v) } }
    tl.fromTo(clock, { t: 0 }, { t: length, duration: length, ease: 'none', immediateRender: false }, 0)
    pages.set(id, { cam, tick })
    return { cam: `#${id}-cam`, art: cam }
  }
  const pages = new Map()
  const EASE = { none: t => t, hand: t => 1 - (1 - t) * (1 - t) * (1 - 0.35 * t) }

  /** Draws things as if by hand: outline first, then shading. Works on parts from this file and on plain SVG strokes. */
  Kit.draw = function (tl, selector, at, duration = 0.8, options = {}) {
    const found = [...document.querySelectorAll(selector)]
    const items = found.flatMap(e => {
      if (e.hasAttribute('data-mk')) return [e]
      if (e.matches('path,line,polyline,polygon,circle,ellipse,rect')) return [e]
      return [...e.querySelectorAll('[data-mk],path,line,polyline,polygon,circle,ellipse,rect,text')].filter(x => x.hasAttribute('data-mk') || !x.parentElement.closest('[data-mk]'))
    }).filter(e => e.getAttribute('data-draw') !== 'no')
    const size = e => {
      const n = nodes.get(e.getAttribute('data-mk'))
      if (n) return sqrt((n.marks || n.live(0)).reduce((s, m) => s + cost(m), 0) + 100)
      try { return sqrt(max(30, e.getTotalLength())) } catch { return 14 }
    }
    const sizes = items.map(size), total = sizes.reduce((a, b) => a + b, 0) || 1
    const overlap = options.overlap ?? 0.5
    let t = at
    items.forEach((e, k) => {
      const share = (duration * sizes[k]) / total, d = max(0.12, share * (1 + overlap * (items.length > 1 ? 1.4 : 0)))
      const n = nodes.get(e.getAttribute('data-mk'))
      if (n) {
        n.draws.push({ at: t, dur: d, from: n.draws.length ? 1 : options.from ?? 0, to: 1, ease: EASE.hand })
        n.draws.sort((a, b) => a.at - b.at)
        n.last = null
        refresh(e, 0)
      } else if (e.tagName === 'text') tl.fromTo(e, { opacity: 0 }, { opacity: 1, duration: 0.25, ease: 'steps(3)' }, t)
      else {
        const len = e.getTotalLength()
        e.style.strokeDasharray = `${len + 2} ${len + 2}`
        tl.fromTo(e, { strokeDashoffset: len + 1, visibility: 'hidden' }, { strokeDashoffset: 0, visibility: 'visible', duration: d, ease: options.ease || 'power1.out' }, t)
      }
      t += share
    })
    return at + duration
  }

  /** Rubs a drawing out. leave: how much of a ghost stays on the paper. */
  Kit.rub = function (tl, selector, at, duration = 0.5, leave = 0.07) {
    tl.fromTo(selector, { opacity: 1 }, { opacity: leave, duration, ease: 'steps(5)', immediateRender: false }, at)
  }

  /** The camera moves the drawing under the same paper. Works on the page ("#scene1-cam") or any group. */
  Kit.camera = function (tl, selector, keys) {
    const el = document.querySelector(selector)
    const place = k => ({ scale: k.zoom ?? 1, x: 540 - (k.x ?? 540) * (k.zoom ?? 1), y: 960 - (k.y ?? 960) * (k.zoom ?? 1) })
    const state = { ...place(keys[0]) }
    const put = () => el.setAttribute('transform', `translate(${state.x.toFixed(2)} ${state.y.toFixed(2)}) scale(${state.scale.toFixed(4)})`)
    const target = {}
    for (const p of ['x', 'y', 'scale']) Object.defineProperty(target, p, { get: () => state[p], set: v => { state[p] = v; put() } })
    put()
    keys.slice(1).forEach((b, i) => tl.fromTo(target, place(keys[i]), { ...place(b), duration: max(0.05, b.at - keys[i].at), ease: b.ease || 'power2.inOut', immediateRender: false }, keys[i].at))
  }

  // ---------------------------------------------------------------- simple parts

  const wrap = (o, marks, live) => node(o.id, marks, live, o.at ? ` transform="${o.at}"` : '')
  Kit.shape = o => wrap(o, shapeMarks(o))
  Kit.line = o => wrap(o, outline(flatten(o.d).map(s => ({ ...s, closed: false, pts: s.closed ? s.pts : s.pts })), { w: o.w ?? 6, c: colour(o.colour), o: o.o, seed: o.seed ?? 5, over: 0 }))
  Kit.hatch = o => wrap(o, [hatch(flatten(o.d).map(s => s.pts), { ...o, c: colour(o.colour), o: o.o ?? 0.6, amount: o.amount ?? 1 })])
  Kit._ = { tag, flatten, bounds, resample, outline, hatch, smudge, shapeMarks, render, wave, hash, poly, lengthOf, colour, node, wrap, seedOf, lerp, clamp, smooth, rad, LIGHT, INK }
})()

// ---------------------------------------------------------------- people
// A person is a small 3D skeleton. A pose moves the joints, the turn of the body picks the view, and every part is then
// outlined in 2D as a soft shape around its bones. So any pose can be seen from any side, and poses can blend.
;(function () {
  const Kit = window.Kit
  const { bounds, outline, hatch, shapeMarks, wave, hash, poly, lengthOf, resample, colour, node, seedOf, lerp, clamp, smooth, rad, LIGHT, INK } = Kit._
  const { sin, cos, abs, min, max, hypot, atan2, sqrt, PI, floor, ceil, round, sign } = Math

  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const crossv = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const norm = a => { const l = hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
  const mul = (A, B) => A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]))
  const app = (A, v) => [dot(A[0], v), dot(A[1], v), dot(A[2], v)]
  const flip = A => [0, 1, 2].map(j => [A[0][j], A[1][j], A[2][j]])
  const yawM = d => { const c = cos(rad(d)), s = sin(rad(d)); return [[c, 0, s], [0, 1, 0], [-s, 0, c]] }
  const nodM = d => { const c = cos(rad(d)), s = sin(rad(d)); return [[1, 0, 0], [0, c, -s], [0, s, c]] } // + looks down
  const rollM = d => { const c = cos(rad(d)), s = sin(rad(d)); return [[c, s, 0], [-s, c, 0], [0, 0, 1]] } // + leans to the right of the picture

  // ---- soft shapes: distance fields in picture units, traced into outlines
  const cap = (a, b, ra, rb = ra, k = 0) => ({ a, b, ra, rb, k })
  const dist = (p, q) => {
    if (q.inv) {
      const x = p[0] - q.c[0], y = p[1] - q.c[1], [A, B, D] = q.inv
      const u = A * x + B * y, v = B * x + D * y, k0 = sqrt(max(1e-9, x * u + y * v)), k1 = hypot(u, v)
      return k1 < 1e-9 ? -q.r : (k0 * (k0 - 1)) / k1
    }
    const bx = q.b[0] - q.a[0], by = q.b[1] - q.a[1], l = bx * bx + by * by
    const t = l < 1e-6 ? 0 : clamp(((p[0] - q.a[0]) * bx + (p[1] - q.a[1]) * by) / l)
    return hypot(p[0] - q.a[0] - bx * t, p[1] - q.a[1] - by * t) - lerp(q.ra, q.rb, t)
  }
  const smin = (a, b, k) => { if (k <= 0) return min(a, b); const h = max(k - abs(a - b), 0) / k; return min(a, b) - (h * h * k) / 4 }
  const field = (parts, k) => p => { let d = 1e9; for (const q of parts) d = d > 1e8 ? dist(p, q) : smin(d, dist(p, q), q.k || k); return d }
  const roomOf = parts => {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9
    for (const q of parts) {
      const list = q.inv ? [[q.c, q.r2]] : [[q.a, q.ra], [q.b, q.rb]]
      for (const [p, r] of list) { a = min(a, p[0] - r); b = min(b, p[1] - r); c = max(c, p[0] + r); d = max(d, p[1] + r) }
    }
    return [a, b, c, d]
  }
  /** Marching squares: the outlines of f < 0, inside kept on the same side all the way round. */
  function trace(f, box, step) {
    const x0 = box[0] - step * 2, y0 = box[1] - step * 2
    const nx = min(220, ceil((box[2] - box[0]) / step) + 5), ny = min(260, ceil((box[3] - box[1]) / step) + 5)
    const v = new Float64Array(nx * ny)
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = i && j && i < nx - 1 && j < ny - 1 ? f([x0 + i * step, y0 + j * step]) || 1e-6 : abs(f([x0 + i * step, y0 + j * step])) + 1e-3
    const next = new Map(), at = new Map()
    const H = (i, j) => (j * nx + i) * 2, W = (i, j) => (j * nx + i) * 2 + 1
    const point = (id, i1, j1, i2, j2) => {
      if (at.has(id)) return id
      const a = v[j1 * nx + i1], b = v[j2 * nx + i2], t = a / (a - b)
      at.set(id, [x0 + (i1 + (i2 - i1) * t) * step, y0 + (j1 + (j2 - j1) * t) * step])
      return id
    }
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = v[j * nx + i] < 0, b = v[j * nx + i + 1] < 0, c = v[(j + 1) * nx + i + 1] < 0, d = v[(j + 1) * nx + i] < 0
      const n = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0)
      if (n === 0 || n === 15) continue
      const T = () => point(H(i, j), i, j, i + 1, j), B = () => point(H(i, j + 1), i, j + 1, i + 1, j + 1)
      const L = () => point(W(i, j), i, j, i, j + 1), R = () => point(W(i + 1, j), i + 1, j, i + 1, j + 1)
      const go = (p, q) => next.set(p, q)
      switch (n) {
        case 1: go(L(), T()); break
        case 2: go(T(), R()); break
        case 3: go(L(), R()); break
        case 4: go(R(), B()); break
        case 5: go(L(), T()); go(R(), B()); break
        case 6: go(T(), B()); break
        case 7: go(L(), B()); break
        case 8: go(B(), L()); break
        case 9: go(B(), T()); break
        case 10: go(T(), R()); go(B(), L()); break
        case 11: go(B(), R()); break
        case 12: go(R(), L()); break
        case 13: go(R(), T()); break
        case 14: go(T(), L()); break
      }
    }
    const loops = []
    while (next.size) {
      const start = next.keys().next().value
      const pts = []
      let id = start
      while (next.has(id)) { pts.push(at.get(id)); const to = next.get(id); next.delete(id); id = to }
      if (pts.length > 5) loops.push(pts)
    }
    return loops.map(p => ease(ease(p))).sort((a, b) => b.length - a.length)
  }
  const ease = p => p.map((q, k) => { const a = p[(k + p.length - 1) % p.length], b = p[(k + 1) % p.length]; return [(a[0] + q[0] * 2 + b[0]) / 4, (a[1] + q[1] * 2 + b[1]) / 4] })
  /** The outline inside runs clockwise on screen, so its outside is always on the same side. */
  const TURN = -1

  /** Marks for one traced part. skip(p): where the line stays open because the part grows out of another one. */
  function partMarks(loops, o) {
    const subs = loops.map(pts => ({ pts: [...pts, pts[0]], closed: true }))
    if (!subs.length) return []
    const out = shapeMarks({ ...o, subs, w: 0 })
    if (o.w !== 0) for (const pts of loops) {
      const n = pts.length
      let runs = []
      if (!o.skip) runs = [[...pts, pts[0]]]
      else {
        let from = pts.findIndex(p => o.skip(p))
        if (from < 0) runs = [[...pts, pts[0]]]
        else {
          let run = []
          for (let k = 0; k <= n; k++) { const p = pts[(from + k) % n]; if (o.skip(p)) { if (run.length > 2) runs.push(run); run = [] } else run.push(p) }
          if (run.length > 2) runs.push(run)
        }
      }
      runs.forEach((r, k) => { if (lengthOf(r) > 6) out.push({ k: 'line', pts: r, w: o.w ?? 6, c: colour(o.line), turn: TURN, seed: (o.seed || 1) + k * 5 }) })
    }
    return out
  }
  const stroke = (pts, w, o = {}) => ({ k: 'line', pts, w, c: colour(o.c), o: o.o, seed: o.seed ?? 3, turn: 0, flat: o.flat })
  const curve = pts => { // a soft line through a few points
    if (pts.length < 3) return pts
    const out = []
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[max(0, k - 1)], b = pts[k], c = pts[k + 1], d = pts[min(pts.length - 1, k + 2)]
      for (let j = 0; j < 8; j++) { const t = j / 8, t2 = t * t, t3 = t2 * t; out.push([0, 1].map(i => 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t2 + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t3))) }
    }
    out.push(pts[pts.length - 1])
    return out
  }

  /** An outline made of overlapping flicks, for hair. curl: round bumps instead of flicks. */
  function feather(loop, o) {
    const n0 = max(6, round(lengthOf([...loop, loop[0]]) / o.size)), pts = resample([...loop, loop[0]], max(3, o.size / 9)), n = pts.length, out = []
    const normal = k => { const a = pts[(k + n - 2) % n], b = pts[(k + 2) % n], l = hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l] }
    const span = n / n0
    for (let j = 0; j < n0; j++) {
      const r = hash(o.seed, j), from = j * span + (r - 0.5) * span * 0.5, len = span * (o.curl ? 1.25 : 1.35 + r * 0.6), run = []
      const back = hash(o.seed + 1, j) < (o.mixed ?? 0.35)
      for (let i = 0; i <= 10; i++) {
        const t = i / 10, k = round(from + len * t), p = pts[((k % n) + n) % n], m = normal(((k % n) + n) % n)
        const out_ = (o.inner && o.inner(p) ? 0.35 : 1) * (o.curl ? sin(PI * t) * o.flick : (back ? 1 - t : t) ** 2 * o.flick * (0.5 + r) - o.flick * 0.12)
        run.push([p[0] + m[0] * out_ * TURN * -1 * o.dir, p[1] + m[1] * out_ * TURN * -1 * o.dir])
      }
      const mid = run[5], soft = o.inner && o.inner(mid)
      out.push(stroke(curve(run), o.w * (0.7 + 0.6 * r) * (soft ? 0.55 : 1), { seed: j, o: soft ? 0.85 : 1 }))
    }
    return out
  }

  // ---- faces
  const FACES = {
    // open: eyes, low: lower lid, brow: height, slant: + angry, - sad, smile, mouth: open, wide, gx gy: gaze, tear, tired
    neutral: {},
    calm: { open: 0.55, smile: 0.25, brow: 0.1 },
    asleep: { open: 0, smile: 0.1 },
    peaceful: { open: 0, smile: 0.5, brow: 0.2 },
    happy: { open: 0.85, low: 0.7, smile: 0.95, brow: 0.35, wide: 1.2 },
    laugh: { open: 0, arc: 1, smile: 1, mouth: 0.95, brow: 0.55, wide: 1.3 },
    sad: { open: 0.62, smile: -0.7, slant: -0.9, brow: 0.15, gy: -0.6, wide: 0.85 },
    crying: { open: 0.35, smile: -1, slant: -1.1, brow: 0.25, mouth: 0.22, tear: 1, wide: 1 },
    worried: { open: 1.02, smile: -0.45, slant: -0.85, brow: 0.4, wide: 0.8 },
    surprised: { open: 1.4, brow: 1.1, mouth: 0.7, wide: 0.55 },
    angry: { open: 0.78, slant: 1.1, brow: -0.45, smile: -0.6, low: 0.4, wide: 0.95 },
    determined: { open: 0.82, slant: 0.65, brow: -0.25, smile: -0.05, low: 0.35 },
    tired: { open: 0.38, smile: -0.25, slant: -0.35, brow: -0.05, tired: 1, gy: -0.4 },
    smirk: { open: 0.75, smile: 0.45, brow: 0.2, skew: 0.8, low: 0.4 },
    thinking: { open: 0.9, gx: 0.8, gy: 0.75, slant: 0.1, brow: 0.35, smile: -0.1, wide: 0.75, skew: 0.3 },
  }
  const FACE0 = { open: 1, low: 0, brow: 0, slant: 0, smile: 0.08, mouth: 0, wide: 1, gx: 0, gy: 0, tear: 0, tired: 0, skew: 0, arc: 0, blush: 0 }

  // ---- hair: a cap on the skull above a hairline (angle round the head: height), plus soft lumps
  const line = table => a => { for (let k = 1; k < table.length; k++) if (a <= table[k][0]) { const [x, y] = table[k - 1], [u, v] = table[k]; return lerp(y, v, smooth(clamp((a - x) / (u - x || 1)))) } return table[table.length - 1][1] }
  const SHORT = [[0, 0.6], [22, 0.62], [40, 0.52], [53, 0.3], [62, 0.12], [73, -0.1], [84, -0.1], [92, 0.12], [106, 0.12], [120, -0.25], [180, -0.5]]
  const HAIR = {
    short: { r: [0.8, 0.8, 0.94], line: SHORT, lumps: [[[-0.14, 0.96, 0.4], [0.44, 0.2, 0.36]]], part: 0.9, sweep: 1, from: [0.46, 0.66, 0.56] },
    crop: { r: [0.765, 0.745, 0.89], line: SHORT, lumps: [], buzz: 1 },
    messy: { r: [0.84, 0.84, 0.97], line: [[0, 0.36], [20, 0.3], [38, 0.42], [54, 0.16], [68, 0.02], [78, -0.12], [86, -0.1], [94, 0.08], [108, 0.06], [120, -0.35], [180, -0.6]], lumps: [[[0.18, 0.94, 0.36], [0.42, 0.2, 0.34]], [[-0.24, 0.98, 0.05], [0.42, 0.2, 0.42]]], part: -0.3, wild: 1, from: [-0.25, 0.9, -0.1] },
    curly: { window: 64, r: [0.9, 0.92, 1.02], line: [[0, 0.42], [35, 0.38], [55, 0.12], [75, -0.12], [92, -0.18], [110, -0.3], [180, -0.6]], lumps: [[[0.42, 0.86, 0.2], [0.42, 0.34, 0.5]], [[-0.42, 0.86, 0.2], [0.42, 0.34, 0.5]], [[0, 1.04, 0.05], [0.5, 0.3, 0.6]], [[0.72, 0.4, -0.1], [0.3, 0.42, 0.5]], [[-0.72, 0.4, -0.1], [0.3, 0.42, 0.5]]], curls: 1 },
    bob: { window: 56, r: [0.86, 0.82, 0.97], line: [[0, 0.36], [30, 0.34], [48, 0.2], [58, -0.1], [66, -0.7], [180, -0.9]], lumps: [[[0.7, -0.22, -0.05], [0.24, 0.6, 0.5]], [[-0.7, -0.22, -0.05], [0.24, 0.6, 0.5]], [[0, -0.2, -0.5], [0.72, 0.62, 0.42]]], part: 0.2, long: 0, from: [0.12, 0.85, 0.5] },
    long: { window: 57, r: [0.84, 0.82, 0.96], line: [[0, 0.5], [26, 0.42], [44, 0.2], [56, -0.02], [66, -0.42], [180, -0.42]], lumps: [[[0.7, -0.1, 0], [0.2, 0.6, 0.4]], [[-0.7, -0.1, 0], [0.2, 0.6, 0.4]]], part: 0.12, long: 1, from: [0.08, 0.85, 0.5] },
    bun: { r: [0.77, 0.75, 0.9], line: [[0, 0.62], [28, 0.57], [48, 0.36], [64, 0.1], [80, 0.02], [96, 0.08], [116, -0.16], [180, -0.44]], lumps: [[[0, 1.14, -0.42], [0.32, 0.28, 0.31]]], part: 0, tied: [0, 0.92, -0.5] },
    tail: { r: [0.77, 0.75, 0.9], line: [[0, 0.6], [28, 0.55], [48, 0.34], [64, 0.08], [80, 0.0], [96, 0.06], [116, -0.16], [180, -0.44]], lumps: [], part: 0, tied: [0, 0.5, -0.95], tail: 1 },
    bald: null,
    cap: { r: [0.82, 0.78, 0.95], line: [[0, 0.36], [60, 0.3], [90, 0.24], [180, 0.12]], hat: 'cap', lumps: [] },
    beanie: { r: [0.85, 0.88, 0.98], line: [[0, 0.34], [60, 0.28], [90, 0.2], [180, 0.02]], hat: 'beanie', lumps: [[[0, 1.02, -0.12], [0.4, 0.24, 0.46]]] },
    scarf: { r: [0.88, 0.86, 1.0], line: [[0, 0.5], [30, 0.44], [48, 0.2], [56, -0.1], [58, -0.4], [52, -0.7], [180, -1.4]], hat: 'scarf', lumps: [] },
  }

  /** Marks of a head. c: centre on the page, u: half its height in pixels, R: how it is turned. */
  function head(c, u, R, face, o) {
    const f = { ...FACE0, ...face }
    const big = u > 95, w = clamp(u * 0.055, 4, 7.5), thin = w * 0.62
    const seed = o.seed || 1
    const at = p => { const q = app(R, p); return [c[0] + q[0] * u, c[1] - q[1] * u, q[2]] }
    const blob = (ctr, r, k = 0) => {
      const m = at(ctr), g = [0, 1].map(i => [0, 1, 2].map(j => R[i][j] * r[j] * u))
      const A = dot(g[0], g[0]), B = -dot(g[0], g[1]), D = dot(g[1], g[1]), det = A * D - B * B
      return { c: m, inv: [D / det, -B / det, A / det], r: sqrt(min(A, D)), r2: sqrt(max(A, D)) * 1.02, k: k * u }
    }
    const bone = (a, b, ra, rb, k) => cap(at(a), at(b), ra * u, rb * u, k * u)
    const woman = o.body === 'woman', kid = o.body === 'kid'
    const jaw = woman ? 0.43 : kid ? 0.46 : 0.5
    const skull = [
      blob([0, 0.3, -0.1], [0.71, 0.7, 0.86]),
      blob([0, -0.1, 0.16], [kid ? 0.68 : 0.63, 0.66, 0.58], 0.2),
      blob([0, -0.52, 0.2], [jaw, 0.4, 0.46], 0.24),
      blob([0, -0.84, 0.44], [woman ? 0.13 : 0.18, 0.13, 0.17], 0.18),
      blob([0, 0.2, 0.6], [0.3, 0.1, 0.13], 0.12),
      bone([0, 0.06, 0.7], [0, -0.24, kid ? 0.8 : 0.86], 0.05, kid ? 0.07 : 0.085, 0.1),
      blob([0, -0.5, 0.68], [0.13, 0.07, 0.1], 0.07),
      blob([0, -0.63, 0.66], [0.13, 0.07, 0.09], 0.07),
    ]
    const step = max(3, u / 26)
    const skullLoops = trace(field(skull, 0.2 * u), roomOf(skull), step).slice(0, 1)
    const front = R[2][2] // 1 looks at us, 0 profile, -1 back of the head
    const out = [], behind = []

    // a flat drawing on the front of the face, wrapped round it
    const on = (x, y, lift = 0) => { const q = 1 - (x / 0.76) ** 2 - ((y + 0.02) / 1.02) ** 2; return [x, y, 0.8 * sqrt(max(0.02, q)) + lift] }
    const facing = p => { const n = app(R, norm([p[0] / 0.58, p[1] / 1.04, p[2] / 0.64])); return n[2] > 0.03 }
    const runs = pts => { const res = []; let run = []; for (const [x, y, l] of pts) { const p = on(x, y, l || 0); if (facing(p)) run.push(at(p)); else { if (run.length > 1) res.push(run); run = [] } } if (run.length > 1) res.push(run); return res }
    const mark = (pts, width, m = {}) => runs(pts).forEach((r, k) => lengthOf(r) > u * 0.05 && out.push(stroke(curve(r), width, { seed: seed + k, ...m })))
    const patch = (pts, c1, o1) => { const r = runs(pts); if (r.length === 1 && r[0].length === pts.length) out.push({ k: 'fill', d: poly(r[0]) + 'Z', c: c1, o: o1 }) }

    // ears sit behind the face line
    const ear = s => {
      const a1 = [s * 0.42, 0, -0.9], m = [s * 0.7, -0.06, -0.06]
      const p = k => { const t = (k / 14) * 2 * PI, r = 1 + 0.12 * cos(t - 0.9); return at(add(add(m, a1, 0.15 * cos(t) * r), [0, 1, 0], 0.22 * sin(t) * r)) }
      const pts = Array.from({ length: 15 }, (_, k) => p(k))
      if (-s * R[2][0] * -1 < -0.35) return []
      const res = shapeMarks({ subs: [{ pts, closed: true }], w: w * 0.85, shade: 0.4, seed: 4, over: 0 })
      if (u > 50) res.push(stroke(curve([2, 4, 6, 8, 9].map(k => { const q = p(k), m2 = at(m); return [lerp(m2[0], q[0], 0.58), lerp(m2[1], q[1], 0.6)] })), thin, {}))
      return res
    }
    const hides = ['bob', 'long', 'scarf', 'curly'].includes(o.hair)
    const ears = hides ? [] : [1, -1].map(s => ({ s, z: app(R, [s, 0, 0])[2] }))
    if (o.hair === 'scarf') { // the scarf goes on round the neck
      const wrap = [bone([0, -0.62, 0], [0, -1.05, 0.05], 0.66, 0.72, 0.2), bone([0, -1.05, 0.05], [0.1, -1.5, 0.3], 0.72, 0.5, 0.2)]
      out.push(...partMarks(trace(field(wrap, 0.2 * u), roomOf(wrap), step).slice(0, 1), { tone: o.hairTone ?? 0.35, colour: o.hairColour, w, seed: seed + 41 }))
      for (const k of [0, 1, 2]) out.push(stroke(curve([at([-0.62, -0.72 - k * 0.2, 0.2]), at([0, -1.02 - k * 0.2, 0.7]), at([0.62, -0.7 - k * 0.24, 0.2])]), thin, { o: 0.7, seed: k }))
    }
    for (const e of ears) if (e.z < 0) out.push(...ear(e.s))

    out.push(...partMarks(skullLoops, { w, shade: 0.2, soft: 1, seed, gap: clamp(u * 0.055, 6, 10) }))
    for (const e of ears) if (e.z >= 0) out.push(...ear(e.s))

    if (front > -0.25) {
      const hr = clamp(f.open, 0, 1.5)
      for (const s of [-1, 1]) {
        const cx = s * 0.285, cy = -0.01, hw = woman ? 0.155 : 0.145
        const lid = t => cy + 0.012 * t * s * s + 0.092 * hr * (1 - t * t) ** 0.8
        const low = t => cy - 0.05 * (1 - t * t) * (1 - f.low * 0.75) * min(1, hr * 1.6)
        const row = (fn, a = -1, b = 1, n = 9) => Array.from({ length: n }, (_, k) => { const t = lerp(a, b, k / (n - 1)); return [cx + t * hw * s, fn(t)] })
        if (big) {
          if (hr < 0.14) mark(row(t => cy + (f.arc ? 0.075 * (1 - t * t) - 0.02 : -0.04 * (1 - t * t))), w * 0.95)
          else {
            patch([...row(lid), ...row(low).reverse()], '#fff', 1)
            // iris and pupil, cut by the lids
            const ix = cx + f.gx * 0.05, iy = cy + 0.012 + f.gy * 0.032
            const disc = (r, c1, o1) => {
              const xs = Array.from({ length: 13 }, (_, k) => lerp(-r, r, k / 12))
              const lim = x => { const t = clamp(((x - cx) * s) / hw, -1, 1); return [low(t) , lid(t)] }
              const up = xs.map(x => { const [a, b] = lim(ix + x); return [ix + x, clamp(iy + sqrt(max(0, r * r - x * x)), a, b)] })
              const dn = xs.map(x => { const [a, b] = lim(ix + x); return [ix + x, clamp(iy - sqrt(max(0, r * r - x * x)), a, b)] }).reverse()
              patch([...up, ...dn], c1, o1)
            }
            disc(0.088, INK, 0.55); disc(0.05, INK, 1)
            const hl = [[-0.03, 0.03], [-0.005, 0.045], [0.004, 0.022], [-0.018, 0.012]].map(([a, b]) => [ix + a, iy + b])
            if (hr > 0.4) patch(hl, '#fff', 1)
            mark([...row(lid), [cx + s * (hw + 0.022), cy + 0.012]], w * 1.05)
            mark(row(low, -0.35, 0.95), thin * 0.8, { o: 0.75 })
            if (hr > 0.3) mark(row(t => lid(t) + 0.045 + 0.012 * t, -0.7, 0.95), thin * 0.7, { o: 0.6 })
          }
          if (f.tired) { mark(row(t => cy - 0.13 - 0.03 * (1 - t * t), -0.8, 0.7), thin * 0.8, { o: 0.65 }); mark(row(t => cy - 0.165 - 0.03 * (1 - t * t), -0.5, 0.5), thin * 0.7, { o: 0.5 }) }
        } else if (hr < 0.2) mark(row(t => cy + (f.arc ? 0.07 : -0.05) * (1 - t * t), -0.8, 0.8, 6), w * 0.8)
        else {
          const ry = 0.095 * min(1.15, 0.45 + hr * 0.6), ix = cx + f.gx * 0.035, iy = cy + f.gy * 0.03
          patch(Array.from({ length: 11 }, (_, k) => { const t = (k / 10) * 2 * PI; return [ix + 0.062 * cos(t), iy + ry * sin(t)] }), INK, 0.95)
          if (hr < 0.7 || f.low > 0.5) mark(row(t => cy + ry * 0.75 + 0.01 * t, -0.85, 0.9, 5), w * 0.7)
        }
        // brow
        const by = 0.215 + f.brow * 0.075 + (f.skew && s > 0 ? f.skew * 0.05 : 0)
        mark(Array.from({ length: 7 }, (_, k) => { const t = k / 6; return [s * lerp(0.13, 0.45, t), by + 0.035 * sin(PI * min(1, t * 1.15)) + (t - 0.42) * 0.17 * f.slant] }), w * (woman ? 1.0 : 1.35))
        // laughter and age lines near the eye
        if (f.smile > 0.8 && big) mark([[s * 0.47, -0.02], [s * 0.53, 0.01]], thin * 0.7, { o: 0.6 })
        if (f.blush > 0.05) for (let k = 0; k < 5; k++) mark([[cx + s * (-0.07 + k * 0.045) + 0.02, cy - 0.16], [cx + s * (-0.07 + k * 0.045) - 0.02, cy - 0.27]], w * 0.7, { c: 'accent', o: 0.75 * f.blush })
        if (f.tear) {
          const len = 0.34
          const drop = Array.from({ length: 8 }, (_, k) => [cx + s * 0.03 + 0.012 * sin(k), cy - 0.08 - (len * k) / 7])
          mark(drop, w * 1.15, { c: 'second' })
        }
      }
      // nose: a hook from the front, a ridge from the side
      const yaw = atan2(R[0][2], max(0.001, front)), ys = sign(yaw) || 1
      const P = p => at(p)
      if (abs(yaw) < 0.22) out.push(stroke(curve([P([-0.085, -0.3, 0.82]), P([-0.06, -0.37, 0.84]), P([0, -0.385, 0.9]), P([0.06, -0.37, 0.84]), P([0.09, -0.3, 0.82])]), thin * 1.1, {}))
      else if (abs(yaw) < 1.25) {
        out.push(stroke(curve([P([ys * 0.04, 0.1, 0.74]), P([ys * 0.03, -0.1, 0.83]), P([ys * 0.03, -0.25, 0.94]), P([ys * 0.0, -0.335, 0.9]), P([-ys * 0.05, -0.345, 0.82])]), w * 0.8, {}))
        out.push(stroke(curve([P([-ys * 0.1, -0.27, 0.8]), P([-ys * 0.125, -0.34, 0.8]), P([-ys * 0.09, -0.385, 0.82])]), thin, { o: 0.85 }))
      } else out.push(stroke(curve([P([-ys * 0.1, -0.25, 0.76]), P([-ys * 0.12, -0.33, 0.74]), P([-ys * 0.08, -0.38, 0.8])]), thin, {}))
      // mouth
      const my = -0.575, mw = 0.2 * f.wide
      const m1 = (t, k = 0) => [t * mw, my + f.smile * (0.085 * t * t - 0.035) + (f.skew ? f.skew * 0.05 * t : 0) + k * (1 - t * t), 0.02]
      const T = Array.from({ length: 11 }, (_, k) => k / 5 - 1)
      if (f.mouth > 0.06) {
        const up = T.map(t => m1(t, 0.05 * f.mouth)), dn = T.map(t => m1(t, -0.27 * f.mouth)).reverse()
        patch([...up, ...dn], '#fff', 1); patch([...up, ...dn], INK, 0.8)
        if (f.smile > 0.4) patch([...T.map(t => m1(t, 0.045 * f.mouth)), ...T.map(t => m1(t, -0.05 * f.mouth)).reverse()], '#fff', 1)
        mark(up, w * 0.9); mark(dn, w * 0.75)
      } else {
        mark(T.map(t => m1(t)), w)
        if (big) mark(T.slice(3, 8).map(t => { const [x, y] = m1(t); return [x * 0.75, y - 0.085] }), thin * 0.8, { o: 0.6 })
      }
      if (f.smile > 0.7) for (const s of [-1, 1]) mark([[s * (mw + 0.05), my + 0.1], [s * (mw + 0.075), my + 0.03], [s * (mw + 0.05), my - 0.03]], thin * 0.85, { o: 0.7 })
      if (o.glasses) for (const s of [-1, 1]) {
        const ring = Array.from({ length: 17 }, (_, k) => { const t = (k / 16) * 2 * PI; return [s * 0.29 + 0.2 * cos(t), -0.02 + 0.17 * sin(t), 0.05] })
        mark(ring, w * 0.8); if (s > 0) mark([[-0.09, 0.02, 0.06], [0, 0.045, 0.08], [0.09, 0.02, 0.06]], w * 0.7)
      }
      if (o.beard) {
        const lineB = line([[0, -0.62], [22, -0.5], [40, -0.44], [62, -0.3], [80, 0.0], [90, 0.0], [95, -9], [180, -9]])
        const B = { c: [0, -0.12, 0.06], r: [0.72, 0.98, 0.78] }
        const loops = trace(q => max(field(skull, 0.2 * u)(q) - 0.02 * u, cover(B, q, p => lineB(abs((atan2(p[0], p[2]) * 180) / PI)) - p[1])), roomOf(skull), step)
        out.push(...partMarks(loops.slice(0, 1), { fill: 'none', tone: 0.6, w: thin, shade: 0.3, seed: seed + 8 }))
        if (!f.mouth) mark(T.map(t => m1(t)), w)
      }
    }

    // hair
    /** Below zero where h(point on the ball) > 0 and the point is on our side. */
    function cover(E, q, h) {
      const x = (q[0] - c[0]) / u, y = -(q[1] - c[1]) / u, Rt = flip(R)
      const og = sub(app(Rt, [x, y, 0]), E.c), d = app(Rt, [0, 0, 1])
      const a = d.reduce((s, v, i) => s + (v / E.r[i]) ** 2, 0), b = d.reduce((s, v, i) => s + (v * og[i]) / E.r[i] ** 2, 0), k = og.reduce((s, v, i) => s + (v / E.r[i]) ** 2, 0) - 1
      const disc = b * b - a * k
      const t = (-b + sqrt(max(0, disc))) / a
      return -h(add(add(og, d, t), E.c)) * u * 0.8
    }
    if (o.mid) out.push(...o.mid) // from behind, the neck comes between the head and the hair
    const hat = o.hat || (HAIR[o.hair]?.hat && o.hair !== 'scarf' ? o.hair : null), own = hat && hat === o.hair ? 'short' : o.hair || 'short'
    for (const H of [HAIR[own], hat && HAIR[hat]]) {
      if (!H) continue
      const under = hat && !H.hat ? line(HAIR[hat].line) : null
      const E = { c: [0, 0.27, -0.1], r: H.r }
      const hl = line(H.line)
      const side = p => (atan2(p[0], p[2]) * 180) / PI
      const limit = p => hl(abs(side(p))) + (H.part ? -0.1 * H.part * sin(rad(side(p) * 2)) * (abs(side(p)) < 60 ? 1 : 0) : 0) + (H.wild || H.long === 0 ? 0.035 * sin(side(p) * 0.42) : 0)
      const shell = [blob(E.c, E.r), ...H.lumps.map(([m, r]) => blob(m, r, 0.12))]
      const lumps = shell.slice(1)
      const fluff = H.curls || H.wild ? (q => { const a = atan2(q[1] - c[1], q[0] - c[0]); return u * (H.curls ? 0.045 * abs(sin(a * 8 + 1)) : 0.035 * abs(sin(a * 5.5 + 2))) }) : () => 0
      const outer = field(shell, 0.12 * u)
      const F = q => { const v = cover(E, q, p => p[1] - (H.long ? max(limit(p), -0.42) : limit(p))); return max(outer(q) - fluff(q), v, under ? cover(E, q, p => under(abs(side(p))) + 0.06 - p[1]) : -1e9, H.window ? cover(FACE, q, p => max((abs(side(p)) - H.window) / 40, p[1] - 0.22)) : -1e9) }
      const FACE = { c: [0, -0.1, 0.04], r: [0.73, 1.0, 0.84] } // hair never crosses this window
      const loops = trace(F, roomOf(shell).map((v, k) => v + (k < 2 ? -8 : 8)), step).slice(0, 2)
      const tone = o.hairTone ?? (H.hat ? 0.35 : 0.9)
      const hc = o.hairColour
      const hang = []
      const plain = H.hat || H.buzz
      const lock = (parts, k, m) => partMarks(trace(field(parts, k * u), roomOf(parts), step).slice(0, 1), { tone, colour: hc, w: w * 0.85, angle: -80, ...m })
      const fall = (a, b, n, k0) => { // strands that hang inside a mass of hair
        for (let k = 0; k < n; k++) {
          const x = (k + 0.5) / n - 0.5 + (hash(seed + k0, k) - 0.5) * 0.12, y0 = hash(seed + k0 + 1, k) * 0.35, y1 = 0.7 + hash(seed + k0 + 2, k) * 0.36
          const p = t => { const q = mix(a.p, b.p, t); return at([q[0] + x * 2 * lerp(a.r, b.r, t) * 0.92, q[1], q[2]]) }
          hang.push(stroke(curve([p(y0), p(lerp(y0, y1, 0.4)), p(lerp(y0, y1, 0.75)), p(y1)]), thin * (0.7 + hash(seed + k0 + 3, k) * 0.7), { o: 0.85, seed: k }))
        }
      }
      if (H.long) { hang.push(...lock([cap(at([0, -0.1, -0.42]), at([0, -1.6, -0.5]), 0.72 * u, 0.62 * u)], 0, { seed: seed + 21 })); fall({ p: [0, 0, -0.42], r: 0.72 }, { p: [0, -2.1, -0.5], r: 0.62 }, big ? 22 : 9, 50) }
      if (H.tail) { hang.push(...lock([cap(at([0, 0.5, -0.95]), at([0, 0.1, -1.35]), 0.15 * u, 0.24 * u), cap(at([0, 0.1, -1.35]), at([0.05, -0.8, -1.3]), 0.24 * u, 0.06 * u, 0.1 * u)], 0.1, { seed: seed + 22 })); for (const x of [-0.1, 0, 0.1]) hang.push(stroke(curve([at([x * 0.6, 0.45, -1]), at([x * 1.3, 0.1, -1.38]), at([x, -0.35, -1.4]), at([x * 0.4, -0.85, -1.3])]), thin, { o: 0.85 })) }
      const fillOnly = partMarks(loops, { tone: H.buzz ? 0.42 : tone, colour: hc, w: 0, seed: seed + 20, shade: plain ? 0.35 : 0.3, gap: clamp(u * 0.06, 6, 11), fill: H.buzz ? 'none' : undefined, }).filter(m => plain || m.k !== 'hatch' || hc)
      const hairMarks = fillOnly
      if (loops[0]) {
        if (plain) hairMarks.push(...partMarks(loops, { fill: 'none', shade: 0, w: H.buzz ? thin * 0.8 : w }).filter(m => m.k === 'line'))
        else for (const l of loops) if (lengthOf(l) > u * 0.8) hairMarks.push(...feather(l, { size: u * (H.curls ? 0.2 : H.wild ? 0.3 : 0.42), flick: u * (H.curls ? 0.07 : H.wild ? 0.075 : H.tied ? 0.02 : 0.055), curl: H.curls, w: w * 0.95, seed: seed + 2, dir: 1, inner: p => outer(p) < -0.05 * u }))
      }
      // strands run from the parting to the hairline and a little past it
      if (!plain && !H.curls) {
        const n = big ? 78 : u > 45 ? 34 : 18, crown = H.tied ? norm(sub(H.tied, E.c)) : norm(H.from || [0.34, 0.72, 0.6])
        const t1 = norm(crossv(crown, [0, 0, 1])), t2 = crossv(crown, t1)
        for (let k = 0; k < n; k++) {
          const a = ((k + hash(seed, k) * 0.8) / n) * 2 * PI, s0 = 0.2 + hash(seed + 1, k) ** 1.4 * 1.25, s1 = s0 + 0.5 + hash(seed + 2, k) * 1.2, run = [], past = 0.02 + hash(seed + 6, k) * (H.wild ? 0.16 : H.tied ? 0 : H.sweep ? 0.05 : 0.09)
          const swirl = H.tied ? 0 : 0.3 + (H.wild ? hash(seed + 7, k) * 0.7 : 0)
          for (let j = 0; j <= 10; j++) {
            const ph = lerp(s0, s1, j / 10), b1 = a + ph * swirl, dir = add([crown[0] * cos(ph), crown[1] * cos(ph), crown[2] * cos(ph)], [t1[0] * cos(b1) + t2[0] * sin(b1), t1[1] * cos(b1) + t2[1] * sin(b1), t1[2] * cos(b1) + t2[2] * sin(b1)], sin(ph))
            const p = [E.c[0] + dir[0] * E.r[0], E.c[1] + dir[1] * E.r[1], E.c[2] + dir[2] * E.r[2]]
            const vis = app(R, norm([dir[0] / E.r[0], dir[1] / E.r[1], dir[2] / E.r[2]]))[2] > 0.02
            if (vis && p[1] > limit(p) - past && !(under && p[1] > under(abs(side(p))))) run.push(at(p)); else if (run.length > 1) break
          }
          if (run.length > 2) hairMarks.push(stroke(curve(run), thin * (0.5 + hash(seed + 3, k) ** 2 * (H.tied ? 0.8 : 1.3)), { o: H.tied ? 0.75 : 0.9, seed: k }))
        }
      }
      if (H.tied && !hat) { // a parting and a few loose strands, or it reads as a cap
        const top = (x, a) => { const y = sin(a), z = cos(a); return at([x * (1 - a * 0.4), E.c[1] + y * E.r[1] * 1.0, E.c[2] + z * E.r[2] * 1.0]) }
        if (front > 0.15) for (const q of [0, 1, 2]) hairMarks.push(stroke(curve([top(0.12 + q * 0.012, 0.5), top(0.1 - q * 0.02, 0.85), top(0.06, 1.25)]), thin * (q ? 0.6 : 1.1), { o: 0.9, seed: q }))
        for (const s of [-1, 1]) {
          if (app(R, norm([s, 0, 0.5]))[2] < 0.05) continue
          for (const q of [0, 1, 2]) hairMarks.push(stroke(curve([at([s * (0.52 - q * 0.05), 0.5 + q * 0.03, 0.52]), at([s * (0.69 + q * 0.02), 0.2, 0.4 - q * 0.05]), at([s * (0.72 + q * 0.035), -0.12, 0.34 - q * 0.05]), at([s * (0.66 + q * 0.06), -0.5 + q * 0.14, 0.42 - q * 0.08])]), thin * (1.2 - q * 0.25), { o: 0.95, seed: q + 3 }))
        }
      }
      if (H.long === 0) for (const s of [-1, 1]) for (let k = 0; k < (big ? 13 : 5); k++) { // the sides of a bob hang straight
        const z = lerp(-0.45, 0.4, hash(seed + 70 + s, k)), x = s * (0.92 - 0.25 * abs(z)), y0 = 0.15 - hash(seed + 71, k) * 0.35
        if (app(R, [s, 0, z * 0.5])[2] < 0.05) continue
        const run = [y0, y0 - 0.3, y0 - 0.55, -0.62 - hash(seed + 72, k) * 0.24].map((y, i) => at([x * (1 - 0.05 * i), y, z])).filter(p => F(p) < -0.01 * u)
        if (run.length > 2) hairMarks.push(stroke(curve(run), thin * (0.5 + hash(seed + 73, k) ** 2 * 1.2), { o: 0.9, seed: k }))
      }
      if (H.curls) for (let k = 0; k < (big ? 60 : 26); k++) {
        const a = hash(seed, k) * 2 * PI, r = sqrt(hash(seed + 1, k)) * 1.05, m = [c[0] + cos(a) * r * u, c[1] - 0.35 * u + sin(a) * r * u * 0.95]
        if (F(m) > -0.07 * u) continue
        const q = u * (0.06 + 0.05 * hash(seed + 4, k)), s = hash(seed + 5, k) * 6
        hairMarks.push(stroke(Array.from({ length: 9 }, (_, j) => [m[0] + cos(s + j * 0.62) * q * (1 - j * 0.05), m[1] + sin(s + j * 0.62) * q * (1 - j * 0.05)]), thin, { o: 0.85, seed: k }))
      }
      if (H.hat === 'beanie') { const rim = []; for (let k = -90; k <= 90; k += 10) { const a = rad(k), p = [E.c[0] + sin(a) * E.r[0] * 0.98, limit([sin(a), 0, cos(a)]) + 0.24, E.c[2] + cos(a) * E.r[2] * 0.98]; if (app(R, norm([p[0], 0, p[2]]))[2] > 0) rim.push(at(p)) } if (rim.length > 2) hairMarks.push(stroke(curve(rim), w * 0.8)) }
      if (H.hat === 'cap') {
        const rim = [], lip = []
        for (let k = -62; k <= 62; k += 8) { const a = rad(k); const p = [sin(a) * 0.8, 0.36 - abs(k) * 0.0012, -0.1 + cos(a) * 0.93]; rim.push(at(p)); lip.push(at([sin(a) * 0.72, 0.26 - 0.1 * cos(a) , -0.1 + cos(a) * 0.93 + 0.55 * cos(a * 1.4)])) }
        if (front > -0.3) hairMarks.push(...shapeMarks({ subs: [{ pts: [...curve(rim), ...curve(lip).reverse()], closed: true }], tone: (o.hairTone ?? 0.35) + 0.2, colour: hc, w: w * 0.9, seed: 9, over: 0 }))
      }
      if (front < 0) out.push(...hairMarks, ...hang)
      else { out.push(...hairMarks); behind.push(...hang) }
      if (H.long && front > -0.3) for (const s of [-1, 1]) {
        const P3 = [[s * 0.73, 0.1, 0.12], [s * 0.8, -0.65, 0.14], [s * 0.72, -1.55, 0.42]], far = app(R, [s, 0, 0.1])[2] < -0.12
        const parts = [cap(at(P3[0]), at(P3[1]), 0.17 * u, 0.18 * u), cap(at(P3[1]), at(P3[2]), 0.17 * u, 0.05 * u, 0.1 * u)]
        const m = partMarks(trace(field(parts, 0.1 * u), roomOf(parts), step).slice(0, 1), { tone, colour: hc, w: w * 0.85, seed: seed + 30 + s, angle: -82, skip: p => F(p) < 0 }).filter(q => q.k !== 'hatch' || hc)
        for (let k = 0; k < (big ? 9 : 4); k++) { const x = (hash(seed + 60 + s, k) - 0.5) * 0.24, y = hash(seed + 61, k) * 0.3; m.push(stroke(curve([at(add(mix(P3[0], P3[1], y), [x * 0.7, 0, 0])), at(add(P3[1], [x, 0, 0])), at(add(mix(P3[1], P3[2], 0.5), [x * 0.8, 0, 0])), at(add(P3[2], [x * 0.25, 0.1 - y * 0.6, 0]))]), thin * (0.7 + y * 2), { o: 0.85, seed: k })) }
        ;(far ? behind : out).push(...m)
      }
    }
    return { behind, out, skullLoops }
  }

  // ---- hands
  // joints: how far each finger bends at its three knuckles, from index to little finger; thumb: [across the palm, bend]
  const HANDS = {
    rest: { bend: [[20, 24, 12], [26, 28, 16], [31, 31, 18], [36, 32, 20]], spread: 1.2, thumb: [34, 10] },
    open: { bend: [[2, 4, 3], [0, 3, 2], [3, 5, 3], [6, 8, 4]], spread: 11, thumb: [8, 6] },
    flat: { bend: [[2, 3, 2], [0, 3, 2], [2, 3, 2], [4, 4, 2]], spread: 3, thumb: [16, 8] },
    fist: { bend: [[82, 95, 62], [84, 97, 62], [84, 97, 62], [82, 95, 60]], spread: 0, thumb: [74, 48] },
    grip: { bend: [[62, 78, 40], [64, 80, 42], [66, 80, 42], [66, 78, 40]], spread: 1, thumb: [70, 34] },
    point: { bend: [[4, 4, 2], [80, 96, 60], [84, 97, 62], [82, 95, 60]], spread: 0, thumb: [66, 40] },
    hold: { bend: [[34, 42, 26], [38, 46, 28], [42, 48, 30], [48, 50, 30]], spread: 4, thumb: [40, 14] },
    cup: { bend: [[28, 26, 14], [28, 28, 16], [30, 28, 16], [32, 30, 18]], spread: 1, thumb: [34, 12] },
    pinch: { bend: [[48, 46, 18], [30, 34, 16], [24, 28, 14], [18, 22, 12]], spread: 5, thumb: [52, 26] },
  }
  /** Marks of a hand. at: wrist on the page. F: matrix whose columns are thumb side, fingers, palm (already in view). */
  function hand(at, size, F, g, o = {}) {
    const H = typeof g === 'string' ? HANDS[g] || HANDS.rest : g
    const put = p => { const q = app(F, p); return [at[0] + q[0] * size, at[1] - q[1] * size, q[2]] }
    const w = o.w ?? clamp(size * 0.045, 3.2, 7), big = size > 230
    const X = [0.155, 0.055, -0.045, -0.14], Y = [0.5, 0.525, 0.5, 0.445], LEN = [0.4, 0.45, 0.42, 0.33], RAD = [0.054, 0.056, 0.053, 0.046]
    const chains = X.map((x, k) => {
      const spread = rad((1.4 - k) * H.spread)
      let p = [x, Y[k], 0], bend = 0
      const joints = [p]
      ;[0.45, 0.3, 0.25].forEach((share, j) => { bend += rad(H.bend[k][j]); const l = LEN[k] * share; p = add(p, [sin(spread) * cos(bend) * l, cos(spread) * cos(bend) * l, sin(bend) * l]); joints.push(p) })
      return { joints, r: RAD[k], k }
    })
    const ta = rad(H.thumb[0]), tb = rad(H.thumb[1])
    const t0 = [0.13, 0.12, 0.05], d1 = norm([cos(ta) * 0.72, 0.68, sin(ta) * 0.8]), d2 = norm([cos(ta + tb) * 0.5, 0.86, sin(ta + tb) * 0.85])
    const t1 = add(t0, d1, 0.2), t2 = add(t1, d2, 0.17), t3 = add(t2, norm(add(d2, [-0.15, 0.1, 0.05])), 0.12)
    chains.push({ joints: [t0, t1, t2, t3], r: 0.062, thumb: 1, k: 4 })
    const palm = [...X.map((x, k) => cap(put([x * 0.75, 0.07, 0]), put([x, Y[k] - 0.02, 0]), size * 0.08, size * 0.066)), cap(put([0.1, 0.12, 0.05]), put([0.15, 0.3, 0.03]), size * 0.1, size * 0.06), cap(put([0, -0.08, 0]), put([0, 0.1, 0]), size * 0.095, size * 0.12)]
    const step = max(2.2, size / 55)
    const inPalm = field(palm, 0.05 * size)
    // the palm keeps no line where a straight finger grows out of it
    const W0 = put([0, -0.08, 0]), roots = chains.filter(c => c.thumb || H.bend[c.k][0] < 50).map(c => { const a = put(c.joints[0]), b = put(c.joints[1]); return p => dist(p, cap(a, b, c.r * size, c.r * size)) })
    const parts = [{ z: put([0, 0.3, 0.0])[2], draw: () => partMarks(trace(inPalm, roomOf(palm), step).slice(0, 1), { w, shade: o.shade ?? 0.3, tone: o.tone, seed: 3, skip: p => hypot(p[0] - W0[0], p[1] - W0[1]) < size * 0.13 || roots.some(f => f(p) < -size * 0.004) }) }]
    for (const c of chains) {
      const P = c.joints.map(put), r = c.r * size
      const caps = [cap(P[0], P[1], r * 1.06, r), cap(P[1], P[2], r, r * 0.94), cap(P[2], P[3], r * 0.94, r * 0.8)]
      const f = field(caps, r * 0.35)
      const base = P[0], reach = r * (c.thumb ? 2.0 : 1.3)
      parts.push({
        z: (P[1][2] + P[2][2] + P[3][2]) / 3 + (!c.thumb && H.bend[c.k][0] < 12 ? 0.08 : 0) + (c.thumb ? 0.01 : 0) + c.k * 0.0005,
        draw: () => {
          const m = partMarks(trace(f, roomOf(caps), max(1.8, step * 0.7)).slice(0, 1), { w, shade: 0.24, tone: o.tone, seed: 5 + c.k, gap: 8, skip: p => hypot(p[0] - base[0], p[1] - base[1]) < reach && inPalm(p) < w * 0.4 })
          if (size > 120) {
            // creases at the knuckles, a nail when we see the back of the finger
            const back = -app(F, [0, 0, 1])[2]
            for (const j of c.thumb ? [2] : [1, 2]) { const a = P[j - 1], b = P[j + 1], l = hypot(b[0] - a[0], b[1] - a[1]) || 1, n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; m.push(stroke([[P[j][0] + n[0] * r * 0.45, P[j][1] + n[1] * r * 0.45], [P[j][0] - n[0] * r * 0.35, P[j][1] - n[1] * r * 0.35]], w * 0.5, { o: 0.6 })) }
            const seg = [P[3][0] - P[2][0], P[3][1] - P[2][1]], l = hypot(...seg)
            if (back > 0.15 && l > r * 0.8) { const e = [seg[0] / l, seg[1] / l], n = [-e[1], e[0]], q = (a, b) => [P[3][0] + e[0] * r * a + n[0] * r * b, P[3][1] + e[1] * r * a + n[1] * r * b]; m.push(stroke(curve([q(0.45, -0.42), q(-0.35, -0.46), q(-0.62, 0), q(-0.35, 0.46), q(0.45, 0.42)]), w * 0.5, { o: 0.75 })) }
          }
          return m
        },
      })
    }
    const palmUp = app(F, [0, 0, 1])[2]
    if (size > 230 && palmUp > 0.35) { // the lines of the palm
      const crease = (pts, k) => stroke(curve(pts.map(p => put([p[0], p[1], 0.06]))), w * k, { o: 0.65, seed: 4 })
      parts.push({ z: parts[0].z + 0.02, draw: () => [crease([[0.13, 0.36], [0.05, 0.27], [0.03, 0.14], [0.05, 0.04]], 0.6), crease([[0.14, 0.38], [0.02, 0.33], [-0.12, 0.24]], 0.5), crease([[0.06, 0.45], [-0.05, 0.39], [-0.17, 0.37]], 0.5)] })
    }
    if (size > 230 && palmUp < -0.35 && H.bend[1][0] < 70) parts.push({ z: 9, draw: () => [0, 1, 2, 3].map(k => { const a = put([X[k] * 0.98, Y[k] - 0.07, -0.06]), b = put([X[k] * 0.78, Y[k] - 0.24, -0.06]); return stroke([a, b], w * 0.5, { o: 0.5, seed: k }) }) })
    parts.sort((a, b) => a.z - b.z)
    const cut = o.between ? parts.findIndex(p => p.z > (o.betweenZ ?? 0.06)) : -1
    const out = []
    parts.forEach((p, k) => { if (k === cut) out.push(...o.between); out.push(...p.draw()) })
    if (o.between && cut < 0) out.push(...o.between)
    return out
  }

  Kit._people = { FACES, FACE0, HAIR, HANDS, head, hand, trace, field, cap, roomOf, partMarks, stroke, curve, app, mul, flip, yawM, nodM, rollM, add, sub, dot, crossv, norm, mix, smin }
})()

;(function () {
  const Kit = window.Kit
  const { tag, bounds, outline, hatch, shapeMarks, wave, hash, poly, lengthOf, colour, node, seedOf, lerp, clamp, smooth, rad, INK } = Kit._
  const { FACES, FACE0, HANDS, head, hand, trace, field, cap, roomOf, partMarks, stroke, curve, app, mul, flip, yawM, nodM, rollM, add, sub, dot, crossv, norm, mix } = Kit._people
  const { sin, cos, abs, min, max, hypot, sqrt, PI, floor, round, sign } = Math

  // Sizes are hundredths of the person's height. x: right of the picture when the person faces us, y: up, z: towards where they look.
  // pel: hips. hr hl: wrists. er el: where the elbows point. fr fl: feet. kr kl: where the knees point. gr gl: what the hands do.
  const BASE = {
    pel: [0, 52, 0], lean: 0, bend: 0, side: 0, twist: 0, nod: 0, look: 0, tilt: 0, shrug: 0,
    hr: [14.5, 44, 3], hl: [-14.5, 44, 3], er: [0.5, 0, -1], el: [-0.5, 0, -1], pr: null, pl: null, yr: null, yl: null,
    fr: [6, 0, 0.5], fl: [-6, 0, -0.5], kr: [0.2, 0, 1], kl: [-0.2, 0, 1], toe: 14, hrl: 0, hll: 0, gr: 'rest', gl: 'rest',
  }
  const SIT = { pel: [0, 27, -4], lean: 4, bend: 4, fr: [6.5, 0, 21], fl: [-6.5, 0, 20], hr: [7.5, 33.5, 14], hl: [-7.5, 33.5, 14], er: [1, 0, -0.6], el: [-1, 0, -0.6], pr: [0, -1, 0], pl: [0, -1, 0] }
  const POSES = {
    stand: {},
    relaxed: { side: 2, fr: [7, 0, 2], fl: [-5, 0, -1], hr: [13.5, 45, 4], hl: [-13.5, 44, 2], tilt: 3 },
    tired: { lean: 6, bend: 12, nod: 14, shrug: -1, hr: [12, 41, 8], hl: [-12, 41, 8] },
    sit: SIT,
    slump: { ...SIT, lean: 10, bend: 26, nod: 18, hr: [3.5, 31.5, 20], hl: [-3.5, 31.5, 19], pr: [-0.5, -0.8, 0], pl: [0.5, -0.8, 0], er: [1, 0, -0.2], el: [-1, 0, -0.2] },
    scroll: { ...SIT, lean: 6, bend: 24, nod: 20, hr: [3, 46, 23], hl: [-6.5, 33.5, 15], er: [0.8, -1, 0], pr: [-0.1, 0.6, -0.75], yr: [-0.2, 0.75, 0.6], gr: 'hold' },
    despair: { ...SIT, lean: 20, bend: 30, nod: 26, hr: [6.5, 46, 28], hl: [-6.5, 46, 28], er: [0.8, -1, 0.1], el: [-0.8, -1, 0.1], pr: [-0.9, 0.1, -0.5], pl: [0.9, 0.1, -0.5], yr: [-0.1, 1, 0.1], yl: [0.1, 1, 0.1], gr: 'cup', gl: 'cup' },
    floor: { pel: [0, 7, -8], lean: 2, bend: 24, nod: 16, fr: [5, 0, 17], fl: [-5, 0, 17], hr: [-1, 21, 23], hl: [1, 23, 23], er: [1, -0.2, 0.2], el: [-1, -0.2, 0.2], kr: [0.1, 1, 0.3], kl: [-0.1, 1, 0.3], gr: 'cup', gl: 'cup' },
    drive: { ...SIT, lean: -6, bend: 8, hr: [8, 58, 26], hl: [-8, 58, 26], fr: [6, 4, 30], fl: [-6, 4, 28], er: [0.5, -1, 0], el: [-0.5, -1, 0], pr: [0, -0.2, 1], pl: [0, -0.2, 1], gr: 'grip', gl: 'grip' },
    lounge: { ...SIT, lean: -22, bend: 14, nod: 8, fr: [8, 0, 27], fl: [-6, 0, 24], hr: [12, 30, 8], hl: [-9, 33, 12] },
    type: { ...SIT, lean: 8, bend: 10, nod: 12, hr: [6.5, 45, 27], hl: [-6.5, 45, 27], er: [1, -0.8, -0.4], el: [-1, -0.8, -0.4], gr: 'cup', gl: 'cup' },
    phone: { nod: 24, bend: 6, hr: [5, 66, 17], hl: [-13.5, 44, 4], er: [0.6, -1, -0.2], pr: [0, 0.45, -0.9], yr: [-0.15, 0.9, 0.35], gr: 'hold' },
    call: { tilt: -5, hr: [9.5, 88, 3], er: [1, -0.5, 0.4], pr: [-1, 0, 0], yr: [-0.2, 1, -0.1], gr: 'hold' },
    think: { nod: 6, tilt: 4, hr: [3.4, 80, 12.5], hl: [4, 63.5, 11], er: [0.4, -1, 0.3], el: [-1, -0.6, 0.2], pr: [-0.5, 0.1, -0.8], yr: [-0.45, 0.8, -0.2], gr: 'pinch', gl: 'cup', pl: [0, 0.6, -0.6] },
    talk: { hr: [16, 66, 15], hl: [-13, 47, 7], er: [0.8, -1, -0.4], pr: [-0.5, 0.7, 0.2], yr: [0.4, 0.5, 0.7], gr: 'open' },
    explain: { hr: [17, 66, 15], hl: [-17, 64, 15], er: [0.8, -1, -0.4], el: [-0.8, -1, -0.4], pr: [-0.6, 0.7, 0], pl: [0.6, 0.7, 0], yr: [0.4, 0.4, 0.7], yl: [-0.4, 0.4, 0.7], gr: 'open', gl: 'open' },
    shrug: { shrug: 3.4, tilt: 7, hr: [22, 64, 10], hl: [-22, 64, 10], er: [0.6, -1, -0.2], el: [-0.6, -1, -0.2], pr: [0, 1, 0.2], pl: [0, 1, 0.2], yr: [1, 0.2, 0.3], yl: [-1, 0.2, 0.3], gr: 'open', gl: 'open' },
    point: { hr: [24, 80, 17], er: [0.4, -1, -0.2], pr: [0, -1, 0], gr: 'point', look: 14 },
    pointup: { hr: [15, 91, 11], er: [1, -0.8, 0], pr: [-0.4, 0, 0.9], yr: [0, 1, 0], gr: 'point' },
    wave: { hr: [21, 93, 6], er: [1, -1, 0], pr: [0, 0, 1], yr: [0.15, 1, 0], gr: 'open', tilt: 4 },
    cheer: { hr: [19, 111, 3], hl: [-19, 111, 3], er: [1, 0, 0], el: [-1, 0, 0], pr: [0, 0, 1], pl: [0, 0, 1], gr: 'fist', gl: 'fist', nod: -10 },
    reach: { lean: 5, hr: [5, 74, 31], er: [0.6, -1, 0], pr: [0, -0.4, 1], yr: [0, 1, 0.4], gr: 'flat', fr: [5, 0, 7], fl: [-5, 0, -6], hll: 2 },
    hips: { hr: [10.5, 57, 1.5], hl: [-10.5, 57, 1.5], er: [1, 0, -0.35], el: [-1, 0, -0.35], pr: [-0.6, 0, -0.8], pl: [0.6, 0, -0.8], yr: [-0.7, -0.5, 0.5], yl: [0.7, -0.5, 0.5], gr: 'fist', gl: 'fist', fr: [8, 0, 1], fl: [-8, 0, 0] },
    crossed: { hr: [-4.5, 68, 10.5], hl: [5, 66, 9], er: [1, -0.8, 0.1], el: [-1, -0.8, 0.1], pr: [0, 0, -1], pl: [0, 0, -1], gr: 'fist', gl: 'fist' },
    hug: { hr: [4, 74, 17], hl: [-4, 70, 17], er: [1, -0.4, 0.2], el: [-1, -0.4, 0.2], pr: [0, 0, -1], pl: [0, 0, -1], yr: [-1, 0, 0.2], yl: [1, 0, 0.2], gr: 'cup', gl: 'cup', lean: 4, nod: 8 },
    heart: { hr: [-1, 72, 9.5], hl: [-13.5, 44, 4], er: [1, -0.7, 0], pr: [0, 0, -1], yr: [-1, 0.25, 0], gr: 'flat', nod: 8 },
    carry: { hr: [7, 58, 17], hl: [-7, 58, 17], er: [0.7, -1, -0.4], el: [-0.7, -1, -0.4], pr: [-0.5, 0.8, 0], pl: [0.5, 0.8, 0], gr: 'cup', gl: 'cup' },
    overhead: { hr: [17, 112, 1], hl: [-17, 112, 1], er: [1, -0.2, 0.2], el: [-1, -0.2, 0.2], pr: [0, 0.2, 1], pl: [0, 0.2, 1], yr: [0, 1, 0], yl: [0, 1, 0], gr: 'grip', gl: 'grip', fr: [9, 0, 0], fl: [-9, 0, 0], nod: -6 },
    rack: { hr: [13, 78, 10], hl: [-13, 78, 10], er: [0.6, -1, 0.5], el: [-0.6, -1, 0.5], pr: [0, 0.2, 1], pl: [0, 0.2, 1], yr: [0, 1, 0], yl: [0, 1, 0], gr: 'grip', gl: 'grip', fr: [9, 0, 0], fl: [-9, 0, 0] },
    deadlift: { pel: [0, 40, -13], lean: 52, bend: 4, nod: -34, hr: [12, 24, 9], hl: [-12, 24, 9], er: [1, 0, 0], el: [-1, 0, 0], pr: [0, 0, -1], pl: [0, 0, -1], gr: 'grip', gl: 'grip', fr: [8, 0, 0], fl: [-8, 0, 0], kr: [0.3, 0, 1], kl: [-0.3, 0, 1] },
    hold: { hr: [14, 43, 3], hl: [-14, 43, 3], gr: 'grip', gl: 'grip', fr: [8, 0, 0], fl: [-8, 0, 0] },
    crouch: { pel: [0, 20, -8], lean: 22, bend: 14, fr: [6, 0, 3], fl: [-6, 0, 0], hr: [9, 27, 18], hl: [-9, 27, 18], er: [1, 0, 0.2], el: [-1, 0, 0.2], kr: [0.35, 0.2, 1], kl: [-0.35, 0.2, 1], hrl: 3, hll: 3 },
    lie: { hr: [12, 50, 5], hl: [-12, 50, 5], fr: [5, 0, 0], fl: [-5, 0, 0], toe: 20 },
    sleep: { hr: [6, 84, 10], hl: [-3, 60, 14], er: [0.4, -1, 0.4], el: [-1, -0.6, 0.4], fr: [4, 14, -14], fl: [-4, 10, -6], bend: 12, nod: 14, kr: [0, 0.3, 1], kl: [0, 0.3, 1], gr: 'cup', gl: 'cup' },
  }
  /** Walking and running are poses with a moment in the stride: 0 to 1 is two steps. */
  const stride = (ph, run) => {
    const q = ph * 2 * PI, len = run ? 21 : 14, lift = run ? 17 : 6, arm = run ? 17 : 13
    const leg = a => { const c = cos(a), s = sin(a), up = max(0, s); return { f: [0, up * lift, c * len - (run ? 4 : 0)], heel: c < 0 ? -c * (run ? 7 : 4.5) + up * 2 : 0 } }
    const A = leg(q), B = leg(q + PI)
    const swing = cos(q)
    const h = (x, s) => run ? [x * 0.8, 62 + 6 * s, 6 + arm * s] : [x, 45 + 2.5 * abs(s), 3 + arm * s]
    return {
      pel: [0, (run ? 50 : 51) + (run ? 2.2 : 0.9) * abs(sin(q)), 0], lean: run ? 14 : 4, bend: 2, twist: -8 * swing, nod: run ? -6 : 0,
      fr: [4, A.f[1], A.f[2]], fl: [-4, B.f[1], B.f[2]], hrl: A.heel, hll: B.heel,
      hr: h(13.5, -swing), hl: h(-13.5, swing), er: [0.4, 0, -1], el: [-0.4, 0, -1], gr: run ? 'fist' : 'rest', gl: run ? 'fist' : 'rest', toe: 6,
    }
  }
  const poseOf = (name, ph = 0) => ({ ...BASE, ...(name === 'walk' || name === 'run' ? stride(ph, name === 'run') : POSES[name] || {}) })
  const between = (a, b, t) => {
    const o = {}
    for (const k in BASE) {
      const u = a[k], v = b[k]
      o[k] = typeof u === 'number' && typeof v === 'number' ? lerp(u, v, t) : Array.isArray(u) && Array.isArray(v) ? mix(u, v, t) : t < 0.5 ? u : v
    }
    return o
  }

  /** The bend of an arm or a leg that reaches from a to target. */
  const reach = (a, target, l1, l2, pole) => {
    let d = sub(target, a), l = hypot(...d)
    const L = clamp(l, abs(l1 - l2) + 0.5, l1 + l2 - 0.15), u = norm(d)
    const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = sqrt(max(0, l1 * l1 - x * x))
    let n = sub(pole, [u[0] * dot(pole, u), u[1] * dot(pole, u), u[2] * dot(pole, u)])
    n = hypot(...n) < 0.01 ? [0, 0, 1] : norm(n)
    return { mid: add(add(a, u, x), n, h), end: add(a, u, L) }
  }

  const TOPS = {
    tee: { sleeve: 0.62, hem: -3 },
    tank: { sleeve: 0, hem: -3 },
    shirt: { sleeve: 1, hem: -4, buttons: 1 },
    hoodie: { sleeve: 1, hem: -5, loose: 1.2, hood: 1 },
    jacket: { sleeve: 1, hem: -5, loose: 1, open: 1 },
    coat: { sleeve: 1, hem: -24, loose: 1.6, open: 1 },
    dress: { sleeve: 0.45, hem: -26, flare: 1 },
  }

  /** Everything about a person at one moment, as marks. */
  function person(o, st) {
    const S = st.height / 100, P = st.pose, seed = o.seed || 1
    const w = o.w ?? clamp(S * 0.72, 4.2, 8)
    const kid = o.body === 'kid', woman = o.body === 'woman'
    const base = mul(nodM(o.above ?? 5), yawM(st.turn))
    const spin = rad(st.rot || 0), cs = cos(spin), sn = sin(spin)
    const put = p => { const q = app(base, p), X = q[0] * S, Y = -q[1] * S; return [st.x + X * cs - Y * sn, st.y + X * sn + Y * cs, q[2]] }
    const spun = rollM(st.rot || 0)
    const dirv = p => app(spun, app(base, p)) // a direction as we see it
    const sw = kid ? 8.6 : woman ? 9.6 : 11.2, hipw = woman ? 5.6 : 5.1
    const T = TOPS[o.top] || TOPS.hoodie, loose = T.loose || 0

    // bones
    const tilt = (a, b) => { const m = mul(rollM(b), nodM(a)); return p => app(m, p) }
    const s1 = tilt(P.lean, P.side), s2 = tilt(P.lean + P.bend * 0.6, P.side * 1.6), s3 = tilt(P.lean + P.bend, P.side * 1.6)
    const breath = st.breath || 0
    const tw = yawM(P.twist)
    const pel = P.pel, waist = add(pel, s1([0, 9, 0])), chest = add(waist, s2([0, 12, 0])), neck = add(chest, s3([0, 10.4 + breath * 0.4, 0]))
    const shoulder = s => add(add(chest, s3([0, 5.9 + P.shrug + breath * 0.5, 0])), s3(app(tw, [s * sw, 0, 0])))
    const headC = add(neck, tilt(P.lean + P.bend + P.nod * 0.45, P.side * 1.6 + P.tilt * 0.7)([0, 8.8, 1.6]))
    const HU = (kid ? 8.8 : 7.5) * S
    const headR = mul(spun, mul(base, mul(yawM(P.twist * 0.6 + P.look), mul(nodM(P.nod + (P.lean + P.bend) * 0.55), rollM(P.tilt + P.side)))))
    const torsoFront = app(base, s2([0, 0, 1]))[2]

    const px = v => v * S
    const c2 = (a, b, ra, rb = ra, k = 0) => cap(put(a), put(b), px(ra), px(rb), k ? px(k) : 0)
    const step = max(3, S * 0.75)
    const cover = (caps, k, cut) => { const f = field(caps, px(k)); return trace(cut ? p => max(f(p), cut(p)) : f, roomOf(caps), step) }
    const near = (p, q, r) => hypot(p[0] - q[0], p[1] - q[1]) < px(r)
    const topLook = { tone: o.topTone ?? (o.topColour ? 0 : 0.12), colour: o.topColour, shade: 0.42 }
    const legLook = { tone: o.legTone ?? (o.legColour ? 0 : 0.5), colour: o.legColour, shade: 0.42 }
    const skin = { shade: 0.32, tone: o.skinTone || 0 }
    const groups = [] // { z, marks }

    const hipCaps = [c2(add(pel, [-hipw + 1, 0.5, 0]), add(pel, [hipw - 1, 0.5, 0]), 6.4), c2(pel, waist, 7.6, 7.2)]
    const hipField = field(hipCaps, px(2))
    // legs
    const legs = [1, -1].map(s => {
      const hip = add(pel, app(yawM(P.twist * 0.2), [s * hipw, -1, 0])), f = s > 0 ? P.fr : P.fl, heel = s > 0 ? P.hrl : P.hll
      const ankle = [f[0], f[1] + 4.4 + heel, f[2]]
      const k = reach(hip, ankle, 24.4, 23.4, s > 0 ? P.kr : P.kl)
      return { s, hip, knee: k.mid, ankle: k.end, heel }
    })
    const legMarks = L => {
      const out = [], short = o.legs === 'shorts', skirt = o.legs === 'skirt' || T.flare
      const fdir = app(yawM(L.s * P.toe), norm([0, -L.heel * 0.16, 1])), A = L.ankle
      // shoe
      const heel = add(add(A, fdir, -2.4), [0, -2.2, 0]), ball = add(add(A, fdir, 6.4), [0, -2.6, 0]), toe = add(add(A, fdir, 9), [0, -2.9, 0])
      const shoe = [c2(heel, ball, 2.5, 2.2), c2(ball, toe, 2.2, 1.7), c2(A, add(A, fdir, 2), 2.5, 2.4)]
      const ground = [heel, ball, toe].map(p => put(add(p, [0, -2.0, 0])))
      const sole = p => { const [a, , b] = ground, t = abs(b[0] - a[0]) > 4 ? clamp((p[0] - a[0]) / (b[0] - a[0]), -0.3, 1.3) : 0.5; return p[1] - lerp(a[1], b[1], t) }
      if (skirt || short) {
        const skinLeg = [c2(L.hip, L.knee, 4.6, 3.3), c2(L.knee, mix(L.knee, A, 0.4), 3.1, 3.5), c2(mix(L.knee, A, 0.4), A, 3.5, 1.9)]
        out.push(...partMarks(cover(skinLeg, 1), { ...skin, w, seed: seed + 3 }))
      }
      out.push(...partMarks(cover(shoe, 1.2, sole).slice(0, 1), { w, tone: o.shoeTone ?? 0.3, shade: 0.4, seed: seed + 4 }))
      if (S > 4) {
        const side = [heel, ball, toe].map(p => put(add(p, [0, -0.7, 0]))), rise = [put(add(add(A, fdir, 3.6), [0, 0.2, 0])), put(add(add(A, fdir, 5.4), [0, -0.9, 0])), put(add(add(A, fdir, 7), [0, -1.7, 0]))]
        out.push(stroke(curve([[side[0][0], side[0][1]], side[1], side[2]]), w * 0.55, { o: 0.8, seed: 2 }))
        for (const q of rise) out.push(stroke([[q[0] - px(0.9), q[1] - px(0.25)], [q[0] + px(0.8), q[1] + px(0.35)]], w * 0.5, { o: 0.85, seed: 5 }))
      }
      if (!skirt) {
        const end = short ? mix(L.hip, L.knee, 0.86) : add(mix(L.knee, A, 0.97), [0, 0.4, 0])
        const caps = short ? [c2(L.hip, end, 5.9, 5.2)] : [c2(L.hip, L.knee, 5.8, 4.3), c2(L.knee, end, 4.2, 3.5)]
        const from = short ? L.hip : L.knee, d = norm(sub(end, from)), e2 = put(end), d2 = sub(put(add(end, d)), put(end)), dl = hypot(d2[0], d2[1])
        const hem = dl > S * 0.25 ? p => ((p[0] - e2[0]) * d2[0] + (p[1] - e2[1]) * d2[1]) / dl - px(1) : null
        const H = put(L.hip)
        out.push(...partMarks(cover(caps, 1.4, hem).slice(0, 1), { ...legLook, w, seed: seed + 5, skip: p => near(p, H, 9) && hipField(p) < -px(0.5) }))
        // folds behind the knee
        if (!short && S > 5) {
          const K = put(L.knee), a = put(L.hip), b = put(A), bendK = hypot((a[0] + b[0]) / 2 - K[0], (a[1] + b[1]) / 2 - K[1])
          if (bendK > px(2.5)) { const u = [((a[0] + b[0]) / 2 - K[0]) / bendK, ((a[1] + b[1]) / 2 - K[1]) / bendK]; for (const j of [-1, 0, 1]) { const q = [K[0] + u[0] * px(3.4) - u[1] * j * px(1.7), K[1] + u[1] * px(3.4) + u[0] * j * px(1.7)]; out.push(stroke([q, [q[0] - u[0] * px(2.8) - u[1] * j * px(1.2), q[1] - u[1] * px(2.8) + u[0] * j * px(1.2)]], w * 0.55, { o: 0.8, seed: j + 4 })) } }
        }
      }
      return out
    }
    const view = p => app(base, p)[2]
    const legZ = legs.map(L => view(mix(L.hip, L.knee, 0.8)))
    const order = legZ[0] < legZ[1] ? [0, 1] : [1, 0]
    const torsoZ = view(mix(pel, chest, 0.4))

    // hips: joins the two legs
    const hips = () => {
      if (o.legs === 'skirt' || T.flare) {
        const lap = mix(legs[0].knee, legs[1].knee, 0.5)
        const caps = legs.flatMap(L => [c2(add(L.hip, [0, 3, 0]), mix(L.hip, L.knee, 0.98), 5.4, 6.6)]).concat(c2(pel, mix(pel, lap, 0.95), 7, 8))
        const look = T.flare ? topLook : legLook
        return partMarks(cover(caps, 3).slice(0, 1), { ...look, w, seed: seed + 6 })
      }
      const caps = hipCaps
      const J = legs.map(L => put(L.hip))
      return partMarks(cover(caps, 2).slice(0, 1), { ...legLook, w, seed: seed + 6, skip: p => J.some(q => near(p, q, 6.3)) || p[1] > put(pel)[1] + px(4) })
    }

    // body
    const sh = [shoulder(-1), shoulder(1)]
      const wide = (c, half, r) => c2(add(c, app(tw, [-half, 0, 0])), add(c, app(tw, [half, 0, 0])), r)
      const hem = add(pel, s1([0, T.flare ? -1 : max(T.hem, -5), 0]))
      const caps = [
        c2(mix(sh[0], chest, 0.03), mix(sh[1], chest, 0.03), 4.0 + loose * 0.5),
        c2(add(neck, s3([0, -1, -0.4])), mix(neck, sh[0], 0.62), 3.2, 3.0, 2), c2(add(neck, s3([0, -1, -0.4])), mix(neck, sh[1], 0.62), 3.2, 3.0, 2),
        wide(add(chest, s2([0, 1, 0.8])), woman ? 2.6 : 3.8, 6.7 + loose * 0.6),
        ...(woman ? [wide(add(chest, s2([0, -0.5, 3.4])), 3, 4.6)] : []),
        wide(waist, woman ? 1.4 : 2.9, 6.1 + loose),
        wide(mix(hem, waist, 0.25), woman ? 3.4 : 2.9, 6.4 + loose),
        wide(hem, woman ? 3.6 : 3, 6.6 + loose),
      ]
    const torsoField = field(caps, px(3.4))
    const torso = () => {
      const h2 = put(hem), up = [put(waist)[0] - h2[0], put(waist)[1] - h2[1]], ul = hypot(...up) || 1
      const cut = p => -(((p[0] - h2[0]) * up[0] + (p[1] - h2[1]) * up[1]) / ul) - px(1.5) + (((p[0] - h2[0]) * up[1] - (p[1] - h2[1]) * up[0]) / ul) ** 2 / px(60)
      const loops = cover(caps, 3.4, cut).slice(0, 1)
      const out = partMarks(loops, { ...topLook, w, seed: seed + 7 })
      if (T.hem < -10 && !T.flare) { // a long coat goes on over the legs
        const low = legs.map(L => mix(L.hip, L.knee, 0.86)), skirt = [wide(add(pel, s1([0, 2, 0])), 3.4, 7.4), ...low.map((p, k) => c2(add(legs[k].hip, [0, 1, 0]), p, 7.2, 7.6))]
        out.unshift(...partMarks(cover(skirt, 4).slice(0, 1), { ...topLook, w, seed: seed + 8 }))
      }
      // collar, buttons, pocket: drawn on the front of the chest
      const on = (x, y, z = 6.6) => put(add(y > 0 ? lerpP(chest, neck, y) : lerpP(chest, hem, -y), s3(app(tw, [x, 0, z + loose * 0.5]))))
      if (torsoFront > 0.2) {
        const open = T.open, fine = w * 0.62
        if (T.buttons || open) {
          out.push(stroke(curve([on(0, 0.75, 4.6), on(0.2, 0.2), on(0, -0.4), on(0, -1, 7.4)]), w * 0.75, { seed: 3 }))
          if (T.buttons) for (const y of [0.35, -0.05, -0.42, -0.78]) out.push({ k: 'fill', d: dot2(on(0.1, y), px(0.42)), c: INK, o: 0.8 })
          if (open) for (const s of [-1, 1]) out.push(stroke(curve([on(s * 3.4, 0.9, 3), on(s * 3.8, 0.35, 5.6), on(0.3 * s, -0.15, 6.8)]), fine * 1.2, { seed: 4 }))
        }
        if (T.hood) {
          out.push(stroke(curve([on(-6, -0.98, 5.6), on(-4.6, -0.5, 6.4), on(4.6, -0.5, 6.4), on(6, -0.98, 5.6)]), fine, { o: 0.85 }))
          for (const s of [-1, 1]) out.push(stroke(curve([on(s * 1.3, 0.34, 6.2), on(s * 1.8, 0.1, 6.8), on(s * 1.5, -0.2, 7)]), fine, { seed: 6 + s }))
        }
      }
      // folds at the waist, on the inside of the bend
      const W1 = put(waist)
      for (const j of [0, 1, 2]) out.push(stroke(curve([[W1[0] + px(3.2 + j * 0.8), W1[1] + px(-2.4 + j * 2.4)], [W1[0] + px(1), W1[1] + px(-1 + j * 2.4)], [W1[0] - px(1.4 - j), W1[1] + px(-1.4 + j * 2.5)]]), w * 0.5, { o: 0.6, seed: j }))
      return out
    }
    const lerpP = (a, b, t) => mix(a, b, t)
    const dot2 = (p, r) => `M${p[0] - r} ${p[1]}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`

    const neckMarks = () => {
      const a = add(neck, s3([0, 0.9, -0.4])), b = add(headC, app(yawM(0), [0, -3.4, -1.6]))
      const N = put(neck), r = woman || kid ? 2.7 : 3.4
      const out = partMarks(cover([c2(a, b, r * 1.05, r)], 1).slice(0, 1), { ...skin, w: w * 0.9, shade: 0.4, seed: seed + 9, skip: p => near(p, put(a), r * 1.02) })
      // the shirt closes round the neck
      const ring = (rr, y, z, from, to) => { const pts = []; for (let k = from; k <= to; k += 15) { const a1 = rad(k), p = add(neck, s3(app(tw, [sin(a1) * rr, y - cos(a1) * 1.5, cos(a1) * rr * 0.9 + z]))); pts.push({ p: put(p), z: app(base, s3(app(tw, [sin(a1), 0, cos(a1)])))[2] }) } return pts }
      if (T.hood && torsoFront > 0.1) { // the hood closes in front in two flaps
        const flap = s => { const c = [c2(add(neck, s3(app(tw, [s * 4.6, 1.6, -0.6]))), add(neck, s3(app(tw, [s * 3.3, -1.6, 3.2]))), 1.9, 1.8), c2(add(neck, s3(app(tw, [s * 3.3, -1.6, 3.2]))), add(neck, s3(app(tw, [s * 0.5, -5.2, 5.4]))), 1.8, 1.2)]; return { z: app(base, s3(app(tw, [s, 0, 0])))[2], m: partMarks(cover(c, 1.5).slice(0, 1), { ...topLook, w: w * 0.85, seed: seed + 10 + s }) } }
        out.push(...[flap(1), flap(-1)].sort((p, q) => p.z - q.z).flatMap(f => f.m))
        return out
      }
      const rr = r * 1.32 + (T.hood ? 1.1 : 0), yy = T.hood ? 0.4 : -0.4
      const front = ring(rr, yy, 0, -180, 180).filter(q => q.z > -0.12).map(q => q.p)
      if (front.length > 3) {
        front.sort((a, b) => a[0] - b[0])
        const low = front.map(p => [p[0], p[1] + px(T.hood ? 2.1 : 1.1)])
        out.push(...partMarks([[...front, ...low.reverse()]], { ...topLook, w: w * 0.75, seed: seed + 10 }))
      }
      return out
    }
    const hoodMarks = () => {
      if (torsoFront < 0) { // hanging down the back
        const b = add(chest, s2([0, 4.5, -6])), sides = [-1, 1].map(s => add(neck, s3(app(tw, [s * 4.4, 0.2, -1.5]))))
        const m = partMarks(cover([c2(sides[0], sides[1], 2.6), c2(sides[0], b, 2.6, 2.2), c2(sides[1], b, 2.6, 2.2)], 3).slice(0, 1), { ...topLook, w, seed: seed + 11 })
        m.push(stroke(curve([put(add(sides[0], s3([0, -1, -2]))), put(add(b, s2([0, 2.4, -1.5]))), put(add(sides[1], s3([0, -1, -2])))]), w * 0.6, { o: 0.8 }))
        return m
      }
      const c = add(neck, s3([0, 0.6, -3.4])); return partMarks(cover([c2(add(c, app(tw, [-3.6, 0, 0])), add(c, app(tw, [3.6, 0, 0])), 3.9)], 1).slice(0, 1), { ...topLook, w, seed: seed + 11 })
    }

    // arms
    const arms = [1, -1].map(s => {
      const sh = shoulder(s), target = s > 0 ? P.hr : P.hl
      const k = reach(sh, target, 15.6, 13.6, s > 0 ? P.er : P.el)
      const g = s > 0 ? P.gr : P.gl
      let Y = (s > 0 ? P.yr : P.yl) || sub(k.end, k.mid)
      Y = norm(Y)
      let Z = (s > 0 ? P.pr : P.pl) || (k.end[1] < sh[1] - 8 ? [-s, 0, 0.15] : [0, 0, 1])
      Z = sub(Z, [Y[0] * dot(Z, Y), Y[1] * dot(Z, Y), Y[2] * dot(Z, Y)]); Z = hypot(...Z) < 0.05 ? norm(crossv(Y, [s, 0, 0.01])) : norm(Z)
      const X = crossv(Z, Y).map(v => v * s)
      return { s, sh, elbow: k.mid, wrist: k.end, g, X, Y, Z }
    })
    st.spots = { head: put(headC), handR: put(add(arms[0].wrist, arms[0].Y, 6)), handL: put(add(arms[1].wrist, arms[1].Y, 6)), chest: put(chest), hips: put(pel) }
    if (st.only) return []
    const handSize = px(kid ? 9.5 : woman ? 10 : 11.2)
    const armMarks = A => {
      const out = [], sl = T.sleeve
      const J = put(A.sh)
      const skinArm = [c2(A.sh, A.elbow, 3.1, 2.5), c2(A.elbow, mix(A.elbow, A.wrist, 0.35), 2.5, 2.6), c2(mix(A.elbow, A.wrist, 0.35), A.wrist, 2.6, 1.6)]
      const F = flip([A.X, A.Y, A.Z].map(dirv))
      const W2 = add(A.wrist, A.Y, 0.6)
      const item = A.s > 0 ? o.holds : o.holdsLeft
      const things = item ? thing(item, A, F) : null
      if (things?.behind) out.push(...things.behind)
      if (sl < 1) out.push(...partMarks(cover(skinArm, 1).slice(0, 1), { ...skin, w, seed: seed + 12, skip: p => near(p, put(A.wrist), 1.9) || (sl === 0 && near(p, J, 9) && torsoField(p) < -px(0.7)) }))
      // a hand that comes towards us lies on top of its sleeve
      const drawHand = () => out.push(...hand(put(W2), handSize, F, A.g, { w: w * 0.82, tone: o.skinTone, between: things?.between }))
      const nearer = app(base, sub(A.wrist, A.elbow))[2] > 3
      if (!nearer) drawHand()
      if (sl > 0) {
        const end = sl >= 1 ? mix(A.elbow, A.wrist, 0.97) : mix(A.sh, A.elbow, sl)
        const caps = sl >= 1 ? [c2(A.sh, A.elbow, 3.55 + loose * 0.45, 3.3 + loose * 0.4), c2(A.elbow, end, 3.4 + loose * 0.4, 2.5 + loose * 0.3)] : [c2(A.sh, end, 3.55, 3.9)]
        const from = sl >= 1 ? A.elbow : A.sh, d2 = sub(put(end), put(from)), dl = hypot(d2[0], d2[1]), e2 = put(end)
        const cut = dl > S * 1.5 ? p => ((p[0] - e2[0]) * d2[0] + (p[1] - e2[1]) * d2[1]) / dl : null
        out.push(...partMarks(cover(caps, 1.2, cut).slice(0, 1), { ...topLook, w, seed: seed + 13, skip: p => near(p, J, 9.5) && torsoField(p) < px(0.12) }))
        if (sl >= 1 && S > 4) {
          const E = put(A.elbow), a = put(A.sh), b = put(A.wrist), mx = [(a[0] + b[0]) / 2 - E[0], (a[1] + b[1]) / 2 - E[1]], l = hypot(...mx)
          if (l > px(1.6)) { const u = [mx[0] / l, mx[1] / l]; for (const j of [-1, 0, 1]) { const q = [E[0] + u[0] * px(2.6) - u[1] * j * px(1.4), E[1] + u[1] * px(2.6) + u[0] * j * px(1.4)]; out.push(stroke([q, [q[0] - u[0] * px(2.6) - u[1] * j * px(1.1), q[1] - u[1] * px(2.6) + u[0] * j * px(1.1)]], w * 0.55, { o: 0.75, seed: j + 9 })) } }
        }
      }
      if (nearer) drawHand()
      return out
    }
    /** What a hand holds. */
    const thing = (name, A, F) => {
      const at = (x, y, z) => { const q = [0, 1, 2].map(i => A.wrist[i] + (A.X[i] * x + A.Y[i] * y + A.Z[i] * z) * (kid ? 9.5 : 11.2)); return put(q) }
      const flat = (pts, m) => shapeMarks({ subs: [{ pts: [...pts, pts[0]], closed: true }], seed: 8, over: 0.3, w: w * 0.9, ...m })
      if (name === 'phone') {
        const quad = z => [at(-0.25, 0.1, z), at(0.25, 0.1, z), at(0.25, 1.06, z), at(-0.25, 1.06, z)], back = quad(0.1), front = quad(0.22), facing = F[2][2] > 0
        const m = flat(facing ? back : front, { tone: 0.8, shade: 0 })
        for (let k = 0; k < 4; k++) m.push(...flat([back[k], back[(k + 1) % 4], front[(k + 1) % 4], front[k]], { tone: 0.8, shade: 0, w: 0 }))
        m.push(...flat(facing ? front : back, facing ? { colour: o.screen || 'accent', colourAmount: 0.7, shade: 0 } : { tone: 0.8, shade: 0.2 }))
        return facing ? { between: m } : { behind: m }
      }
      if (name === 'dumbbell') {
        const c = at(0, 0.42, 0.14), ax = dirv(A.X), l = px(8), e = s => [c[0] + ax[0] * s * l, c[1] - ax[1] * s * l], out = [stroke([e(-1), e(1)], px(1.5), { flat: 1 })]
        for (const s of [-1, 1]) { const m = e(s), r = px(4.2), n = max(0.35, hypot(ax[2], 0.25)); out.push(...shapeMarks({ d: `M${m[0] - r * n} ${m[1]}a${r * n} ${r} 0 1 0 ${2 * r * n} 0a${r * n} ${r} 0 1 0 ${-2 * r * n} 0Z`, tone: 0.7, w })) }
        return { between: out }
      }
      if (name === 'book') { const q = [at(-0.5, 0.0, 0.3), at(0.5, 0.0, 0.3), at(0.5, 1.2, 0.35), at(-0.5, 1.2, 0.35)]; return F[2][2] > 0 ? { between: flat(q, { shade: 0.2 }) } : { behind: flat(q, { colour: 'accent' }) } }
      // anything else from the list of things, in a sensible size for a hand
      const size = o.holdSize ?? { cup: 13, mug: 9.5, heart: 13, letter: 12, umbrella: 62, bag: 27, plant: 20, seedling: 16, bulb: 12, laptop: 17, mic: 15, clock: 13, box: 20, coins: 8, key: 9 }[name]
      if (!size || !Kit._place) return null
      const c = at(0, 0.42, 0.16), hangs = name === 'bag', grip = { umbrella: 0.12, heart: 0.3, letter: 0.35, mic: 0.45, cup: 0.42, mug: 0.45 }[name] ?? 0.12
      return { between: Kit._place(name, { colour: o.holdColour, on: o.on }, c[0], c[1] + px(hangs ? size * 0.92 : size * grip), px(size) / 100) }
    }
    const barbell = () => {
      const a = add(arms[1].wrist, arms[1].Y, 4.4), b = add(arms[0].wrist, arms[0].Y, 4.4)
      const mid = mix(a, b, 0.5), d = norm(sub(b, a)), L = 44, e = k => add(mid, d, k)
      const v = dirv(d), out = { back: [], bar: [], front: [] }
      out.bar.push(stroke([put(e(-L)), put(e(L))], px(1.35), { flat: 1, seed: 2 }))
      const plates = (o.plates ?? 2)
      for (const s of [-1, 1]) {
        for (let k = 0; k < plates; k++) {
          const m = put(e(s * (L - 7 + (s * v[2] < 0 ? -k : k - plates + 1) * 2.6))), r = px(k === (s * v[2] < 0 ? plates - 1 : plates - 1) ? 11 : 9), n = max(0.16, abs(v[2]))
          const pts = Array.from({ length: 41 }, (_, i) => { const t = (i / 40) * 2 * PI; return [m[0] + cos(t) * r * n, m[1] + sin(t) * r] })
          const list = s * v[2] < -0.05 ? out.back : out.front
          list.push(...shapeMarks({ subs: [{ pts, closed: true }], tone: 0.72, colour: k ? undefined : o.plateColour, w, over: 0, seed: 3 + k }))
          if (n > 0.4) list.push(...outline([{ pts: pts.map(p => [m[0] + (p[0] - m[0]) * 0.3, m[1] + (p[1] - m[1]) * 0.3]), closed: true }], { w: w * 0.7, c: INK, over: 0 }))
        }
      }
      return out
    }

    // put it together, far things first
    const faceAway = headR[2][2] < -0.2
    const hd = head(put(headC), HU, headR, st.face, faceAway ? { ...o, mid: tag(neckMarks(), 1) } : o)
    const armZ = arms.map(A => view(mix(A.elbow, A.wrist, 0.45)) - view(chest))
    const inFront = arms.map((A, k) => armZ[k] > (abs(torsoFront) > 0.8 ? -1.5 * sign(torsoFront) : 0) )
    const bar = o.holds === 'barbell' ? barbell() : null
    const out = []
    if (o.shadow !== false && !st.rot && o.crop !== 'bust') {
      const f = legs.map(L => put([L.ankle[0], 0, L.ankle[2]])), c = [(f[0][0] + f[1][0]) / 2, st.y + px(1)], rx = max(px(15), abs(f[0][0] - f[1][0]) / 2 + px(10))
      const pts = Array.from({ length: 25 }, (_, k) => { const t = (k / 24) * 2 * PI; return [c[0] + px(4) + cos(t) * rx, c[1] + sin(t) * rx * 0.17] })
      // and the long shadow over the floor, away from the light and towards us
      const far = Array.from({ length: 13 }, (_, k) => { const t = (k / 12) * PI - 0.5; return [c[0] + px(30) + cos(t) * rx * 0.95, c[1] + px(17) + sin(t) * rx * 0.3] }), cast = [[c[0] - rx * 0.6, c[1]], [c[0] + rx, c[1] - px(0.5)], ...far]
      out.push({ k: 'fill', d: poly(cast) + 'Z', c: INK, o: 0.1 }, hatch([cast], { angle: -8, gap: px(1.3), w: 4.6, o: 0.34, seed: seed + 41, rough: 2 }))
      out.push({ k: 'fill', d: poly(pts) + 'Z', c: INK, o: 0.16 }, hatch([pts], { angle: -8, gap: px(1.1), w: 3.4, o: 0.5, seed: seed + 40 }))
    }
    if (bar) out.push(...bar.back)
    if (torsoFront > 0) out.push(...tag(hd.behind, 1))
    if (T.hood && torsoFront > 0) out.push(...tag(hoodMarks(), 2))
    order.forEach(k => { if (!inFrontLeg(k)) out.push(...tag(legMarks(legs[k]), 4)) })
    // seen from the front the knees cover the shirt; from the side the shirt lies over the hip
    function inFrontLeg(k) { return legZ[k] > torsoZ + 4 && abs(torsoFront) > 0.55 }
    arms.forEach((A, k) => { if (!inFront[k]) out.push(...tag(armMarks(A), 3)) })
    out.push(...tag(hips(), 4), ...tag(torso(), 2))
    order.forEach(k => { if (inFrontLeg(k)) out.push(...tag(legMarks(legs[k]), 4)) })
    if (!faceAway) out.push(...tag(neckMarks(), 1))
    if (!faceAway && T.hood && torsoFront <= 0) out.push(...tag(hoodMarks(), 2))
    out.push(...tag(hd.out, 0))
    if (faceAway && T.hood && torsoFront <= 0) out.push(...tag(hoodMarks(), 2))
    if (torsoFront <= 0) out.push(...tag(hd.behind, 1))
    if (bar) out.push(...bar.bar)
    arms.forEach((A, k) => { if (inFront[k]) out.push(...tag(armMarks(A), 3)) })
    if (bar) out.push(...bar.front)
    return out
  }

  // ---------------------------------------------------------------- acting

  const people = new Map()
  const NUM = ['x', 'y', 'height', 'turn', 'rot']
  const PARTS = ['nod', 'look', 'tilt', 'lean', 'bend', 'twist', 'side', 'shrug', 'hr', 'hl', 'gr', 'gl', 'fr', 'fl', 'er', 'el', 'pr', 'pl', 'yr', 'yl', 'pel', 'toe']
  const faceOf = f => ({ ...FACE0, ...(typeof f === 'string' ? FACES[f] || {} : f || {}) })
  const EASES = { soft: smooth, none: t => t, out: t => 1 - (1 - t) ** 3, in: t => t * t, snap: t => 1 - (1 - t) ** 5 }

  function stateAt(o, keys, t) {
    let st = null
    let from = null
    for (const k of keys) {
      if (st && t < k.at) break
      const prev = st
      const full = { ...(prev ? prev.set : {}), ...k }
      const e = prev ? EASES[k.ease || 'soft'](clamp((t - k.at) / max(0.01, k.dur ?? 0.6))) : 1
      const now = {}
      for (const n of NUM) now[n] = prev ? lerp(prev[n], full[n] ?? prev[n], e) : full[n]
      const moving = full.pose === 'walk' || full.pose === 'run'
      if (moving) {
        // The stride follows the ground that is covered, so feet don't slide.
        const len = (full.pose === 'run' ? 1.05 : 0.66) * now.height * max(0.25, abs(sin(rad(now.turn))))
        const dist = prev ? abs(now.x - prev.x) : 0
        now.phase = (prev?.phase ?? 0.12) + (dist > 1 ? dist / len : (t - k.at) * (full.pose === 'run' ? 1.5 : 0.9))
      } else now.phase = prev?.phase
      let pose = poseOf(full.pose, now.phase)
      const own = {}
      for (const p of PARTS) if (k[p] !== undefined) own[p] = k[p]; else if (prev?.own[p] !== undefined && k.pose === undefined) own[p] = prev.own[p]
      pose = { ...pose, ...own }
      now.pose = prev ? between(prev.pose, pose, moving ? smooth(clamp((t - k.at) / 0.25)) : e) : pose
      if (moving && prev && abs((full.x ?? prev.x) - prev.x) > 1) now.pose = between(now.pose, { ...poseOf('stand'), ...own }, smooth(clamp((t - k.at - (k.dur ?? 0.6)) / 0.3)))
      const face = { ...faceOf(full.face), ...(full.blush === undefined ? {} : { blush: full.blush }), ...(full.tear === undefined ? {} : { tear: full.tear }) }
      now.face = prev ? Object.fromEntries(Object.keys(FACE0).map(n => [n, lerp(prev.face[n], face[n], prev.face[n] === face[n] ? 1 : clamp((t - k.at) / min(0.35, k.dur ?? 0.35)))])) : face
      now.set = full
      now.own = own
      st = now
    }
    return st
  }

  /** Lying poses lie down by themselves, and getting up stands the person up again. */
  const settle = k => {
    if (k.pose === undefined) return k
    const flat = k.pose === 'lie' || k.pose === 'sleep'
    return { ...k, rot: k.rot ?? (flat ? -90 : 0), ...(flat && k.turn === undefined ? { turn: 90 } : {}) }
  }
  /** A person. Position is where the feet are; or give head (its height in pixels) and x, y is the middle of the face. */
  Kit.person = function (o) {
    const height = o.head ? (o.head / 15) * 100 : o.height ?? 1200 // the size of the face counts, also when the set gives a height
    const lying = settle({ pose: o.pose || 'stand', rot: o.rot, turn: o.turn })
    const first = { at: 0, face: 'neutral', turn: 0, ...o, ...lying, height }
    first.turn ??= 0
    if (o.head) { // hang the body from the face
      first.y = 0; first.x = 0
      const probe = { ...stateAt(o, [first], 0), only: 1 }
      person(o, probe)
      first.x = (o.x ?? 540) - probe.spots.head[0]; first.y = (o.y ?? 620) - probe.spots.head[1]
    } else { first.x = o.x ?? 540; first.y = o.y ?? 1700 }
    const me = { o: { ...o, shadow: o.shadow ?? !o.head, seed: o.seed ?? 7 }, keys: [first] }
    if (o.id) people.set(o.id, me)
    const phase = hash(seedOf(o.id || 'p'), 3)
    const live = t => {
      const st = stateAt(me.o, me.keys, t)
      if (o.still !== true) {
        st.breath = sin(t * 1.9 + phase * 6)
        // a blink every three seconds or so
        const b = (t + phase * 3) % 3.3
        if (b < 0.17 && t > 0.3) st.face = { ...st.face, open: min(st.face.open, 0.05) }
      }
      if (me.talk) {
        const word = me.talk.find(w => t >= w.t && t < w.e)
        if (word) { const k = abs(sin((t - word.t) * 15)); st.face = { ...st.face, mouth: max(st.face.mouth, 0.12 + 0.4 * k), wide: st.face.wide * (1 - 0.15 * k) } }
      }
      return person(me.o, st)
    }
    live.step = o.step ?? 12
    return node(o.id, null, live, o.at ? ` transform="${o.at}"` : '')
  }

  /** What the person does: a list of { at, dur, pose, face, x, turn, … }; only what changes. */
  Kit.act = function (tl, id, keys, o = {}) {
    const me = people.get(String(id).replace(/^#/, ''))
    if (!me) return
    me.keys = [me.keys[0], ...keys.map(k => settle({ ...k, at: k.at ?? 0 }))].sort((a, b) => a.at - b.at)
    if (o.talk) me.talk = o.talk.words || o.talk
  }
  /** Where a part of a person is on the page at a moment: head, handR, handL, chest, hips. */
  Kit.where = function (id, part = 'head', t = 0) {
    const me = people.get(String(id).replace(/^#/, ''))
    if (!me) return null
    const st = { ...stateAt(me.o, me.keys, t), only: 1 }
    person(me.o, st)
    const p = st.spots[part] || st.spots.head
    return { x: round(p[0]), y: round(p[1]) }
  }

  /** One big hand. turn: around its own length, 0 shows the back, 180 the palm. rot: on the page. */
  Kit.hand = function (o) {
    const size = o.size ?? 520, side = o.left ? -1 : 1
    const F0 = mul(rollM(o.rot || 0), mul(nodM(-(o.pitch || 0)), yawM(o.turn || 0)))
    // back of the hand to us: fingers up, palm away
    const axes = [[side, 0, 0], [0, 1, 0], [0, 0, -1]].map(v => app(F0, v))
    const F = flip(axes), at = [o.x ?? 540, o.y ?? 900], w = o.w ?? 7.5
    const down = app(F, [0, -1, 0])
    // the arm goes on until it has left the page, so no arm ever ends in the picture
    const away = (p, d, a, b) => (d > 0.05 ? (b - p) / d : d < -0.05 ? (a - p) / d : 1e9)
    const long = clamp(min(away(at[0], down[0], -90, 1170), away(at[1], -down[1], -90, 2010)) / size, 1.7, 5), arm = [at[0] + down[0] * size * (long - 0.2), at[1] - down[1] * size * (long - 0.2)]
    const marks = []
    const wrist = [cap(at, [at[0] + down[0] * size * 0.9, at[1] - down[1] * size * 0.9], size * 0.105, size * 0.15), cap([at[0] + down[0] * size * 0.9, at[1] - down[1] * size * 0.9], arm, size * 0.15, size * 0.18)]
    const step = max(3, size / 60)
    marks.push(...partMarks(trace(field(wrist, size * 0.05), roomOf(wrist), step).slice(0, 1), { w, shade: 0.35, seed: 4, skip: p => hypot(p[0] - at[0], p[1] - at[1]) < size * 0.12 }))
    marks.push(...hand(at, size, F, o.do || 'rest', { w, tone: o.skinTone }))
    if (o.sleeve !== false) {
      const c = [at[0] + down[0] * size * 0.42, at[1] - down[1] * size * 0.42], end = [at[0] + down[0] * size * long, at[1] - down[1] * size * long], wide = size * (0.2 + 0.07 * min(2, (long - 0.42) / 1.28))
      const f = field([cap(c, end, size * 0.2, wide)], 0), l = hypot(down[0], down[1]) || 1
      const cut = p => -(((p[0] - c[0]) * down[0] - (p[1] - c[1]) * down[1]) / l)
      marks.push(...partMarks(trace(p => max(f(p), cut(p)), roomOf([cap(c, end, size * 0.2, wide)]), step).slice(0, 1), { w, tone: o.sleeveTone ?? (o.sleeveColour ? 0 : 0.45), colour: o.sleeveColour, shade: 0.4, seed: 6 }))
    }
    return node(o.id, marks, null, o.at ? ` transform="${o.at}"` : '')
  }
  Kit._people.POSES = POSES
  Kit._people.person = person
})()

// ---------------------------------------------------------------- things, places, light and weather
;(function () {
  const Kit = window.Kit
  const { flatten, bounds, outline, hatch, shapeMarks, hash, wave, poly, colour, node, wrap, seedOf, lerp, clamp, smooth, rad, INK } = Kit._
  const { sin, cos, abs, min, max, hypot, atan2, sqrt, PI, floor, ceil, round, sign } = Math

  /** Several shapes in small units, placed on the page: x, y is the middle of the bottom, k pixels for one unit. */
  const place = (list, x, y, k, o = {}) => {
    const f = o.flip ? -1 : 1, w0 = o.w ?? clamp(k * 1.1 + 3.4, 4.5, 7.5)
    return list.filter(Boolean).flatMap(([d, m = {}], i) => {
      const subs = flatten(d, k).map(s => ({ closed: s.closed, pts: s.pts.map(p => [x + p[0] * k * f, y + p[1] * k]) }))
      const q = { seed: 11 + i * 17, ...m, w: m.w === 0 ? 0 : w0 * (m.w ?? 1) }
      if (m.line) return outline(subs, { w: q.w, c: colour(m.colour), o: m.o, seed: q.seed, over: 0 })
      return shapeMarks({ ...q, subs })
    })
  }
  const LINE = (w = 0.7, o) => ({ line: 1, w, o })
  const ring = (x, y, r, ry = r) => `M${x - r} ${y}a${r} ${ry} 0 1 1 ${2 * r} 0a${r} ${ry} 0 1 1 ${-2 * r} 0Z`
  const many = (n, f) => Array.from({ length: n }, (_, k) => f(k))
  const near = (p, q) => abs(p - q) < 1e-6

  // Each thing is 100 units tall unless noted, stands on y = 0 and is centred on x = 0.
  const THINGS = {
    phone: o => [['M-20 0 Q-25 0 -25 -5 V-95 Q-25 -100 -20 -100 H20 Q25 -100 25 -95 V-5 Q25 0 20 0Z', { tone: 0.75, shade: 0.2 }], ['M-21 -9 V-91 H21 V-9Z', o.colour ? { colour: o.colour, colourAmount: 0.6, shade: 0, w: 0.5 } : { shade: 0, w: 0.5 }], ['M-5 -95.5 H5', LINE(0.6)]],
    laptop: o => [['M-62 -8 L-54 -92 Q-53 -96 -49 -96 H49 Q53 -96 54 -92 L62 -8Z', { tone: 0.55, shade: 0.2 }], ['M-55 -14 L-48 -89 H48 L55 -14Z', o.colour ? { colour: o.colour, colourAmount: 0.5, shade: 0, w: 0.5 } : { shade: 0.12, w: 0.5 }], ['M-62 -8 H62 L78 0 Q78 3 74 3 H-74 Q-78 3 -78 0Z', { tone: 0.15, shade: 0.4 }], ['M-50 -5 H50 M-56 -2.4 H56', LINE(0.5, 0.7)]],
    book: () => [['M0 -4 C-20 -16 -52 -16 -70 -8 V-88 C-52 -98 -20 -96 0 -84Z', { shade: 0.25 }], ['M0 -4 C20 -16 52 -16 70 -8 V-88 C52 -98 20 -96 0 -84Z', { shade: 0.4 }], [many(6, k => `M-60 ${-76 + k * 10} C-40 ${-83 + k * 10} -20 ${-81 + k * 10} -9 ${-74 + k * 10} M9 ${-74 + k * 10} C20 ${-81 + k * 10} 40 ${-83 + k * 10} 60 ${-76 + k * 10}`).join(''), LINE(0.4, 0.6)], ['M-73 -6 C-50 -12 -20 -12 0 0 C20 -12 50 -12 73 -6', LINE(0.9)]],
    letter: o => [['M-70 0 V-92 H70 V0Z', { shade: 0.3, colour: o.colour }], ['M-70 -92 L0 -38 L70 -92', LINE(0.9)], ['M-70 0 L-18 -52 M70 0 L18 -52', LINE(0.6, 0.7)]],
    mug: o => [['M46 -72 C82 -76 84 -22 40 -22 L41 -34 C64 -36 62 -60 45 -58Z', { shade: 0.3 }], ['M-48 -88 L-40 -4 Q0 6 40 -4 L48 -88Z', { shade: 0.42, colour: o.colour }], [ring(0, -88, 48, 11), { tone: 0.6 }]],
    cup: o => [['M-31 -84 L-24 -3 Q0 3 24 -3 L31 -84Z', { shade: 0.35 }], ['M-29 -62 L-26 -26 Q0 -20 26 -26 L29 -62 Q0 -56 -29 -62Z', { colour: o.colour, tone: o.colour ? 0 : 0.5, w: 0.8 }], ['M-35 -84 H35 L33 -93 H-33Z M-28 -93 L-25 -100 H25 L28 -93Z', { tone: 0.75, w: 0.8 }]],
    clock: o => {
      const t = o.time ?? 9.2, a = (t / 12) * 2 * PI, b = (t % 1) * 2 * PI
      return [[ring(0, -50, 50), { tone: 0.35, shade: 0.3 }], [ring(0, -50, 43), { shade: 0.14, w: 0.7 }], [many(12, k => { const q = (k / 12) * 2 * PI, r = k % 3 ? 37 : 33; return `M${sin(q) * r} ${-50 - cos(q) * r}L${sin(q) * 40} ${-50 - cos(q) * 40}` }).join(''), LINE(0.8)], [`M${-sin(a) * 5} ${-50 + cos(a) * 5}L${sin(a) * 21} ${-50 - cos(a) * 21}`, LINE(1.7)], [`M${-sin(b) * 6} ${-50 + cos(b) * 6}L${sin(b) * 33} ${-50 - cos(b) * 33}`, { ...LINE(1.15), colour: o.colour }], [ring(0, -50, 2.2), { tone: 1 }]]
    },
    alarm: o => [['M-24 -14 L-34 0 M24 -14 L34 0', LINE(1.8)], ['M-40 -76 C-46 -92 -22 -104 -12 -92Z M40 -76 C46 -92 22 -104 12 -92Z', { tone: 0.6 }], ['M-4 -92 V-100 H4 V-92Z', { tone: 0.7, w: 0.7 }], ...THINGS.clock(o).map(([d, m]) => [flatten(d, 4).map(s => 'M' + s.pts.map(q => `${q[0] * 0.84} ${q[1] * 0.84 - 4}`).join('L') + (s.closed ? 'Z' : '')).join(''), m])],
    bulb: o => [['M-14 -26 C-16 -42 -34 -48 -34 -68 A34 34 0 0 1 34 -68 C34 -48 16 -42 14 -26Z', { shade: 0.25, colour: o.on === 0 ? undefined : o.colour || 'accent', colourAmount: 0.7 * (o.on ?? 1) }], ['M-8 -28 L-12 -60 L-4 -66 L0 -58 L4 -66 L12 -60 L8 -28', LINE(0.6)], ['M-14 -26 H14 L13 -8 Q8 0 0 0 Q-8 0 -13 -8Z', { tone: 0.5 }], ['M-14 -20 L14 -18 M-13 -13 L13 -11', LINE(0.7)]],
    heart: o => [['M0 0 C-40 -28 -58 -52 -54 -74 C-50 -100 -14 -104 0 -76 C14 -104 50 -100 54 -74 C58 -52 40 -28 0 0Z', { colour: o.colour || 'accent', shade: 0.35 }]],
    plant: o => [['M0 -34 C-4 -60 -26 -74 -44 -72 C-42 -52 -22 -38 0 -34Z', { colour: o.colour, tone: o.colour ? 0 : 0.35 }], ['M0 -34 C6 -64 26 -82 48 -78 C44 -54 24 -40 0 -34Z', { colour: o.colour, tone: o.colour ? 0 : 0.25 }], ['M0 -34 C-10 -64 -4 -88 6 -100 C18 -82 14 -56 0 -34Z', { colour: o.colour, tone: o.colour ? 0 : 0.3 }], ['M0 -34 L4 -88 M0 -34 L-36 -68 M0 -34 L40 -72', LINE(0.5)], ['M-24 -36 H24 L18 0 H-18Z', { shade: 0.45, tone: 0.12 }]],
    seedling: o => { const g = o.grow ?? 1, h = 20 + 62 * g; return [[`M0 0 C-3 ${-h * 0.4} 3 ${-h * 0.7} 0 ${-h}`, LINE(1.1)], [`M0 ${-h} C${-6 * g} ${-h - 22 * g} ${-28 * g} ${-h - 26 * g} ${-38 * g} ${-h - 18 * g} C${-32 * g} ${-h + 2} ${-14 * g} ${-h + 4} 0 ${-h}Z`, { colour: o.colour || 'accent' }], [`M0 ${-h} C${6 * g} ${-h - 24 * g} ${26 * g} ${-h - 32 * g} ${40 * g} ${-h - 24 * g} C${34 * g} ${-h - 2} ${16 * g} ${-h + 2} 0 ${-h}Z`, { colour: o.colour || 'accent', shade: 0.45 }], ['M-34 2 C-20 -8 18 -9 36 2Z', { tone: 0.55 }]] },
    tree: o => [['M-6 0 C-3 -18 -5 -30 -4 -44 H5 C5 -30 4 -16 8 0Z', { tone: 0.45 }], ['M-34 -40 C-48 -46 -44 -64 -32 -66 C-34 -84 -12 -96 2 -92 C18 -100 36 -84 32 -70 C48 -64 44 -42 28 -40 C16 -34 -20 -33 -34 -40Z', { colour: o.colour, tone: o.colour ? 0 : 0.3, shade: 0.5 }], ['M-22 -56 q5 -5 10 0 M2 -72 q6 -6 12 0 M8 -52 q6 -5 12 0', LINE(0.6)]],
    house: o => [['M34 -76 V-96 H46 V-66Z', { tone: 0.4 }], ['M-52 0 V-54 H52 V0Z', { shade: 0.35 }], ['M-64 -50 L0 -100 L64 -50Z', { tone: 0.42, shade: 0.4 }], ['M-12 0 V-34 H12 V0Z', { tone: 0.6 }], ['M-42 -18 V-38 H-22 V-18Z', { colour: o.colour || 'accent', colourAmount: o.on ?? 1, shade: 0 }], ['M22 -18 V-38 H42 V-18Z', { colour: o.colour || 'accent', colourAmount: o.on ?? 1, shade: 0 }], ['M-32 -18 V-38 M32 -18 V-38 M-42 -28 H-22 M22 -28 H42', LINE(0.6)]],
    city: o => many(9, k => { const x = -120 + k * 28, h = 44 + hash(5, k) * 56, w = 24 + hash(6, k) * 8; const win = []; for (let r = 0; r < floor(h / 12) - 1; r++) for (let c = 0; c < 3; c++) if (hash(k * 9 + r, c) > 0.45) win.push(`M${x + 4 + c * 7} ${-h + 7 + r * 12}h3.4v5h-3.4Z`); return [[`M${x} 0 V${-h} H${x + w} V0Z`, { tone: 0.2 + 0.4 * hash(8, k), shade: 0.4 }], win.length ? [win.join(''), { colour: o.colour || 'accent', shade: 0, w: 0, colourAmount: o.on ?? 0.9 }] : null] }).flat(),
    cloud: o => [['M-62 0 C-84 -4 -84 -40 -56 -42 C-54 -78 -14 -100 12 -76 C36 -92 66 -70 60 -46 C88 -44 88 -2 62 0Z', { shade: o.dark ? 0.7 : 0.35, tone: o.dark ? 0.5 : 0 }]],
    sun: o => [[many(14, k => { const a = (k / 14) * 2 * PI, r = k % 2 ? 49 : 45; return `M${cos(a) * 34} ${-50 + sin(a) * 34}L${cos(a) * r} ${-50 + sin(a) * r}` }).join(''), { ...LINE(1), colour: o.colour || 'accent' }], [ring(0, -50, 27), { colour: o.colour || 'accent', shade: 0.15 }]],
    moon: o => [['M12 -98 C-30 -94 -48 -62 -40 -36 C-30 -4 12 8 40 -14 C4 -16 -16 -40 -12 -62 C-10 -78 -2 -90 12 -98Z', { shade: 0.35, colour: o.colour }]],
    mountain: o => [['M-20 0 L52 -82 L128 0Z', { tone: 0.3, shade: 0.5 }], ['M-120 0 L-18 -100 L78 0Z', { shade: 0.55 }], ['M-18 -100 L-46 -72 L-34 -74 L-26 -62 L-14 -76 L0 -64 L10 -72Z', { shade: 0, w: 0.8 }]],
    umbrella: o => [['M0 -92 V-10 C0 4 16 4 16 -8', LINE(1.5)], ['M-62 -46 C-58 -84 -28 -98 0 -98 C28 -98 58 -84 62 -46 C52 -54 42 -54 32 -46 C22 -54 10 -54 0 -46 C-10 -54 -22 -54 -32 -46 C-42 -54 -52 -54 -62 -46Z', { colour: o.colour || 'accent', shade: 0.4 }], ['M0 -98 C-18 -84 -28 -64 -32 -46 M0 -98 C18 -84 28 -64 32 -46', LINE(0.6)]],
    streetlamp: o => [['M-3 0 V-92 H3 V0Z', { tone: 0.7 }], ['M-7 0 L-4 -9 H4 L7 0Z', { tone: 0.7 }], ['M0 -92 C0 -99 12 -100 22 -97', LINE(1.4)], ['M14 -97 H32 L36 -90 H10Z', { tone: 0.6 }], ['M13 -90 H33 L28 -86 H18Z', { colour: 'accent', colourAmount: o.on ?? 1, shade: 0, w: 0.6 }]],
    lamp: o => [['M-2 -4 V-64 H2 V-4Z', { tone: 0.5 }], ['M-20 0 Q0 -8 20 0Z', { tone: 0.5 }], ['M-18 -100 H18 L32 -62 H-32Z', { colour: 'accent', colourAmount: o.on ?? 1, shade: 0.3 }]],
    window: o => {
      const night = o.sky === 'night'
      return [['M-44 0 V-100 H44 V0Z', { tone: 0.15, shade: 0.3 }], ['M-38 -6 V-94 H38 V-6Z', night ? { tone: 0.8, shade: 0.2, w: 0.7 } : { colour: o.colour, colourAmount: 0.6, shade: o.sky === 'rain' ? 0.6 : 0.1, w: 0.7 }], night ? [ring(16, -72, 8), { shade: 0, w: 0.5 }] : null, o.sky === 'rain' ? [many(16, k => { const x = -34 + hash(3, k) * 64, y = -90 + hash(4, k) * 72; return `M${x} ${y}l-3 11` }).join(''), LINE(0.6)] : null, ['M-1.8 -6 V-94 H1.8 V-6Z', { shade: 0, w: 0.7 }], ['M-38 -48 H38 V-52 H-38Z', { shade: 0, w: 0.7 }], ['M-50 5 V-1 H50 V5Z', { shade: 0.4 }]]
    },
    stairs: () => many(6, k => [`M${-60 + k * 20} 0 V${-(k + 1) * 16.6} H60 V0Z`, { shade: 0.3, tone: 0.05 }]),
    road: () => [['M-26 -100 H26 L150 0 H-150Z', { tone: 0.3, shade: 0.2 }], ['M-2 -96 H2 L3 -84 H-3Z M-3.4 -76 H3.4 L5 -60 H-5Z M-6 -50 H6 L9 -28 H-9Z M-10 -16 H10 L13 0 H-13Z', { shade: 0, w: 0.6 }]],
    wheel: () => [['M-58 -50 A58 50 0 1 1 58 -50 A58 50 0 1 1 -58 -50Z M-46 -50 A46 39 0 1 0 46 -50 A46 39 0 1 0 -46 -50Z', { tone: 0.8, shade: 0.4 }], ['M-47 -56 C-24 -62 24 -62 47 -56 L46 -42 C28 -46 16 -40 11 -12 H-11 C-16 -40 -28 -46 -46 -42Z', { tone: 0.65, shade: 0.3 }]],
    thought: () => [['M-62 -28 C-92 -34 -88 -72 -58 -72 C-52 -98 -10 -104 6 -86 C28 -104 66 -92 64 -68 C92 -62 90 -28 62 -26 C48 -10 16 -8 4 -20 C-14 -8 -48 -10 -62 -28Z', { shade: 0.1 }], [ring(-52, -8, 8, 6), { shade: 0 }], [ring(-66, 3, 4.5, 3.5), { shade: 0 }]],
    speech: () => [['M-70 -30 C-84 -100 84 -100 70 -30 C64 -12 20 -8 -8 -12 L-34 2 L-30 -16 C-52 -18 -66 -22 -70 -30Z', { shade: 0.15 }]],
    box: o => [['M-50 -4 L-4 6 V-62 L-50 -72Z', { tone: 0.18, colour: o.colour, shade: 0.3 }], ['M-4 6 L52 -8 V-76 L-4 -62Z', { tone: 0.35, colour: o.colour, shade: 0.4 }], ['M-50 -72 L4 -88 L52 -76 L-4 -62Z', { shade: 0.05, colour: o.colour }]],
    bag: o => [['M-20 -78 C-20 -104 20 -104 20 -78', LINE(1.4)], ['M-40 -4 C-44 -40 -42 -78 -28 -80 H28 C42 -78 44 -40 40 -4 C20 2 -20 2 -40 -4Z', { colour: o.colour, tone: o.colour ? 0 : 0.45, shade: 0.45 }], ['M-28 -8 V-38 H28 V-8Z', { colour: o.colour, tone: o.colour ? 0 : 0.35, w: 0.8 }], ['M-28 -30 H28', LINE(0.6)]],
    mic: o => [['M-26 -56 C-28 -18 28 -18 26 -56', LINE(1.4)], ['M0 -28 V-4', LINE(1.6)], ['M-20 0 Q0 -9 20 0Z', { tone: 0.6 }], ['M-16 -84 A16 16 0 0 1 16 -84 V-54 A16 16 0 0 1 -16 -54Z', { colour: o.colour || 'accent', shade: 0.4 }], ['M-16 -78 H-4 M-16 -70 H-4 M-16 -62 H-4', LINE(0.7)]],
    dumbbell: o => [['M-50 -56 H50 V-44 H-50Z', { tone: 0.3 }], ['M-74 -92 H-56 V-8 H-74Z M56 -92 H74 V-8 H56Z', { tone: 0.75, shade: 0.4 }], ['M-88 -76 H-74 V-24 H-88Z M74 -76 H88 V-24 H74Z', { tone: 0.6 }]],
    barbell: o => [['M-200 -53 H200 V-47 H-200Z', { tone: 0.35 }], ['M-168 -100 H-152 V0 H-168Z M152 -100 H168 V0 H152Z', { tone: 0.78, colour: o.colour, shade: 0.4 }], ['M-184 -84 H-170 V-16 H-184Z M170 -84 H184 V-16 H170Z', { tone: 0.65 }], ['M-148 -58 H-142 V-42 H-148Z M142 -58 H148 V-42 H142Z', { tone: 0.5 }]],
    key: o => [['M-6 -4 V-54 H6 V-34 H14 V-24 H6 V-18 H12 V-8 H6 L0 0Z', { colour: o.colour, tone: o.colour ? 0 : 0.35 }], ['M-22 -76 A22 22 0 1 1 22 -76 A22 22 0 1 1 -22 -76Z M-8 -84 A8 8 0 1 0 8 -84 A8 8 0 1 0 -8 -84Z', { tone: 0.75 }]],
    coins: o => many(o.count ?? 5, k => [`M-30 ${-6 - k * 13} v-8 a30 8 0 0 1 60 0 v8 a30 8 0 0 1 -60 0Z`, { colour: o.colour || 'accent', shade: 0.4 }]).concat([[ring(0, -14 - ((o.count ?? 5) - 1) * 13, 30, 8), { colour: o.colour || 'accent', shade: 0.05 }]]),
    dog: o => [['M-54 -46 C-74 -50 -80 -70 -72 -80 C-70 -66 -62 -60 -48 -58Z', { tone: 0.45 }], ['M-46 0 L-50 -40 C-54 -58 -40 -66 -22 -64 L22 -66 C34 -64 38 -52 36 -38 L34 0 H24 L22 -28 C6 -22 -14 -22 -28 -26 L-34 0Z', { tone: 0.3, shade: 0.5 }], ['M14 -58 C10 -84 22 -100 42 -98 C52 -96 56 -88 58 -82 L78 -76 C82 -66 72 -62 58 -62 C48 -48 24 -44 14 -58Z', { tone: 0.2, shade: 0.35 }], ['M24 -94 C12 -96 6 -74 14 -62 C24 -64 30 -78 24 -94Z', { tone: 0.7 }], [ring(48, -82, 2.4), { tone: 1 }], [ring(78, -73, 3.6), { tone: 1 }], ['M56 -64 Q64 -58 72 -66', LINE(0.7)]],
    cat: () => [['M34 -8 C70 -8 70 -50 52 -58', LINE(2.6)], ['M-30 0 C-40 -34 -24 -58 -14 -64 H14 C26 -58 42 -32 32 0Z', { tone: 0.5, shade: 0.45 }], ['M-26 -62 L-28 -98 L-14 -88 H12 L26 -98 L24 -62 C18 -50 -20 -50 -26 -62Z', { tone: 0.4, shade: 0.3 }], ['M-16 -74 q5 -6 10 0 M5 -74 q5 -6 10 0 M-3 -66 L0 -63 L3 -66 M-20 -64 L-40 -68 M-20 -61 L-40 -60 M20 -64 L40 -68 M20 -61 L40 -60', LINE(0.7)]],
    bird: o => { const f = o.flap ?? 0.5; return [[`M-60 ${-50 - 44 * f} C-36 ${-66 - 30 * f} -14 -62 0 -46 C14 -62 36 ${-66 - 30 * f} 60 ${-50 - 44 * f} C40 ${-46 - 26 * f} 18 -44 4 -30 L0 -26 L-4 -30 C-18 -44 -40 ${-46 - 26 * f} -60 ${-50 - 44 * f}Z`, { tone: 0.6 }]] },
    door: o => { // swings on its left side; open 0 to 1
      const a = (o.open ?? 0) * 1.35, w = 44 * cos(a), s = 10 * sin(a), inside = o.colour || 'accent'
      return [['M-28 0 V-102 H28 V0Z', { tone: 0.3, shade: 0.3 }], ['M-22 0 V-97 H22 V0Z', (o.open ?? 0) > 0.02 ? { colour: inside, colourAmount: 0.9, shade: 0, w: 0.7 } : { tone: 0.5 }], [`M-22 0 V-97 L${-22 + w} ${-97 - s * 0.5} V${s}Z`, { tone: 0.42, shade: 0.35 }], o.glass ? [`M${-22 + w * 0.2} ${-52 + s * 0.1} V${-86 - s * 0.1} L${-22 + w * 0.8} ${-87 - s * 0.35} V${-52 + s * 0.4}Z`, { shade: 0.2, colour: o.glass === true ? undefined : o.glass, w: 0.7 }] : [`M${-22 + w * 0.18} -56 V-88 L${-22 + w * 0.82} ${-88 - s * 0.3} V${-56 + s * 0.2}Z M${-22 + w * 0.18} -8 V-46 L${-22 + w * 0.82} ${-46 + s * 0.2} V${-8 + s * 0.7}Z`, { tone: 0.3, w: 0.6, shade: 0.4 }], [`M${-22 + w * 0.88} ${-46 + s * 0.4} v-8`, LINE(1.8)]]
    },
    car: o => [['M-150 -26 C-152 -50 -140 -58 -112 -62 L-80 -92 C-72 -100 -60 -100 -48 -100 H16 C34 -100 44 -96 54 -86 L82 -62 C122 -58 146 -54 150 -34 L148 -18 H-148Z', { colour: o.colour, tone: o.colour ? 0 : 0.35, shade: 0.45 }], ['M-98 -62 L-72 -88 C-68 -92 -62 -92 -56 -92 H-22 V-62Z M-14 -62 V-92 H14 C28 -92 36 -88 44 -80 L62 -62Z', { shade: 0.35, w: 0.8 }], ['M-18 -62 V-24 M-104 -58 H70 M-10 -50 h14 M66 -60 V-26', LINE(0.6)], ['M136 -50 L148 -46 V-38 H134Z', { colour: 'accent', shade: 0, w: 0.7 }], ...[-90, 92].flatMap(x => [[ring(x, -19, 22), { tone: 0.88 }], [ring(x, -19, 11), { shade: 0.3, w: 0.8 }]])],
  }
  // Furniture is measured in hundredths of the person who uses it, from the same x, y as their feet, facing right.
  const FURNITURE = {
    chair: () => [['M-15 -21 L-19 -60 H-15 L-11 -21Z', { tone: 0.5 }], ['M-13 0 L-12 -20 H-9 L-10 0Z M10 0 L9 -20 H12 L13 0Z', { tone: 0.55 }], ['M-16 -22 H15 V-18 H-16Z', { tone: 0.4 }]],
    desk: () => [['M20 -41 H86 V-37.5 H20Z', { tone: 0.35 }], ['M24 0 V-37 H27 V0Z M79 0 V-37 H82 V0Z', { tone: 0.5 }]],
    sofa: o => [['M-52 -18 V-46 C-52 -54 52 -54 52 -46 V-18Z', { colour: o.colour, tone: o.colour ? 0 : 0.35 }], ['M-44 -6 V-21 C-44 -24 44 -24 44 -21 V-6Z', { colour: o.colour, tone: o.colour ? 0 : 0.2 }], ['M0 -22 V-7', LINE(0.7)], ['M-58 -2 V-32 C-58 -38 -43 -38 -43 -32 V-2Z M43 -2 V-32 C43 -38 58 -38 58 -32 V-2Z', { colour: o.colour, tone: o.colour ? 0 : 0.42 }]],
    bench: () => [['M-34 -21 H40 V-17.5 H-34Z', { tone: 0.4 }], ['M-28 0 V-17 H-25 V0Z M31 0 V-17 H34 V0Z', { tone: 0.6 }]],
    bed: () => [['M-120 30 V-26 H-113 V30Z M10 30 V-8 H16 V30Z', { tone: 0.55 }], ['M-114 6 H12 V22 H-114Z', { tone: 0.12, shade: 0.4 }], ['M-114 6 C-116 -8 -88 -8 -86 6Z', { shade: 0.35 }]],
    blanket: o => [['M-72 10 C-74 -8 -60 -10 -44 -9 C-26 -8 -14 -13 0 -13 C10 -13 12 0 11 18 C-20 22 -50 21 -72 18Z', { colour: o.colour || 'second', shade: 0.45 }], ['M-60 -4 C-58 4 -60 10 -62 16 M-36 -6 C-32 4 -34 12 -38 18 M-10 -9 C-8 0 -10 10 -14 18', LINE(0.6)]],
    cabin: () => [['M-34 -14 C-34 -60 -30 -84 -16 -94 C10 -100 34 -96 46 -88 L78 -56 V-14Z', { shade: 0.12 }], ['M-22 -17 C-30 -40 -33 -60 -27 -72 C-20 -75 -16 -70 -15 -62 L-10 -26 L22 -24 V-15Z', { tone: 0.6 }], ['M-29 -78 C-24 -84 -15 -82 -14 -75 C-15 -70 -26 -69 -29 -78Z', { tone: 0.6 }], ['M46 -88 L74 -58', LINE(1.6)], ['M36 -52 C48 -58 64 -58 78 -55 V-14 H50 C46 -30 42 -42 36 -52Z', { tone: 0.5 }], ['M30 -59 L46 -48', LINE(2)], [Array.from({ length: 25 }, (_, k) => { const a = (k / 24) * 2 * PI, x = 4.2 * cos(a), y = 13.5 * sin(a); return `${k ? 'L' : 'M'}${28.5 + x * 0.88 - y * 0.47} ${-61 + x * 0.47 + y * 0.88}` }).join(''), LINE(2)]],
    cabindoor: o => [['M-40 -30 C-10 -33 40 -34 84 -32 L88 4 H-40Z', { colour: o.colour, tone: o.colour ? 0 : 0.3, shade: 0.45 }], ['M-6 -26 H8 V-23 H-6Z', { tone: 0.7, w: 0.7 }], ['M-34 -10 C0 -12 50 -12 84 -10', LINE(0.6)]],
    treadmill: () => [['M-30 -2 L52 -8 V-2 L-30 5Z', { tone: 0.6 }], ['M46 -8 L56 -58 H60 L51 -6Z', { tone: 0.45 }], ['M44 -60 H66 L68 -54 H42Z', { tone: 0.7 }]],
  }

  const things = new Map()
  const EASE = { soft: smooth, none: t => t, out: t => 1 - (1 - t) ** 3, in: t => t * t }
  /** Something with settings that can change over time through Kit.change. */
  function made(o, build) {
    const me = { o, keys: [] }
    if (o.id) things.set(o.id, me)
    const live = t => {
      let now = o
      for (const k of me.keys) {
        if (t < k.at) break
        const e = EASE[k.ease || 'soft'](clamp((t - k.at) / max(0.01, k.dur ?? 0.6))), next = { ...now }
        for (const n in k) if (!['at', 'dur', 'ease'].includes(n)) next[n] = typeof k[n] === 'number' ? lerp(now[n] ?? k.from ?? 0, k[n], e) : k[n]
        now = next
      }
      if (now.follow) { const p = Kit.where(now.follow[0], now.follow[1], t); if (p) now = { ...now, x: p.x + (now.dx || 0), y: p.y + (now.dy || 0) } }
      return build(now, t)
    }
    live.step = o.step ?? 12
    me.node = live
    return node(o.id, null, live, o.at ? ` transform="${o.at}"` : '')
  }
  /** Changes the numbers of a thing: Kit.change(tl, "scene1-door", [{ at: 1.2, dur: 0.8, open: 1 }]) */
  Kit.change = (tl, id, keys) => { const me = things.get(String(id).replace(/^#/, '')); if (me) me.keys = [...me.keys, ...keys].sort((a, b) => a.at - b.at) }

  /** A ready drawing. Things: h is their own height. Furniture: h is the height of the person who uses it. */
  Kit.prop = (name, o = {}) => made({ x: 540, y: 1700, ...o }, q => {
    const f = THINGS[name] || FURNITURE[name], k = (q.h ?? 400) / 100
    if (!f) return []
    return [...(q.shadow ?? STANDS.includes(name) ? under(f(q), q, k) : []), ...place(f(q), q.x, q.y, k, q)]
  })
  const STANDS = ['chair', 'desk', 'sofa', 'bench', 'bed', 'treadmill']
  /** The shade a thing throws on the floor in front of it. */
  const under = (list, q, k) => {
    const b = bounds(list.filter(Boolean).flatMap(([d]) => flatten(d).map(s => s.pts))), f = q.flip ? -1 : 1, l = q.x + (f > 0 ? b.x : -b.x - b.w) * k, r = l + b.w * k, y = q.y + max(0, b.y + b.h) * k, d = clamp(b.w * k * 0.24, 30, 190)
    const pts = [[l + 6, y - 4], [r + d * 0.1, y - 4], [r + d * 0.9, y + d * 0.75], [r + d * 0.5, y + d], [l + d * 0.7, y + d * 0.94]]
    return [{ k: 'fill', d: poly(pts) + 'Z', c: INK, o: 0.12 }, hatch([pts], { angle: -8, gap: 13, w: 5, o: 0.38, seed: 31, rough: 2 })]
  }
  /** Your own drawing from several shapes: parts = [[path, settings], …] in units of k pixels around x, y. */
  Kit.parts = o => made({ x: 0, y: 0, k: 1, ...o }, q => place(q.parts, q.x, q.y, q.k, q))
  Kit._place = (name, o, x, y, k) => (THINGS[name] ? place(THINGS[name](o), x, y, k, o) : [])
  Kit.names = { things: Object.keys(THINGS), furniture: Object.keys(FURNITURE) }

  /** Light: coloured pencil that thins out around a point. Never a disc. */
  Kit.glow = o => made({ x: 540, y: 500, r: 300, from: 0.16, amount: 1, colour: 'accent', ...o }, (q, t) => {
    const out = [], c = colour(q.colour), R = max(1, q.r)
    out.push({ k: 'raw', s: `<radialGradient id="gl${seedOf(o.id || 'g')}"><stop offset="${q.from * 0.8}" stop-color="${c}" stop-opacity="${0.34 * q.amount}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient><circle cx="${round(q.x)}" cy="${round(q.y)}" r="${round(R)}" fill="url(#gl${seedOf(o.id || 'g')})" stroke="none"/>` })
    // coloured pencil laid in one direction, denser towards the light
    ;[[1, 0.24, 19], [0.7, 0.32, 16], [0.42, 0.42, 13]].forEach(([k, op, gap], i) => {
      const ringOf = r => Array.from({ length: 34 }, (_, j) => { const a = (j / 34) * 2 * PI, w = r * (1 + 0.13 * wave(7 + i, j / 1.6)); return [q.x + cos(a) * w, q.y + sin(a) * w] })
      out.push(hatch([ringOf(R * k)], { angle: -56 + i * 5, gap, w: 9, c, o: op * q.amount, seed: 5 + i, holes: q.from > 0.05 ? [ringOf(R * q.from)] : [], reach: 260, rough: 1.5 }))
    })
    return out
  })
  /** Light falling on something: coloured pencil in a shape without an outline. */
  Kit.beam = o => { const polys = flatten(o.d).map(s => s.pts), c = colour(o.colour || 'accent'), a = o.amount ?? 1; return wrap(o, [{ k: 'fill', d: polys.map(p => poly(p) + 'Z').join(''), c, o: 0.22 * a }, hatch(polys, { angle: o.angle ?? -62, gap: 15, w: 11, c, o: 0.36 * a, seed: 4, reach: 420 }), hatch(polys, { angle: (o.angle ?? -62) + 5, gap: 24, w: 7, c, o: 0.4 * a, seed: 8, reach: 300 })]) }

  /** Darkness: the page scribbled over in graphite, open around the light. holes: circles or paths left as paper. */
  Kit.dark = o => made({ x: 0, y: 0, w: 1080, h: 1920, tone: 0.6, ...o }, q => {
    // down to the lower edge, unless it is asked to end earlier: then it ends ragged and pale
    const whole = q.y + q.h >= 1900
    if (whole) q = { ...q, h: 1990 - q.y }
    const b = [[q.x - 20, q.y - 20], [q.x + q.w + 20, q.y - 20], [q.x + q.w + 20, q.y + q.h], [q.x - 20, q.y + q.h]], id = 'dk' + abs(seedOf(o.id || 'd'))
    const holes = (q.holes || []).map(h => (typeof h === 'string' ? flatten(h)[0].pts : Array.from({ length: 28 }, (_, k) => { const a = (k / 28) * 2 * PI, r = h.r * (1 + 0.05 * wave(5, k / 2)); return [h.x + cos(a) * r, h.y + sin(a) * r * (h.ry ? h.ry / h.r : 1)] })))
    const T = q.tone, inner = holes.map(p => { const c = bounds([p]); return p.map(v => [c.cx + (v[0] - c.cx) * 0.82, c.cy + (v[1] - c.cy) * 0.82]) })
    const cutLow = (k, a) => { const p = []; for (let i = 0; i <= 12; i++) p.push([b[1][0] - ((b[1][0] - b[0][0]) * i) / 12, q.y + q.h - (whole ? 0 : a * (0.4 + 0.6 * hash(k, i)))]); return [b[0], b[1], ...p] }
    const mask = `<mask id="${id}" maskUnits="userSpaceOnUse" x="${b[0][0]}" y="${b[0][1]}" width="${q.w + 40}" height="${q.h + 40}"><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset=".72" stop-color="#fff"/><stop offset="1" stop-color="${whole ? '#fff' : '#000'}"/></linearGradient><rect x="${b[0][0]}" y="${b[0][1]}" width="${q.w + 40}" height="${q.h + 40}" fill="url(#${id}g)" stroke="none"/><g filter="blur(38px)" fill="#000" stroke="none">${inner.map(p => `<path d="${poly(p)}Z"/>`).join('')}</g></mask>`
    return [
      { k: 'raw', s: `${mask}<path d="${poly(b)}Z" fill="${INK}" fill-opacity="${(T * 0.72).toFixed(2)}" stroke="none" mask="url(#${id})"/>` },
      hatch([cutLow(1, 200)], { angle: -56, gap: 15, w: 12, o: T * 0.5, holes, seed: 2, reach: 300 }),
      hatch([cutLow(2, 330)], { angle: -38, gap: 19, w: 8, o: T * 0.55, holes: inner, seed: 5, reach: 260 }),
    ]
  })

  /** Rain or snow falling through a box. */
  Kit.rain = o => {
    const q = { x: -20, y: -40, w: 1120, h: 1990, n: 110, slant: -0.18, speed: 900, colour: 'second', size: 44, line: 4, ...o }
    const live = t => {
      const rows = [[], []]
      for (let k = 0; k < q.n; k++) {
        const z = 0.6 + 0.6 * hash(2, k), y = ((hash(1, k) * q.h + t * q.speed * z) % q.h), x = q.x + ((hash(3, k + floor((hash(1, k) * q.h + t * q.speed * z) / q.h) * 31) * q.w + 2000) % q.w)
        const l = q.size * z, sway = q.snow ? sin(t * 1.4 + k) * 14 : 0
        rows[k % 2].push(q.snow ? `M${round(x + sway)} ${round(q.y + y)}h1` : `M${round(x)} ${round(q.y + y)}l${round(l * q.slant)} ${round(l)}`)
      }
      return [{ k: 'hatch', rows: rows[0], w: q.snow ? 15 : q.line * 1.3, c: colour(q.colour), o: 0.75 * (q.amount ?? 1) }, { k: 'hatch', rows: rows[1], w: q.snow ? 9 : q.line * 0.85, c: q.snow ? colour(q.colour) : INK, o: 0.5 * (q.amount ?? 1) }]
    }
    return node(o.id, null, live)
  }
  /** Rings that open on water, one after the other. */
  Kit.ripples = o => {
    const q = { x: 540, y: 1770, r: 170, every: 0.9, colour: 'second', w: 7, ...o }
    return node(o.id, null, t => [0, 1, 2].map(k => {
      const a = (t / (q.every * 3) + k / 3) % 1, rx = q.r * (0.15 + 0.85 * a), pts = Array.from({ length: 31 }, (_, j) => { const b = (j / 30) * 2 * PI; return [q.x + cos(b) * rx, q.y + sin(b) * rx * 0.24] })
      return { k: 'line', pts, w: q.w * (1.1 - 0.5 * a), c: colour(q.colour), o: round((1 - a * a) * 90) / 100, seed: 3 + k }
    }))
  }
  /** A tangle of pencil line that never settles: worry, noise, anger. */
  Kit.scribble = o => made({ x: 540, y: 400, r: 130, turns: 9, w: 5, wild: 1, ...o }, (q, t) => {
    const pts = [], s = floor(t * 8)
    for (let k = 0; k <= q.turns * 16; k++) { const a = (k / 16) * 2 * PI, r = q.r * (0.62 + 0.34 * wave(3 + s * q.wild, k / 7)), dx = q.r * 0.42 * wave(17 + s * q.wild, k / 13), dy = q.r * 0.36 * wave(29 + s * q.wild, k / 11); pts.push([q.x + dx + cos(a) * r, q.y + dy + sin(a * 1.03) * r * 0.78]) }
    return [{ k: 'line', pts, w: q.w, c: colour(q.colour), o: 0.92, seed: 4 }]
  })
  /** The floor: from y, where the wall ends, down to the lower edge of the picture.
      kind: boards tiles grass street (puddles: 1 after rain) water, or nothing for a plain hatched floor. depth: ends earlier, as a loose line with shade under it. */
  Kit.ground = o => {
    const y = o.y ?? 1560, T = o.tone ?? (o.kind === 'street' ? 0.42 : 0.3), seed = o.seed ?? 6
    const edge = (a, b, w = o.w ?? 6) => ({ k: 'line', pts: Array.from({ length: 16 }, (_, k) => [lerp(a, b, k / 15), y + 3 * wave(seed, k)]), w, c: INK, seed: 5 })
    if (o.depth && y + o.depth < 1900) {
      const a = o.x1 ?? 90, b = o.x2 ?? 990, box = [[a + 20, y + 4], [b - 20, y + 4], [b - 90, y + o.depth], [a + 90, y + o.depth]]
      return wrap(o, [edge(a, b), hatch([box], { angle: -6, gap: 11, w: 4, o: 0.42, seed: 9 })])
    }
    const a = o.x1 ?? -60, b = o.x2 ?? 1140, low = max(1990, y + 60), D = low - y, at = f => y + D * f ** 1.6 // rows get wider towards us
    const c = colour(o.colour), out = []
    const slab = (pts, t) => ({ k: 'fill', d: poly(pts) + 'Z', c, o: t })
    /** Loose, almost level strokes, small at the back and big in front. */
    const level = (n, w, op, share, s, draw) => {
      const rows = []
      for (let k = 0; k < n; k++) {
        const f = (k + 0.6) / n, big = 0.45 + f, room = (at((k + 1) / n) - at(k / n)) * 0.8
        for (let x = a + hash(s, k) * 160; x < b; ) {
          const v = at(f) + (hash(s + 4, k * 23 + round(x)) - 0.5) * room
          const l = (110 + 260 * hash(s + 1, k * 31 + round(x))) * big
          if (hash(s + 2, k * 17 + round(x)) < share) rows.push(draw ? draw(x, v, min(l, b - x), big, k) : `M${round(x)} ${round(v)}q${round(l / 2)} ${round(-3 - 5 * big)} ${round(min(l, b - x))} ${round(-6 * big)}`)
          x += l * (1.02 + 0.3 * hash(s + 3, k + round(x)))
        }
      }
      return { k: 'hatch', rows, w, c, o: op }
    }
    /** The point of the floor that lies at x along the lower edge, seen at row v. */
    const eye = y - max(460, D), into = (x, v) => 540 + (x - 540) * ((v - eye) / (low - eye)), reach = 620 * ((low - eye) / (y - eye)) + 60
    out.push({ k: 'fill', d: `M${a} ${y}H${b}V${low}H${a}Z`, c, o: T * 0.62, o0: T * 0.3, from: [0, low], to: [0, y] })
    if (o.kind === 'boards') {
      const step = 200, lines = [], grain = []
      for (let k = ceil(-reach / step); k * step < reach; k++) {
        const x = 540 + k * step, P = (dx, f) => [into(x + dx, at(f)), at(f)], cut = 0.25 + 0.6 * hash(seed, k + 50)
        out.push(slab([P(0, 0), P(step, 0), P(step, cut), P(0, cut)], T * 0.5 * hash(seed + 1, k + 50)), slab([P(0, cut), P(step, cut), P(step, 1), P(0, 1)], T * 0.5 * hash(seed + 2, k + 50)))
        lines.push([P(0, 0), P(0, 0.5), P(0, 1)], [P(0, cut), P(step, cut)])
        for (let j = 0; j < 5; j++) { const f = hash(seed + 3, k * 9 + j) * 0.8, g = f + 0.14 + 0.2 * hash(seed + 4, k * 9 + j), dx = step * (0.16 + 0.17 * j); const p = P(dx, f), q = P(dx, min(1, g)); grain.push(`M${round(p[0])} ${round(p[1])}L${round(q[0])} ${round(q[1])}`) }
      }
      out.push({ k: 'hatch', rows: grain, w: 4, c, o: 0.38 }, ...lines.map((pts, k) => ({ k: 'line', pts, w: 5, c: INK, o: 0.8, seed: k })))
    } else if (o.kind === 'tiles') {
      const step = 250, rows = 6
      for (let r = 0; r < rows; r++) for (let k = ceil(-reach / step); k * step < reach; k++) {
        const x = 540 + (k - 0.5) * step, u = at(r / rows), v = at((r + 1) / rows), t = hash(seed + r, k + 50)
        const pts = [[into(x, u), u], [into(x + step, u), u], [into(x + step, v), v], [into(x, v), v]]
        if (t > 0.45) out.push(slab(pts, T * 0.55 * t), hatch([pts], { gap: 15, w: 8, o: T * t, seed: r * 9 + k }))
      }
      for (let k = ceil(-reach / step); k * step < reach; k++) { const x = 540 + (k - 0.5) * step; out.push({ k: 'line', pts: [[into(x, y), y], [into(x, low), low]], w: 4.6, c: INK, o: 0.75, seed: k }) }
      for (let r = 1; r < rows; r++) out.push({ k: 'line', pts: [[a, at(r / rows)], [540, at(r / rows) + 2], [b, at(r / rows)]], w: 3.6 + r * 0.5, c: INK, o: 0.75, seed: r })
    } else if (o.kind === 'grass') {
      const blades = [[], [], []]
      for (let k = 0; k < 17; k++) {
        const f = k / 16, v = at(f), h = 20 + 74 * f, gap = 9 + 13 * f
        for (let x = a + hash(seed, k) * gap; x < b; x += gap * (0.6 + 0.8 * hash(seed + 1, k * 200 + round(x)))) {
          const thick = wave(seed + 2, x / 120 + k * 3.7)
          if (thick < -0.25) continue
          const l = h * (0.6 + 0.5 * hash(seed + 3, k * 90 + round(x)) + 0.25 * thick), lean = (hash(seed + 4, k * 70 + round(x)) - 0.42) * l * 0.8
          blades[abs(k + round(x)) % 3].push(`M${round(x)} ${round(v)}q${round(lean * 0.15)} ${round(-l * 0.6)} ${round(lean)} ${round(-l)}`)
        }
      }
      out.push(level(9, 15, T * 0.55, 0.7, seed + 20), { k: 'hatch', rows: blades[0], w: 6, c, o: 0.55 }, { k: 'hatch', rows: blades[1], w: 4.5, c: INK, o: 0.6 }, { k: 'hatch', rows: blades[2], w: 3.4, c: INK, o: 0.8 })
      return wrap(o, out)
    } else if (o.kind === 'water') {
      out.push(level(15, 9, T * 1.1, 0.72, seed + 20), level(12, 5, 0.6, 0.5, seed + 30, (x, v, l, big) => { const q = l / 4, h = 8 * big; return `M${round(x)} ${round(v)}q${round(q / 2)} ${round(-h)} ${round(q)} 0t${round(q)} 0t${round(q)} 0t${round(q)} 0` }))
    } else if (o.kind === 'street') {
      const kerb = min(60, D * 0.13)
      out.push(level(17, 13, T * 0.75, 0.8, seed + 20), level(10, 5, 0.42, 0.45, seed + 30))
      out.push({ k: 'fill', d: `M${a} ${y}H${b}V${y + kerb}H${a}Z`, c: '#fff' }, hatch([[[a, y + kerb * 0.45], [b, y + kerb * 0.45], [b, y + kerb], [a, y + kerb]]], { gap: 10, w: 4, o: 0.5, seed: 8 }), { k: 'line', pts: [[a, y + kerb], [540, y + kerb + 3], [b, y + kerb]], w: 7, c: INK, seed: 9 }, { k: 'line', pts: [[a, y + kerb * 0.45], [540, y + kerb * 0.45 + 2], [b, y + kerb * 0.45]], w: 4, c: INK, o: 0.7, seed: 10 })
      for (let x = a + 150; x < b; x += 270) out.push({ k: 'line', pts: [[x, y], [x - 6, y + kerb]], w: 4.5, c: INK, o: 0.8, seed: round(x) })
      // puddles: paper left white, with the sky's upright strokes in them
      for (const [px, f, r] of o.puddles ? [[0.77, 0.66, 200], [0.2, 0.79, 225]] : []) {
        const cx = lerp(a, b, px), cy = at(f), pts = Array.from({ length: 37 }, (_, k) => { const q = (k / 36) * 2 * PI, m = 1 + 0.16 * sin(q * 2 + px * 9) + 0.08 * sin(q * 3); return [cx + cos(q) * r * m, cy + sin(q) * r * 0.2 * m] })
        out.push({ k: 'fill', d: poly(pts) + 'Z', c: '#fff' }, hatch([pts], { angle: 88, gap: 17, w: 6, o: 0.3, amount: 0.7, light: [0.3, -1], seed: 12 }), { k: 'line', pts, w: 5, c: INK, seed: 13 })
      }
    } else out.push(level(26, 13, T * 0.62, 0.94, seed + 20), level(15, 5, 0.4, 0.5, seed + 30))
    // where the floor meets the wall it is darkest
    out.push(hatch([[[a, y + 2], [b, y + 2], [b, y + min(70, D * 0.2)], [a, y + min(46, D * 0.14)]]], { angle: -52, gap: 13, w: 5, o: 0.4, seed: 9, rough: 2 }), edge(a, b))
    return wrap(o, out)
  }
  /** A wall or floor in soft side-of-the-pencil shade, no outline and no hard edge. */
  Kit.tone = o => { const out = (v, end) => (v <= 0 ? min(v, -60) : v >= end ? max(v, end + 60) : v) // what reaches the edge of the page goes on past it
    const polys = flatten(o.d).map(s => s.pts.map(q => [out(q[0], 1080), out(q[1], 1920)])); const T = o.tone ?? 0.3; return wrap(o, [{ k: 'raw', s: `<path d="${polys.map(p => poly(p) + 'Z').join('')}" fill="${colour(o.colour)}" fill-opacity="${(T * 0.42).toFixed(2)}" stroke="none" style="filter:blur(22px)"/>` }, hatch(polys, { angle: o.angle ?? -52, gap: 15, w: 12, rough: 2, o: T * 0.7, c: colour(o.colour), seed: 3, reach: 340 })]) }
  /** An arrow along a path. */
  Kit.arrow = o => {
    const p = flatten(o.d)[0].pts, z = p[p.length - 1], q = p[max(0, p.length - 4)], a = atan2(z[1] - q[1], z[0] - q[0]), s = o.head ?? 42, w = o.w ?? 8, c = colour(o.colour || 'accent')
    return wrap(o, [{ k: 'line', pts: p, w, c, seed: 3 }, { k: 'line', pts: [[z[0] - cos(a - 0.55) * s, z[1] - sin(a - 0.55) * s], z], w, c, seed: 4 }, { k: 'line', pts: [z, [z[0] - cos(a + 0.55) * s, z[1] - sin(a + 0.55) * s]], w, c, seed: 5 }])
  }
  /** One of the person's own photos, taped onto the page. */
  Kit.photo = o => {
    const w = o.w ?? 820, h = o.h ?? 1080, x = (o.x ?? 540) - w / 2, y = (o.y ?? 730) - h / 2, m = [], r = `M${x} ${y}H${x + w}V${y + h}H${x}Z`
    m.push({ k: 'raw', s: `<image href="${o.src}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" style="filter:saturate(.8) contrast(.95) brightness(1.08)"/>` }, ...outline(flatten(r), { w: 7, c: INK, seed: 4 }))
    for (const s of [0, 1]) m.push(...shapeMarks({ d: s ? `M${x + w - 80} ${y - 34}l110 60l-22 40l-110 -60Z` : `M${x + 80} ${y - 34}l-110 60l22 40l110 -60Z`, tone: 0.15, shade: 0.1, w: 3.5, seed: 6 + s }))
    return node(o.id, m, null, o.rot ? ` transform="rotate(${o.rot} ${x + w / 2} ${y + h / 2})"` : '')
  }
  /** Hand lettering, for signs, screens and labels. Never for the spoken words. */
  Kit.text = o => `<text${o.id ? ` id="${o.id}"` : ''} x="${o.x}" y="${o.y}" font-family="Caveat" font-weight="700" font-size="${o.size ?? 80}" text-anchor="${o.anchor || 'middle'}" fill="${colour(o.colour)}" stroke="none"${o.at ? ` transform="${o.at}"` : ''}>${String(o.text ?? '').replace(/[<&]/g, c => (c === '<' ? '&lt;' : '&amp;'))}</text>`

  if (typeof document !== 'undefined' && document.head) {
    const s = document.createElement('style')
    s.textContent = '@font-face{font-family:"Caveat";src:url("fonts/Caveat.ttf");font-weight:400 700}'
    document.head.appendChild(s)
    document.fonts?.load?.('700 80px "Caveat"')
  }
})()
