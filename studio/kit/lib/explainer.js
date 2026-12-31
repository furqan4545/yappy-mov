// Drawing parts for the explainer style. Every part is a pure function of its settings and returns SVG text.
// Kit.go(tl, id, …) moves a part from one state to the next, and always draws the state that belongs to the time.
(function () {
  const Kit = (window.Kit = window.Kit || {})
  const TEX = 'lib/explainer/'
  const { sin, cos, PI, abs, min, max, round, hypot } = Math
  const rad = a => (a * PI) / 180
  const lerp = (a, b, t) => a + (b - a) * t
  const clamp = (v, a = 0, b = 1) => min(b, max(a, v))
  const n1 = n => round(n * 10) / 10
  const many = (n, f) => Array.from({ length: max(0, round(n)) }, (_, k) => f(k)).join('')

  // ---------------------------------------------------------------- colour

  const toLab = given => {
    const hex = /^#[0-9a-f]{6}$/i.test(given) ? given : '#8a8f98'
    const [r, g, b] = [1, 3, 5].map(k => {
      const v = parseInt(hex.slice(k, k + 2), 16) / 255
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
  }
  const toHex = ([L, a, b]) => {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    return (
      '#' +
      [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
        .map(v => round(clamp(v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055) * 255).toString(16).padStart(2, '0'))
        .join('')
    )
  }
  const blend = (a, b, t) => {
    const A = toLab(a)
    const B = toLab(b)
    return toHex(A.map((v, k) => lerp(v, B[k], t)))
  }
  const FALLBACK = { ground: '#e9e4d8', ink: '#232733', accent: '#e2703a', second: '#3f7f8c' }
  const vars = {}
  const base = name => {
    if (vars[name]) return vars[name]
    const v = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim()
    if (/^#[0-9a-f]{6}$/i.test(v)) return (vars[name] = v.toLowerCase())
    return FALLBACK[name]
  }
  const isDark = () => toLab(base('ground'))[0] < 0.55
  const SKIN = ['#f6d3b8', '#e8b48f', '#cf9468', '#a56a45', '#7a4a32', '#573325']
  const NAMED = {
    ground: () => base('ground'),
    ink: () => base('ink'),
    accent: () => base('accent'),
    second: () => base('second'),
    /** Almost white and almost black, tinted by the ground so they belong to the same light. */
    light: () => blend('#fffaf0', base('ground'), isDark() ? 0.06 : 0.1),
    dark: () => blend('#141624', isDark() ? base('ground') : base('ink'), 0.4),
    wood: () => blend('#a8734a', base('ground'), 0.18),
    metal: () => blend('#a3abb5', base('ground'), 0.2),
    leaf: () => blend('#5f9a62', base('second'), 0.25),
    pants: () => (isDark() ? blend(base('second'), '#dfe3ea', 0.12) : blend(base('ink'), base('second'), 0.25)),
    hair: () => '#4a322f',
    mid: () => blend(base('ground'), base('ink'), 0.3),
  }
  const known = {}
  /** A colour by name, or any #hex, made lighter (up to 100) or darker (down to -100). */
  function c(name, shade = 0) {
    const key = `${name}|${shade}|${vars.ground ? 1 : 0}`
    if (known[key]) return known[key]
    let hex = /^#/.test(name) ? name : /^skin\d/.test(name) ? SKIN[clamp(Number(name.slice(4)) - 1, 0, 5)] : NAMED[name] ? NAMED[name]() : name
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex
    if (shade) {
      const [L, a, b] = toLab(hex)
      if (shade > 0) hex = toHex([L + (0.985 - L) * (shade / 100), a * (1 - shade / 160), b * (1 - shade / 160)])
      // Shade leans a little to blue, as it does in daylight.
      else hex = toHex([L * (1 + shade / 100), a * (1 + shade / 260), b * (1 + shade / 260) + (shade / 100) * 0.03])
    }
    return (known[key] = hex)
  }
  /**
   * Quiet steps of the ground for walls, floors and furniture in the background. Minus steps stand out from it, plus
   * steps are lit. They stay on the captions' side: light grounds stay light, dark ones dark.
   */
  function wall(n, out) {
    const [L, a, b] = toLab(base('ground'))
    if (isDark()) return toHex(out ? (n > 0 ? [L + n * 0.007, a * 1.15, b * 1.15] : [L * (1 + n / 125), a * 1.1, b * 1.1]) : [L + abs(n) * (n < 0 ? 0.0046 : 0.0056), a * (1 + abs(n) / 90), b * (1 + abs(n) / 90)])
    const l = n > 0 ? L + (0.985 - L) * min(1, n / 60) : L - abs(n) * 0.0062
    const k = n > 0 ? 1 - min(0.6, n / 100) : 1 + abs(n) / 70
    return toHex([l, a * k, b * k])
  }
  /** The same outdoors, where the land gets darker towards us, also at night. */
  const land = n => wall(n, true)

  // ---------------------------------------------------------------- shapes (path text, absolute M L C Z)

  const P2 = (x, y) => `${n1(x)} ${n1(y)}`
  function box(x, y, w, h, r = 0) {
    const [a, b, d, e] = (Array.isArray(r) ? r : [r, r, r, r]).map(v => min(v, abs(w) / 2, abs(h) / 2))
    const k = 0.4477
    return (
      `M${P2(x + a, y)}L${P2(x + w - b, y)}C${P2(x + w - b * k, y)} ${P2(x + w, y + b * k)} ${P2(x + w, y + b)}L${P2(x + w, y + h - d)}C${P2(x + w, y + h - d * k)} ${P2(x + w - d * k, y + h)} ${P2(x + w - d, y + h)}` +
      `L${P2(x + e, y + h)}C${P2(x + e * k, y + h)} ${P2(x, y + h - e * k)} ${P2(x, y + h - e)}L${P2(x, y + a)}C${P2(x, y + a * k)} ${P2(x + a * k, y)} ${P2(x + a, y)}Z`
    )
  }
  function oval(x, y, rx, ry = rx) {
    const k = 0.5523
    return `M${P2(x, y - ry)}C${P2(x + rx * k, y - ry)} ${P2(x + rx, y - ry * k)} ${P2(x + rx, y)}C${P2(x + rx, y + ry * k)} ${P2(x + rx * k, y + ry)} ${P2(x, y + ry)}C${P2(x - rx * k, y + ry)} ${P2(x - rx, y + ry * k)} ${P2(x - rx, y)}C${P2(x - rx, y - ry * k)} ${P2(x - rx * k, y - ry)} ${P2(x, y - ry)}Z`
  }
  /** A smooth shape through points. { open: true } leaves it open, for lines. */
  function blob(points, o = {}) {
    const n = points.length
    const at = k => (o.open ? points[clamp(k, 0, n - 1)] : points[(k + n) % n])
    const q = (o.tension ?? 1) / 6
    let d = `M${P2(...points[0])}`
    for (let k = 0; k < (o.open ? n - 1 : n); k++) {
      const [a, b, e, f] = [at(k - 1), at(k), at(k + 1), at(k + 2)]
      d += `C${P2(b[0] + (e[0] - a[0]) * q, b[1] + (e[1] - a[1]) * q)} ${P2(e[0] - (f[0] - b[0]) * q, e[1] - (f[1] - b[1]) * q)} ${P2(...e)}`
    }
    return d + (o.open ? '' : 'Z')
  }
  /** Straight sides with rounded corners. */
  function poly(points, r = 0) {
    const n = points.length
    if (!r) return `M${points.map(p => P2(...p)).join('L')}Z`
    let d = ''
    points.forEach((p, k) => {
      const a = points[(k + n - 1) % n]
      const b = points[(k + 1) % n]
      const la = hypot(a[0] - p[0], a[1] - p[1]) || 1
      const lb = hypot(b[0] - p[0], b[1] - p[1]) || 1
      const ra = min(r, la / 2)
      const rb = min(r, lb / 2)
      const s = [p[0] + ((a[0] - p[0]) * ra) / la, p[1] + ((a[1] - p[1]) * ra) / la]
      const e = [p[0] + ((b[0] - p[0]) * rb) / lb, p[1] + ((b[1] - p[1]) * rb) / lb]
      d += `${k ? 'L' : 'M'}${P2(...s)}C${P2(lerp(s[0], p[0], 0.6), lerp(s[1], p[1], 0.6))} ${P2(lerp(e[0], p[0], 0.6), lerp(e[1], p[1], 0.6))} ${P2(...e)}`
    })
    return d + 'Z'
  }
  /** Points along a bent line, with its corners rounded off. widths go with the points given. */
  function spread(points, widths, corner = 46, per = 5) {
    const out = []
    const w = k => (Array.isArray(widths) ? widths[min(k, widths.length - 1)] : widths) / 2
    points.forEach((p, k) => {
      const a = points[k - 1]
      const b = points[k + 1]
      if (!a || !b) return out.push([p[0], p[1], w(k)])
      const la = hypot(a[0] - p[0], a[1] - p[1]) || 1
      const lb = hypot(b[0] - p[0], b[1] - p[1]) || 1
      const ra = min(corner, la * 0.48)
      const rb = min(corner, lb * 0.48)
      for (let i = 0; i <= per; i++) {
        const t = i / per
        const s = [lerp(p[0], a[0], ra / la), lerp(p[1], a[1], ra / la)]
        const e = [lerp(p[0], b[0], rb / lb), lerp(p[1], b[1], rb / lb)]
        const u = 1 - t
        const wide = t < 0.5 ? lerp(lerp(w(k), w(k - 1), ra / la), w(k), t * 2) : lerp(w(k), lerp(w(k), w(k + 1), rb / lb), t * 2 - 1)
        out.push([u * u * s[0] + 2 * u * t * p[0] + t * t * e[0], u * u * s[1] + 2 * u * t * p[1] + t * t * e[1], wide])
      }
    })
    return out
  }
  /** The outline of a soft tube along points: arms, legs, fingers, cables. side: 1 or -1 gives only that half, for shade. */
  function limb(points, widths, o = {}) {
    const s = spread(points, widths, o.corner, o.per)
    const left = []
    const right = []
    s.forEach((p, k) => {
      const a = s[max(0, k - 1)]
      const b = s[min(s.length - 1, k + 1)]
      const l = hypot(b[0] - a[0], b[1] - a[1]) || 1
      const nx = -(b[1] - a[1]) / l
      const ny = (b[0] - a[0]) / l
      // The shaded half runs from a little past the middle to the edge.
      const [a1, b1] = o.side ? (o.side > 0 ? [1, -0.12] : [-0.12, 1]) : [1, 1]
      left.push([p[0] + nx * p[2] * a1, p[1] + ny * p[2] * a1])
      right.unshift([p[0] - nx * p[2] * b1, p[1] - ny * p[2] * b1])
    })
    const cap = (from, to) => {
      if (o.flat || o.side) return `L${P2(...to)}`
      const dx = (to[0] - from[0]) / 2
      const dy = (to[1] - from[1]) / 2
      const k = 1.3
      const ox = -dy * k * (o.cap ?? 1)
      const oy = dx * k * (o.cap ?? 1)
      return `C${P2(from[0] + ox, from[1] + oy)} ${P2(to[0] + ox, to[1] + oy)} ${P2(...to)}`
    }
    const run = pts => blob(pts, { open: true }).replace(/^M[^C]*/, '')
    return `M${P2(...left[0])}${run(left)}${cap(left[left.length - 1], right[0])}${run(right)}${cap(right[right.length - 1], left[0])}Z`
  }

  /** Reads any path text into cubic pieces, so it can be measured, cut and turned into another shape. */
  const parsed = new Map()
  function pieces(d) {
    if (parsed.has(d)) return parsed.get(d)
    const subs = []
    const tokens = String(d).match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) || []
    let i = 0
    let cmd = ''
    let [x, y, sx, sy, px, py] = [0, 0, 0, 0, 0, 0]
    let cur = null
    const num = () => Number(tokens[i++])
    const to = (a, b, e, f, g, h) => {
      if (!cur) subs.push((cur = []))
      cur.push([x, y, a, b, e, f, g, h])
      px = e
      py = f
      x = g
      y = h
    }
    const straight = (g, h) => to(lerp(x, g, 1 / 3), lerp(y, h, 1 / 3), lerp(x, g, 2 / 3), lerp(y, h, 2 / 3), g, h)
    while (i < tokens.length) {
      if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++]
      const C = cmd.toUpperCase()
      const rel = cmd !== C
      const [ox, oy] = rel ? [x, y] : [0, 0]
      if (C === 'Z') {
        if (cur && hypot(x - sx, y - sy) > 0.5) straight(sx, sy)
        x = sx
        y = sy
        cur = null
        if (i < tokens.length && !/[a-zA-Z]/.test(tokens[i])) i++
      } else if (C === 'M') {
        x = sx = ox + num()
        y = sy = oy + num()
        cur = null
        cmd = rel ? 'l' : 'L'
      } else if (C === 'L') straight(ox + num(), oy + num())
      else if (C === 'H') straight(ox + num(), y)
      else if (C === 'V') straight(x, oy + num())
      else if (C === 'C') to(ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num())
      else if (C === 'S') to(2 * x - px, 2 * y - py, ox + num(), oy + num(), ox + num(), oy + num())
      else if (C === 'Q') {
        const [qx, qy, g, h] = [ox + num(), oy + num(), ox + num(), oy + num()]
        to(lerp(x, qx, 2 / 3), lerp(y, qy, 2 / 3), lerp(g, qx, 2 / 3), lerp(h, qy, 2 / 3), g, h)
      } else if (C === 'A') {
        let [rx, ry, , large, sweep, g, h] = [num(), num(), num(), num(), num(), ox + num(), oy + num()]
        const dx = (x - g) / 2
        const dy = (y - h) / 2
        const grow = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry)
        if (grow > 1) [rx, ry] = [rx * Math.sqrt(grow), ry * Math.sqrt(grow)]
        const q = (large === sweep ? -1 : 1) * Math.sqrt(max(0, (rx * rx * ry * ry - rx * rx * dy * dy - ry * ry * dx * dx) / (rx * rx * dy * dy + ry * ry * dx * dx || 1)))
        const cx = (q * rx * dy) / ry + (x + g) / 2
        const cy = (-q * ry * dx) / rx + (y + h) / 2
        const a0 = Math.atan2((y - cy) / ry, (x - cx) / rx)
        let da = Math.atan2((h - cy) / ry, (g - cx) / rx) - a0
        if (sweep && da < 0) da += 2 * PI
        if (!sweep && da > 0) da -= 2 * PI
        const steps = max(1, Math.ceil(abs(da) / (PI / 2)))
        for (let k = 0; k < steps; k++) {
          const [a, b] = [a0 + (da * k) / steps, a0 + (da * (k + 1)) / steps]
          const f = (4 / 3) * Math.tan((b - a) / 4)
          to(cx + rx * (cos(a) - f * sin(a)), cy + ry * (sin(a) + f * cos(a)), cx + rx * (cos(b) + f * sin(b)), cy + ry * (sin(b) - f * cos(b)), cx + rx * cos(b), cy + ry * sin(b))
        }
      } else i++
    }
    if (parsed.size > 4000) parsed.clear()
    parsed.set(d, subs)
    return subs
  }
  const on = (s, t) => {
    const u = 1 - t
    const [a, b, e, f] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
    return [a * s[0] + b * s[2] + e * s[4] + f * s[6], a * s[1] + b * s[3] + e * s[5] + f * s[7]]
  }
  function bounds(d) {
    let [x0, y0, x1, y1] = [1e9, 1e9, -1e9, -1e9]
    for (const sub of pieces(d)) for (const s of sub) for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const [x, y] = on(s, t)
      x0 = min(x0, x)
      y0 = min(y0, y)
      x1 = max(x1, x)
      y1 = max(y1, y)
    }
    return x1 < x0 ? { x: 0, y: 0, w: 1, h: 1 } : { x: x0, y: y0, w: max(1, x1 - x0), h: max(1, y1 - y0) }
  }
  /** Evenly spaced points along the longest outline of a path. */
  function walkPath(d, count, closed) {
    const sub = [...pieces(d)].sort((a, b) => b.length - a.length)[0] || [[0, 0, 0, 0, 0, 0, 0, 0]]
    const fine = []
    sub.forEach((s, k) => {
      for (let i = k ? 1 : 0; i <= 14; i++) fine.push(on(s, i / 14))
    })
    const len = [0]
    for (let k = 1; k < fine.length; k++) len.push(len[k - 1] + hypot(fine[k][0] - fine[k - 1][0], fine[k][1] - fine[k - 1][1]))
    const total = len[len.length - 1]
    const out = []
    let k = 0
    for (let i = 0; i < count; i++) {
      const want = (total * i) / (closed ? count : count - 1)
      while (k < len.length - 2 && len[k + 1] < want) k++
      const t = clamp((want - len[k]) / (len[k + 1] - len[k] || 1))
      out.push([lerp(fine[k][0], fine[k + 1][0], t), lerp(fine[k][1], fine[k + 1][1], t)])
    }
    out.total = total
    return out
  }

  // ---------------------------------------------------------------- material

  let nextId = 0
  let scope = null
  const uid = () => (scope ? `${scope.id}-p${scope.n++}` : `kit-${nextId++}`)
  /** Which side the light comes from while a part is being drawn: 1 is from the left. */
  let lightX = 1
  const BIG = 'M-6000 -6000L6000 -6000L6000 6000L-6000 6000Z'
  const attr = o => Object.entries(o).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => ` ${k}="${typeof v === 'number' ? n1(v * 100) / 100 : v}"`).join('')
  const fillOf = f => (f === undefined ? c('accent') : Array.isArray(f) ? c(...f) : c(f))
  const flat = (d, fill, more = {}) => `<path d="${d}" fill="${fillOf(fill)}"${attr(more)}/>`
  const line = (points, width, color, o = {}) =>
    `<path d="${typeof points === 'string' ? points : o.straight ? `M${points.map(p => P2(...p)).join('L')}` : blob(points, { open: true })}" fill="none" stroke="${fillOf(color)}" stroke-width="${width}" stroke-linecap="${o.cap || 'round'}" stroke-linejoin="round"${attr({ opacity: o.opacity, 'stroke-dasharray': o.dash })}/>`
  const words = (x, y, size, text, color = 'ink', o = {}) =>
    `<text x="${n1(x)}" y="${n1(y)}" font-family="Montserrat" font-size="${size}" font-weight="${o.weight || 700}" text-anchor="${o.anchor || 'middle'}" fill="${fillOf(color)}"${attr({ opacity: o.opacity, 'letter-spacing': o.space })}>${String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`

  /**
   * The material every solid thing is made of: a flat colour, a darker edge away from the light, sprayed shade in the
   * lower corner, and a thin bright edge towards the light. inside: markup drawn on the surface, cut off at its edge.
   */
  function form(d, fill, o = {}) {
    const id = uid()
    const b = bounds(d)
    const size = min(b.w, b.h)
    const edge = o.edge ?? clamp(size * 0.085, 3, 30)
    const rim = o.rim ?? clamp(size * 0.018, 1.6, 6)
    const strength = o.shade ?? 1
    // Pale things take less shade, or they look dusty.
    const pale = toLab(/^#/.test(fillOf(fill)) ? fillOf(fill) : '#808080')[0] > 0.88 ? 0.4 : 1
    const spray = (o.spray ?? 1) * pale * (max(b.w, b.h) > 3 * size ? 0.6 : 1)
    const side = max(b.w, b.h)
    return (
      `<g><clipPath id="${id}"><path d="${d}"/></clipPath>${flat(d, fill)}<g clip-path="url(#${id})">${o.inside || ''}` +
      (strength ? `<path d="${BIG}${d}" fill-rule="evenodd" transform="translate(${n1(-edge * lightX)} ${n1(-edge * 0.8)})" fill="#0e1022" opacity="${n1(1.7 * strength) / 10}"/>` : '') +
      (spray && side > 1500 ? `<image href="${TEX}field.png" x="-150" y="-150" width="1380" height="2208" opacity="${n1(3 * spray * strength) / 10}"/>` : spray ? `<image href="${TEX}shade.png" x="${n1(b.x)}" y="${n1(b.y)}" width="${n1(b.w)}" height="${n1(b.h)}" preserveAspectRatio="xMaxYMax slice"${lightX < 0 ? ` transform="translate(${n1(2 * b.x + b.w)} 0) scale(-1 1)"` : ''} opacity="${n1(3 * spray * strength) / 10}"/>` : '') +
      (rim ? `<path d="${BIG}${d}" fill-rule="evenodd" transform="translate(${n1(rim * lightX)} ${n1(rim)})" fill="#fff6e4" opacity="${o.rimLight ?? (isDark() ? 0.32 : 0.42)}"/>` : '') +
      `</g></g>`
    )
  }
  /** A soft tube along points, in the same material. shade: 0 keeps it flat, for limbs on the far side. */
  function tube(points, widths, fill, o = {}) {
    const d = limb(points, widths, o)
    if (o.shade === 0) return flat(d, fill)
    const w = Array.isArray(widths) ? widths[min(1, widths.length - 1)] : widths
    return form(d, fill, { edge: w * 0.24, rim: clamp(w * 0.03, 1.2, 4), spray: o.spray ?? 0.6, shade: o.shade ?? 1, rimLight: 0.3, ...(o.rim === undefined ? {} : { rim: o.rim }) })
  }
  /** A wall, a floor, a hill: big flat areas share one sheet of shade, so the light is the same everywhere. */
  function field(d, fill, o = {}) {
    const id = uid()
    const rim = o.rim ?? 0
    return `<g><clipPath id="${id}"><path d="${d}"/></clipPath>${flat(d, fill)}<g clip-path="url(#${id})">${o.inside || ''}<image href="${TEX}field.png" x="-150" y="-150" width="1380" height="2208" opacity="${n1(1.5 * (o.shade ?? 1)) / 10}"/>${rim ? `<path d="${BIG}${d}" fill-rule="evenodd" transform="translate(${rim} ${rim})" fill="#fff6e4" opacity="${isDark() ? 0.13 : 0.4}"/>` : ''}</g></g>`
  }
  const spot = (x, y, w, h, opacity = 0.5) => `<image href="${TEX}contact.png" x="${n1(x - w / 2)}" y="${n1(y - h / 2)}" width="${n1(w)}" height="${n1(h)}" preserveAspectRatio="none" opacity="${n1(opacity * 10) / 10}"/>`
  /** Light falling across something: a flat bright shape that thins out, never a glow. */
  const ray = (d, opacity = 0.4, color = '#fff3d6') => {
    const id = uid()
    const b = bounds(d)
    return `<g opacity="${n1(opacity * 100) / 100}"><clipPath id="${id}"><path d="${d}"/></clipPath>${flat(d, color, { opacity: 0.45 })}<image clip-path="url(#${id})" href="${TEX}light.png" x="${n1(b.x)}" y="${n1(b.y)}" width="${n1(b.w)}" height="${n1(b.h)}" preserveAspectRatio="xMinYMin slice"/></g>`
  }

  // ---------------------------------------------------------------- parts and their states

  const COMMON = { x: 540, y: 1180, scale: 1, flip: false, turn: 0, lift: 0, show: 1, grow: 1, squash: 0, shadow: 1 }
  const live = new Map()
  const specials = {}

  /** Puts a drawing on its spot. shadow: { w, x, h } in the part's own units, or none. */
  function place_(s, art, shadow) {
    const grow = clamp(s.grow, 0, 1.4)
    if (grow < 0.015 || s.show < 0.01) return ''
    const sx = s.scale * lerp(0.72, 1, min(1, grow)) * (1 + s.squash * 0.5)
    const sy = s.scale * grow * (1 - s.squash)
    const away = clamp(1 - abs(s.lift) / 700, 0.12, 1)
    const under = shadow && s.shadow
      ? `<g transform="translate(0 ${n1((shadow.y || 0) * s.scale)}) scale(${n1(s.scale * grow * 100 * (0.75 + 0.25 * away)) / 100})" opacity="${n1(away * 10) / 10}">${spot((shadow.x || 0) * (s.flip ? -1 : 1) + 14, 4, shadow.w * 1.28, shadow.h || clamp(shadow.w * 0.12, 26, 84), 0.42)}${spot((shadow.x || 0) * (s.flip ? -1 : 1), 0, shadow.w * 1.02, clamp(shadow.w * 0.045, 12, 30), 0.6)}</g>`
      : ''
    return `<g transform="translate(${n1(s.x)} ${n1(s.y)})"${s.show < 1 ? ` opacity="${n1(s.show * 100) / 100}"` : ''}>${under}<g transform="translate(0 ${n1(-s.lift)}) rotate(${n1(s.turn)}) scale(${round(sx * (s.flip ? -1 : 1) * 1000) / 1000} ${round(sy * 1000) / 1000})">${art}</g></g>`
  }

  // These lie over the whole frame. Placed like any other part, they still do.
  const WHOLE = new Set(['rain', 'path', 'place'])
  function render(id, name, draw, s) {
    if (WHOLE.has(name) && s.x === 540 && s.y === 1180) s = { ...s, x: 0, y: 0 }
    const [was, wasLight] = [scope, lightX]
    scope = { id, n: 0 }
    lightX = s.flip ? -1 : 1
    try {
      const made = draw(s)
      return typeof made === 'string' ? place_(s, made) : place_(s, made.art, made.shadow)
    } finally {
      scope = was
      lightX = wasLight
    }
  }

  /**
   * Makes a part: defaults are its settings, draw(settings) returns SVG text around 0,0, the middle of its foot.
   * Return { art, shadow: { w } } to give it a shadow on the floor.
   */
  Kit.part = function (name, defaults, draw) {
    const all = { ...COMMON, ...defaults }
    const part = function (o = {}) {
      const id = o.id || uid()
      const s = { ...all }
      for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && !(typeof v === 'number' && !isFinite(v))) s[k] = v
      s.id = id
      if (o.id) live.set(id, { name, draw, start: s, keys: [], tween: null, end: 0 })
      return `<g id="${id}">${render(id, name, draw, s)}</g>`
    }
    part.defaults = all
    return part
  }

  /** The same in one go, for a scene or the set: Set_.scales = o => Kit.make(o, { coins: 1 }, s => …). */
  Kit.make = (o, defaults, draw) => Kit.part('made', defaults, draw)(o)

  const isColor = v => typeof v === 'string' && (/^#[0-9a-f]{6}$/i.test(v) || NAMED[v] || /^skin\d$/.test(v))
  function mix(name, key, a, b, t) {
    if (t <= 0) return a
    if (t >= 1 && typeof b !== 'object') return b
    if (key === 'shape') return { from: a, to: b, t }
    const known = specials[`${name}.${key}`]
    if (known) return mix('', '', known(a), known(b), t)
    if (typeof a === 'number' && typeof b === 'number') return lerp(a, b, t)
    // Colours change over in the middle: half orange and half blue is mud.
    if (isColor(a) && isColor(b)) return blend(c(a), c(b), clamp((t - 0.32) / 0.36))
    if (Array.isArray(a) && Array.isArray(b)) return b.map((v, k) => mix('', '', a[k] ?? v, v, t))
    if (a && b && typeof a === 'object' && typeof b === 'object') return Object.fromEntries(Object.keys({ ...a, ...b }).map(k => [k, mix('', '', a[k] ?? b[k], b[k] ?? a[k], t)]))
    return t < 0.5 ? a : b
  }
  function stateAt(L, time) {
    const s = { ...L.start }
    for (const k of L.keys) {
      if (time < k.at) continue
      const p = k.ease(k.duration ? clamp((time - k.at) / k.duration) : 1)
      for (const [key, v] of Object.entries(k.set)) s[key] = mix(L.name, key, s[key], v, p)
    }
    return s
  }

  /** Changes only what is different, so textures stay loaded from one frame to the next. */
  function patch(now, next) {
    const a = [...now.childNodes]
    const b = [...next.childNodes]
    b.forEach((want, k) => {
      const have = a[k]
      if (!have) return now.appendChild(want)
      if (have.nodeName !== want.nodeName) return now.replaceChild(want, have)
      if (have.nodeType === 3) {
        if (have.data !== want.data) have.data = want.data
        return
      }
      for (const t of [...have.attributes]) if (!want.hasAttribute(t.name)) have.removeAttribute(t.name)
      for (const t of want.attributes) if (have.getAttribute(t.name) !== t.value) have.setAttribute(t.name, t.value)
      patch(have, want)
    })
    for (let k = b.length; k < a.length; k++) a[k].remove()
  }
  function paint(el, markup) {
    if (el.__kit === markup) return
    el.__kit = markup
    const next = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    next.innerHTML = markup
    patch(el, next)
  }

  // A tween that asks for the picture of its own time. It gives the same frame in any order.
  if (window.gsap) {
    gsap.registerPlugin({
      name: 'kitRun',
      rawVars: 1,
      init(target, value) {
        this.run = value
        return true
      },
      render(ratio, data) {
        data.run(ratio)
      },
    })
  }
  const NOT_STATE = new Set(['at', 'duration', 'ease'])
  /**
   * Moves a part to new settings: Kit.go(tl, "scene1-door", { at: said("open"), open: 1, duration: 0.9 }).
   * Any setting can be moved: place, size, pose, mood, colour, level, time, shape.
   */
  Kit.go = function (tl, id, ...steps) {
    const L = live.get(String(id).replace(/^#/, ''))
    if (!L) throw new Error(`Kit.go: draw a part with the id "${id}" first.`)
    const el = document.getElementById(L.start.id)
    if (!el) throw new Error(`Kit.go: "${id}" is not in the picture yet. Put it in with Kit.show first.`)
    for (const step of steps.flat()) {
      const set = Object.fromEntries(Object.entries(step).filter(([k, v]) => !NOT_STATE.has(k) && v !== undefined))
      const at = max(0, Number(step.at) || 0)
      const duration = step.duration ?? 0.8
      L.keys.push({ at, duration, set, ease: gsap.parseEase(step.ease || 'power2.inOut') })
      L.end = max(L.end, at + duration, 0.05)
    }
    L.keys.sort((a, b) => a.at - b.at)
    // One tween per part, as long as its last step. It has to be the tween itself: tl.to() gives back the timeline.
    if (!L.tween) tl.add((L.tween = gsap.to(el, { kitRun: ratio => paint(el, render(L.start.id, L.name, L.draw, stateAt(L, ratio * L.end + 1e-6))), duration: L.end, ease: 'none' })), 0)
    else L.tween.duration(L.end)
    if (L.keys.some(k => k.at === 0)) paint(el, render(L.start.id, L.name, L.draw, stateAt(L, 0)))
    return Kit
  }

  /** Ways to arrive, each with weight. from: left, right, above, floor, pop. */
  Kit.enter = function (tl, id, o = {}) {
    const L = live.get(String(id).replace(/^#/, ''))
    if (!L) throw new Error(`Kit.enter: draw a part with the id "${id}" first.`)
    const at = max(0, Number(o.at) || 0)
    const end = { ...L.start }
    const from = o.from || 'floor'
    const go = (...k) => Kit.go(tl, id, ...k)
    if (from === 'left' || from === 'right') {
      L.start = { ...end, x: end.x + (from === 'left' ? -1150 : 1150) }
      go({ at, x: end.x, duration: o.duration ?? 0.8, ease: 'power4.out' })
    } else if (from === 'above') {
      const d = o.duration ?? 0.5
      L.start = { ...end, lift: end.lift + end.y + 300 }
      go({ at, lift: end.lift, duration: d, ease: 'power2.in' }, { at: at + d, squash: 0.1, duration: 0.07, ease: 'power1.out' }, { at: at + d + 0.07, squash: end.squash, duration: 0.35, ease: 'back.out(2.4)' })
    } else if (from === 'pop') {
      L.start = { ...end, scale: end.scale * 0.02 }
      go({ at, scale: end.scale, duration: o.duration ?? 0.5, ease: 'back.out(1.6)' })
    } else {
      L.start = { ...end, grow: 0 }
      go({ at, grow: end.grow, duration: o.duration ?? 0.6, ease: 'back.out(1.3)' })
    }
    const el = document.getElementById(L.start.id)
    if (el) paint(el, render(L.start.id, L.name, L.draw, stateAt(L, 0)))
    return Kit
  }

  // ---------------------------------------------------------------- the picture and its camera

  /** Fills the scene's <svg id="scene1-art">: everything given sits under one camera, "scene1-cam". */
  Kit.show = function (id, ...parts) {
    const svg = document.getElementById(`${id}-art`)
    if (!svg) throw new Error(`Kit.show: the scene needs <svg id="${id}-art" width="1080" height="1920" viewBox="0 0 1080 1920"></svg>.`)
    // The captions lie over whatever passes there, so the ground colour comes up softly behind them.
    svg.innerHTML =
      `<defs><linearGradient id="${id}-quiet" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${base('ground')}" stop-opacity="0"/><stop offset="0.3" stop-color="${base('ground')}" stop-opacity="${isDark() ? 0.5 : 0.4}"/><stop offset="1" stop-color="${base('ground')}" stop-opacity="0.55"/></linearGradient></defs>` +
      `<g id="${id}-cam">${parts.flat().join('')}</g><g id="${id}-over"></g><rect y="1230" width="1080" height="690" fill="url(#${id}-quiet)"/>`
  }

  const oldCamera = Kit.camera
  /** The camera of a drawing. x, y is the point in the middle of the frame. Things with data-depth move less or more. */
  Kit.camera = function (tl, selector, keys) {
    const el = document.querySelector(/^[#.[]/.test(selector) ? selector : `#${selector}`)
    if (!el) throw new Error(`Kit.camera: nothing matches ${selector}.`)
    if (!(el instanceof SVGElement)) return oldCamera(tl, selector, keys)
    const all = keys.map(k => ({ at: 0, x: 540, y: 960, zoom: 1, turn: 0, ...k })).sort((a, b) => a.at - b.at)
    const layers = [...el.querySelectorAll('[data-depth]')]
    const end = max(0.05, all[all.length - 1].at)
    const run = ratio => {
      const time = ratio * end
      let v = all[0]
      for (let k = 1; k < all.length; k++) {
        const [a, b] = [all[k - 1], all[k]]
        if (time < a.at) break
        const p = gsap.parseEase(b.ease || 'power2.inOut')(clamp((time - a.at) / max(0.001, b.at - a.at)))
        // Zoom in equal steps, so a dive doesn't rush at its end.
        v = { x: 0, y: 0, zoom: a.zoom * (b.zoom / a.zoom) ** p, turn: lerp(a.turn, b.turn, p) }
        const q = abs(b.zoom - a.zoom) < 0.001 ? p : (1 / a.zoom - 1 / v.zoom) / (1 / a.zoom - 1 / b.zoom)
        v.x = lerp(a.x, b.x, q)
        v.y = lerp(a.y, b.y, q)
      }
      el.setAttribute('transform', `translate(540 960) rotate(${n1(v.turn * 10) / 10}) scale(${round(v.zoom * 1e4) / 1e4}) translate(${n1(-v.x * 10) / 10} ${n1(-v.y * 10) / 10})`)
      for (const l of layers) {
        const depth = Number(l.getAttribute('data-depth'))
        const z = 1 + (v.zoom - 1) * depth
        const r = z / v.zoom
        l.setAttribute('transform', `translate(${n1((v.x - r * lerp(540, v.x, depth)) * 10) / 10} ${n1((v.y - r * lerp(960, v.y, depth)) * 10) / 10}) scale(${round(r * 1e4) / 1e4})`)
      }
    }
    run(0)
    tl.to(el, { kitRun: run, duration: end, ease: 'none' }, 0)
    // Everybody in the picture blinks and breathes, so nobody turns into a cardboard figure.
    const length = ((window.YAP_WORDS || {})[el.id.replace(/-cam$/, '')] || {}).length || end
    for (const g of el.querySelectorAll('g[id]')) {
      const L = live.get(g.id)
      if (!L || L.alive || !/^(person|face|bed)$/.test(L.name)) continue
      L.alive = true
      const r = Kit.random(g.id)
      const steps = [{ at: 0, breath: length / 3.2, duration: length, ease: 'none' }]
      for (let t = 0.7 + r() * 1.6; t < length - 0.3; t += 1.9 + r() * 2.2) steps.push({ at: t, blink: 1, duration: 0.07 }, { at: t + 0.09, blink: 0, duration: 0.1 })
      Kit.go(tl, g.id, steps)
    }
  }

  Object.assign(Kit, { c, form, field, land, flat, tube, line, words, box, oval, blob, poly, limb, ray, spot, bounds, wall })
  Kit._ = { specials, live, uid, walkPath, pieces, rad, lerp, clamp, n1, many, isDark, blend, fillOf, P2, stateAt, paint, spread, light: () => lightX }
})()

// People: one body with real proportions, any pose, any mood. Close-ups of faces and hands.
;(function () {
  const Kit = window.Kit
  const { c, form, flat, tube, line, box, oval, blob, poly, limb, spot } = Kit
  const { specials, rad, lerp, clamp, n1, many, isDark, live } = Kit._
  const { sin, cos, PI, abs, max, min } = Math

  // Angles in degrees. Arms and thighs: 0 hangs down, forward is positive. e and k bend the elbow and the knee.
  const BODY = { lean: 0, bend: 0, head: 0, sA: 8, eA: 12, sB: -6, eB: 10, tA: 4, kA: 5, tB: -6, kB: 3, tip: 0, walk: 0, run: 0 }
  const POSES = {
    stand: {},
    walk: { walk: 1, lean: 3 },
    run: { run: 1, lean: 13, head: -4 },
    sit: { tA: 84, kA: 82, tB: 90, kB: 94, sA: 26, eA: 50, sB: 30, eB: 46, lean: -3 },
    slump: { tA: 82, kA: 78, tB: 88, kB: 90, sA: 34, eA: 16, sB: 40, eB: 14, lean: 16, bend: 44, head: 34 },
    sad: { lean: 4, bend: 24, head: 30, sA: 6, eA: 6, sB: 2, eB: 8 },
    think: { sA: 48, eA: 142, sB: 40, eB: 62, head: 6, tB: -8 },
    phone: { sA: 24, eA: 104, sB: 0, eB: 14, head: 26, bend: 10 },
    reach: { sA: 88, eA: 6, sB: -14, eB: 20, lean: 7, tA: 14, kA: 14, tB: -16, kB: 4 },
    hold: { sA: 26, eA: 72, sB: 30, eB: 70 },
    push: { lean: 24, sA: 84, eA: 6, sB: 92, eB: 6, tA: 30, kA: 40, tB: -34, kB: 6, head: -8 },
    lift: { sA: 188, eA: -8, sB: 168, eB: 6, tA: 14, kA: 12, tB: -16, kB: 6, head: -8 },
    cheer: { sA: 212, eA: -26, sB: 146, eB: 24, head: -12, tA: 6, tB: -10 },
    wave: { sA: 138, eA: 34, head: -4 },
    shrug: { sA: 36, eA: 98, sB: -30, eB: -86, head: 10 },
    hug: { sA: 70, eA: 44, sB: 78, eB: 36, lean: 6, head: 8 },
    facepalm: { sA: 58, eA: 140, head: 24, bend: 16, lean: 4 },
    climb: { lean: 14, tA: 66, kA: 70, tB: -14, kB: 4, sA: -22, eA: 50, sB: 40, eB: 54 },
    drive: { tA: 84, kA: 52, tB: 78, kB: 44, sA: 64, eA: 18, sB: 70, eB: 16, lean: -10 },
    type: { tA: 84, kA: 82, tB: 90, kB: 94, sA: 42, eA: 46, sB: 48, eB: 42, lean: 5, head: 8 },
    kneel: { tA: 82, kA: 84, tB: -2, kB: 88, sA: 24, eA: 40, sB: 20, eB: 40 },
    crouch: { lean: 40, tA: 104, kA: 128, tB: 74, kB: 122, sA: 26, eA: 30, sB: 34, eB: 26, head: -14 },
    jump: { tA: 44, kA: 78, tB: 4, kB: 66, sA: 214, eA: -24, sB: 142, eB: 24, head: -10 },
    chest: { sA: -16, eA: 160, sB: 4, eB: 14, head: 6 },
    flex: { sA: 94, eA: 82, sB: -12, eB: 20, tA: 10, tB: -12, head: -4 },
    lie: { tip: -90, sA: 6, eA: 10, sB: 0, eB: 6, tA: 2, kA: 3, tB: 6, kB: 10 },
  }
  const pose = v => (typeof v === 'string' ? { ...BODY, ...(POSES[v] || {}) } : v && v.lean === undefined ? { ...BODY, ...(POSES[v.from] || {}), ...v } : v)
  specials['person.pose'] = pose

  // brow: height and tilt (inner ends up is worried). eye: how open. mouth: corners up or down, open, width.
  const FACE = { brow: 0, tilt: 0, eye: 1, smile: 0.25, open: 0, wide: 1, lookX: 0.25, lookY: 0, blush: 0, tear: 0 }
  const MOODS = {
    calm: {},
    happy: { smile: 0.9, brow: 0.3, blush: 0.7, wide: 1.15 },
    laugh: { smile: 1, open: 0.95, eye: 0.08, brow: 0.7, blush: 1, wide: 1.3 },
    sad: { smile: -0.7, tilt: 0.9, eye: 0.72, lookY: 0.7, wide: 0.85 },
    cry: { smile: -0.9, tilt: 1, eye: 0.35, tear: 1, wide: 0.95, lookY: 0.5 },
    tired: { smile: -0.35, eye: 0.4, tilt: 0.8, brow: -0.15, lookY: 0.4, wide: 0.9 },
    worried: { smile: -0.4, tilt: 0.8, brow: 0.5, eye: 1.05, wide: 0.8 },
    angry: { smile: -0.6, tilt: -1, brow: -0.6, eye: 0.7, wide: 0.95 },
    surprised: { smile: 0, open: 0.8, eye: 1.25, brow: 1.2, wide: 0.6 },
    awkward: { smile: 0.1, open: 0.35, eye: 1.1, brow: 0.8, tilt: 0.6, wide: 1.25, blush: 1, lookX: -0.8 },
    proud: { smile: 0.7, eye: 0.55, brow: 0.5, wide: 1.05, blush: 0.3 },
    sleep: { eye: 0, smile: 0.2, wide: 0.75 },
    focus: { smile: -0.05, tilt: -0.2, brow: -0.25, eye: 0.75, wide: 0.75, lookY: 0.2 },
  }
  const mood = v => (typeof v === 'string' ? { ...FACE, ...(MOODS[v] || {}) } : { ...FACE, ...v })
  specials['person.mood'] = specials['face.mood'] = specials['bed.mood'] = mood

  const WHO = { skin: 'skin3', hair: 'short', hairColor: 'hair', top: 'accent', pants: 'pants', shoes: 'light', mood: 'calm', blink: 0, breath: 0, flush: 0 }

  /** A head, 0,0 where it sits on the neck, about 165 tall, looking to the right. close: draws whole eyes. */
  function head(s, close, layer) {
    const feel = Array.isArray(s.look) ? { ...mood(s.mood), lookX: s.look[0], lookY: s.look[1] } : mood(s.mood)
    const m = s.blink ? { ...feel, eye: feel.eye * (1 - s.blink) } : feel
    const skin = s.flush ? Kit._.blend(c(s.skin), '#e8506a', 0.62 * s.flush) : c(s.skin)
    const hair = s.hairColor
    const t = 0.55
    const look = [m.lookX * 5, m.lookY * 5]
    const face = blob([[-60, -98], [-50, -140], [-6, -160], [42, -146], [62, -106], [60, -72], [47, -34], [18, -15], [-20, -26], [-50, -58]])
    const back = []
    const front = []
    const style = s.hair
    if (style === 'long') {
      back.push(form(blob([[-66, -110], [-40, -168], [16, -180], [64, -148], [70, -92], [58, -40], [44, 22], [-8, 52], [-70, 44], [-88, -10], [-80, -60]]), [hair, -14], { rim: 0 }))
      front.push(form(blob([[-64, -58], [-78, -108], [-54, -162], [0, -184], [52, -168], [72, -122], [66, -96], [44, -134], [6, -142], [-28, -122], [-44, -84], [-50, -40], [-58, 6], [-76, 10]]), hair))
    } else if (style === 'bun') {
      back.push(form(oval(-56, -176, 36, 34), hair))
      front.push(form(blob([[-58, -70], [-74, -112], [-52, -162], [2, -180], [50, -162], [68, -118], [50, -136], [8, -146], [-26, -128], [-44, -96]]), hair))
    } else if (style === 'curly') {
      back.push(form(blob([[-70, -60], [-98, -92], [-92, -140], [-64, -180], [-14, -204], [40, -196], [78, -160], [84, -116], [60, -90], [0, -90]]), [hair, -12], { rim: 0 }))
      front.push(form(blob([[-58, -66], [-82, -84], [-78, -118], [-86, -146], [-56, -160], [-44, -188], [-10, -184], [16, -198], [40, -178], [68, -168], [66, -138], [80, -116], [56, -116], [40, -134], [18, -128], [-4, -138], [-22, -122], [-40, -116], [-42, -90]]), hair, { rim: 0 }))
    } else if (style === 'cap') {
      front.push(form(blob([[-62, -72], [-70, -104], [-50, -100], [-46, -78]]), hair, { rim: 0 }))
      front.push(form(blob([[-68, -108], [-56, -160], [-4, -184], [46, -164], [64, -122], [0, -112]]), s.top) + form(blob([[40, -126], [88, -124], [112, -112], [96, -106], [44, -108]]), [s.top, -16]))
    } else if (style === 'scarf') {
      back.push(form(blob([[-66, -110], [-44, -170], [10, -184], [62, -158], [78, -104], [64, -40], [70, 24], [0, 48], [-78, 36], [-80, -40]]), [s.top, -12]))
    } else if (style !== 'bald') {
      front.push(form(blob([[-50, -56], [-66, -84], [-72, -122], [-52, -164], [-8, -186], [44, -180], [70, -150], [66, -116], [50, -136], [16, -140], [-18, -132], [-36, -112], [-42, -82]]), hair))
    }
    if (layer === 'behind') return back.join('')
    const scarf = style === 'scarf' ? flat(blob([[-66, -110], [-44, -170], [10, -184], [62, -158], [78, -104], [66, -40], [58, -6], [14, 10], [-46, -6], [-74, -40]]) + blob([[-40, -100], [-30, -138], [8, -150], [44, -138], [58, -100], [54, -62], [36, -30], [14, -20], [-14, -32], [-34, -62]]), s.top, { 'fill-rule': 'evenodd' }) + line([[-60, -20], [0, 14], [66, -14]], 5, [s.top, -20]) : ''
    const eyeX = [t * 27 - 24, t * 27 + 23]
    const eyes = eyeX
      .map((x, k) => {
        const h = 9.5 * clamp(m.eye, 0, 1.3)
        const inner = k ? -1 : 1
        const by = -118 - m.brow * 9 + (close ? -4 : 0)
        const brow = line([[x - 13, by + (inner > 0 ? m.tilt * 6 : -m.tilt * 7)], [x, by - 4], [x + 13, by + (inner > 0 ? -m.tilt * 7 : m.tilt * 6)]], close ? 6.5 : 7, [style === 'bald' ? 'hair' : hair, -10])
        if (m.eye < 0.16) return brow + line([[x - 10, -90 + (m.open > 0.5 ? 2 : -2)], [x, -90 + (m.open > 0.5 ? -6 : 4)], [x + 10, -90 + (m.open > 0.5 ? 2 : -2)]], close ? 4.5 : 5.5, '#2a1f2b')
        if (!close) return brow + flat(oval(x + look[0] * 0.8, -91 + look[1] * 0.7, 6.4, max(1.5, h * 0.95)), '#2a1f2b')
        const id = Kit._.uid()
        const droop = m.tilt * 5 * inner
        const white = blob([[x - 15, -90 + max(0, droop)], [x - 5, -90 - h + droop * 0.6], [x + 8, -90 - h * 0.92 - droop * 0.6], [x + 15, -89 + max(0, -droop)], [x + 4, -90 + h * 0.82], [x - 8, -90 + h * 0.72]])
        return (
          brow +
          `<clipPath id="${id}"><path d="${white}"/></clipPath>${flat(white, '#fffaf2')}<g clip-path="url(#${id})">${flat(oval(x + look[0], -90 + look[1] * 0.8, 8.6, 9.4), '#5a3a2c')}${flat(oval(x + look[0], -90 + look[1] * 0.8, 4.6, 5.2), '#1d1420')}${flat(oval(x + look[0] - 3, -94 + look[1] * 0.8, 2.3), '#ffffff')}${flat(oval(x, -90 - h - 3, 20, 6), '#0e1022', { opacity: 0.16 })}</g>` +
          line([[x - 16, -89 + max(0, droop)], [x - 6, -91 - h + droop * 0.6], [x + 8, -91 - h * 0.92 - droop * 0.6], [x + 17, -88 + max(0, -droop)]], 4.2, '#2a1f2b') +
          (m.eye < 0.6 ? line([[x - 10, -76], [x + 1, -73], [x + 11, -76]], 3, [skin, -22]) : '')
        )
      })
      .join('')
    const mx = t * 34
    const w = 17 * m.wide
    const my = -46
    const curve = m.smile * 9
    const mouth =
      m.open > 0.08
        ? (() => {
            const h = 20 * m.open
            const d = blob([[mx - w, my - curve * 0.5], [mx, my - 2 + curve * 0.12], [mx + w, my - curve * 0.5], [mx + w * 0.62, my + h * 0.72], [mx, my + h], [mx - w * 0.62, my + h * 0.72]])
            const id = Kit._.uid()
            return `<clipPath id="${id}"><path d="${d}"/></clipPath>${flat(d, '#5a1f2c')}<g clip-path="url(#${id})">${m.wide > 0.8 ? flat(box(mx - w, my - 8, w * 2, 11), '#fffaf2') : ''}${flat(oval(mx, my + h + 2, w * 0.7, h * 0.42), '#e0707a')}</g>`
          })()
        : line([[mx - w, my - curve * 0.55], [mx, my + curve * 0.62], [mx + w, my - curve * 0.55]], close ? 5 : 5.5, [skin, -52])
    const blush = m.blush > 0.03 ? flat(oval(-14, -64, 11, 7), '#e8604c', { opacity: 0.32 * m.blush }) + flat(oval(48, -64, 9, 7), '#e8604c', { opacity: 0.32 * m.blush }) : ''
    const tears = m.tear > 0.03 ? flat(blob([[eyeX[0] - 3, -78], [eyeX[0] + 2, -66], [eyeX[0] - 3, -60 + 6 * m.tear], [eyeX[0] - 8, -66]]), '#9ad4ee', { opacity: m.tear }) + flat(blob([[eyeX[1] + 5, -78], [eyeX[1] + 10, -67], [eyeX[1] + 5, -62 + 5 * m.tear], [eyeX[1], -67]]), '#9ad4ee', { opacity: m.tear }) : ''
    const ear = style === 'scarf' || style === 'long' ? '' : form(oval(-42, -80, 12, 18), [skin, -6], { spray: 0 }) + line([[-44, -88], [-38, -80], [-44, -72]], 3.5, [skin, -30])
    const beard = s.beard ? flat(blob([[-46, -74], [-34, -56], [-8, -60], [mx - 6, -61], [mx + 20, -60], [54, -62], [48, -30], [18, -8], [-22, -20]]), hair) + (m.open > 0.08 ? '' : '') : ''
    const nose = line([[t * 46 + 1, -80], [t * 46 + 10, -66], [t * 46 - 1, -62]], close ? 4.6 : 5, [skin, -30])
    return form(face, skin, { spray: 0.5, edge: 13, rim: 2 }) + blush + beard + eyes + nose + mouth + tears + scarf + front.join('') + ear
  }

  const HELD = {
    phone: () => form(box(-17, -58, 36, 74, 9), 'dark', { spray: 0 }) + flat(box(-12, -51, 26, 58, 4), ['accent', 40]),
    book: () => form(box(-34, -66, 74, 92, 5), 'second') + flat(box(-20, -48, 46, 8, 3), 'light', { opacity: 0.7 }),
    mug: () => line([[24, -40], [44, -34], [40, -10], [22, -8]], 8, 'light') + form(box(-22, -54, 50, 60, [4, 4, 14, 14]), 'light'),
bag: () => line([[-46, 62], [-24, 8], [24, 8], [50, 62]], 9, ['wood', -34]) + form(blob([[-96, 60], [-70, 44], [74, 44], [100, 60], [108, 104], [92, 142], [-88, 142], [-104, 104]], { tension: 0.8 }), 'wood', { inside: line([[-62, 40], [-62, 146]], 9, ['wood', -26]) + line([[66, 40], [66, 146]], 9, ['wood', -26]) }),
    cup: () => form(poly([[-28, -62], [30, -62], [22, 18], [-20, 18]], 6), 'light') + flat(poly([[-26, -40], [28, -40], [24, -4], [-22, -4]]), 'second') + form(box(-33, -74, 68, 16, 6), 'dark', { spray: 0 }),
    letter: () => form(box(-40, -50, 84, 58, 5), 'light') + line([[-38, -48], [2, -18], [42, -48]], 4, ['light', -24], { straight: true }),
    umbrella: () => line([[2, 20], [2, -330]], 8, 'dark') + form(blob([[-190, -270], [-130, -350], [2, -392], [134, -350], [194, -270], [120, -286], [2, -290], [-116, -286]]), 'accent'),
    flower: () => line([[0, 10], [4, -70]], 6, 'leaf') + form(blob([[4, -110], [24, -96], [30, -74], [4, -62], [-20, -74], [-16, -96]]), 'accent'),
  }

  /** The whole skeleton in one place, so a hand can be found from outside. */
  function bones(s) {
    const still = pose(s.pose)
    const air = sin((s.breath || 0) * 2 * PI)
    const p = { ...still, bend: still.bend + air * 2.4, head: still.head + air * 1.1 }
    const phase = (s.step || 0) * PI
    let { tA, kA, tB, kB, sA, eA, sB, eB, lean } = p
    const swing = p.walk + p.run
    if (swing > 0.001) {
      const big = 23 * p.walk + 46 * p.run
      const up = 44 * p.walk + 84 * p.run
      tA += sin(phase) * big + p.run * 14
      tB += -sin(phase) * big + p.run * 14
      kA += 6 * swing + up * max(0, cos(phase))
      kB += 6 * swing + up * max(0, -cos(phase))
      sA += -sin(phase) * (22 * p.walk + 48 * p.run)
      sB += sin(phase) * (22 * p.walk + 48 * p.run)
      eA += 10 * p.walk + 74 * p.run
      eB += 10 * p.walk + 74 * p.run
    }
    if (s.holds === 'umbrella') [sA, eA] = [16, 116]
    const leg = (t, k) => {
      const knee = [sin(rad(t)) * 218, cos(rad(t)) * 218]
      const foot = [knee[0] + sin(rad(t - k)) * 212, knee[1] + cos(rad(t - k)) * 212]
      return { knee, foot, bend: k, shin: t - k }
    }
    const A = leg(tA, kA)
    const B = leg(tB, kB)
    const hipY = -max(A.foot[1], B.foot[1], p.tip ? 0 : A.knee[1] - 8) - 40
    const up = [sin(rad(lean)), -cos(rad(lean))]
    const fwd = [-up[1], up[0]]
    const spine = k => [up[0] * 262 * k - fwd[0] * p.bend * 4 * k * (1 - k) + (p.bend * k * k * 0.9), up[1] * 262 * k - fwd[1] * p.bend * 4 * k * (1 - k) + p.bend * k * k * 0.35]
    const neck = spine(1)
    const arm = (at, a, e) => {
      const el = [at[0] + sin(rad(a + lean * 0.4)) * 146, at[1] + cos(rad(a + lean * 0.4)) * 146]
      const h = [el[0] + sin(rad(a + e + lean * 0.4)) * 138, el[1] + cos(rad(a + e + lean * 0.4)) * 138]
      return { from: at, elbow: el, hand: h, bend: e, angle: a + e + lean * 0.4 }
    }
    const sh = spine(0.9)
    return { p, hipY, A, B, spine, neck, fwd, up, armA: arm([sh[0] - fwd[0] * 20, sh[1] - fwd[1] * 20 + 6], sA, eA), armB: arm([sh[0] + fwd[0] * 34, sh[1] + fwd[1] * 34 + 6], sB, eB) }
  }

  Kit.person = Kit.part('person', { ...WHO, beard: null, pose: 'stand', step: 0, holds: '', sleeves: 'long', empty: false, look: null }, s => {
    const b = bones(s)
    const { p } = b
    const sleeve = s.sleeves === 'short'
    const tall = 0
    const shoe = (foot, shin, dark) => {
      const low = foot[1] + b.hipY + 40 > -26
      const a = p.tip ? -shin * 0.2 - 4 : low ? 0 : clamp(-shin * 0.85, -20, 72)
      const art = form(blob([[-26, 14], [-22, -14], [10, -20], [28, 0], [58, 12], [66, 32], [58, 38], [-22, 38], [-29, 30]]), dark ? [s.shoes, -22] : s.shoes, { spray: 0.5 }) + flat(box(-28, 31, 94, 9, 4), dark ? [s.shoes, -46] : [s.shoes, -34])
      return `<g transform="translate(${n1(foot[0])} ${n1(foot[1])}) rotate(${n1(a)})">${art}</g>`
    }
    const leg = (L, far) => {
      const x = far ? 12 : -8
      const pts = [[x, -6], [x * 0.5 + L.knee[0], L.knee[1]], [L.foot[0], L.foot[1] + 6]]
      const [color, o] = [far ? [s.pants, -20] : s.pants, { cap: 0.35, corner: 60, shade: far ? 0 : 1 }]
      // A knee bent hard is two pieces, or the inside of the bend folds over itself.
      if (abs(L.bend) > 104) return shoe(L.foot, L.shin, far) + tube([pts[1], pts[2]], [70, 46], color, { ...o, cap: 0.9 }) + tube([pts[0], pts[1]], [92, 72], color, { ...o, cap: 0.9 })
      return shoe(L.foot, L.shin, far) + tube(pts, [92, 66, 46], color, o)
    }
    const arm = (A, far) => {
      const wide = far ? [50, 42, 34] : [56, 46, 36]
      const hand = `<g transform="translate(${n1(A.hand[0])} ${n1(A.hand[1])}) rotate(${n1(-A.angle)})">${flat(blob([[-15, -8], [12, -12], [19, 12], [12, 36], [-6, 42], [-18, 22]]), far ? [s.skin, -16] : s.skin)}${tube([[10, 0], [24, 16], [20, 30]], [15, 13, 11], far ? [s.skin, -16] : s.skin, { corner: 10 })}</g>`
      const color = far ? [s.top, -22] : s.top
      const from = sleeve ? [lerp(A.from[0], A.elbow[0], 0.4), lerp(A.from[1], A.elbow[1], 0.4)] : A.from
      const sharp = abs(A.bend) > 96
      const skinOr = sleeve ? (far ? [s.skin, -16] : s.skin) : color
      const whole = sharp ? tube([from, A.elbow], [wide[0], wide[1]], skinOr, { cap: 0.9, shade: far ? 0 : 1 }) + tube([A.elbow, A.hand], [wide[1], wide[2]], skinOr, { cap: 0.9, shade: far ? 0 : 1 }) : tube([from, A.elbow, A.hand], wide, sleeve ? (far ? [s.skin, -16] : s.skin) : color, { corner: 50, cap: sleeve ? 0.2 : 0.8, shade: far ? 0 : 1 })
      const short = sleeve ? tube([A.from, [lerp(A.from[0], A.elbow[0], 0.62), lerp(A.from[1], A.elbow[1], 0.62)]], [wide[0] + 6, wide[1] + 14], color, { cap: 0.8, shade: far ? 0 : 1 }) : ''
      const held = !far && s.holds && HELD[s.holds] ? `<g transform="translate(${n1(A.hand[0])} ${n1(A.hand[1])}) rotate(${s.holds === 'umbrella' || s.holds === 'bag' ? 0 : n1(clamp(-A.angle + 90, -30, 30))}) translate(6 -8)">${HELD[s.holds]()}</g>` : ''
      return far ? hand + whole + short : held && s.holds !== 'bag' ? whole + short + held + hand : held + whole + short + hand
    }
    const st = [0, 0.25, 0.5, 0.75, 0.92, 1.0].map(k => b.spine(k))
    const torso = limb([[st[0][0], st[0][1] + 34], ...st.slice(0, 5), st[5]], [112, 106, 98, 112, 124, 104, 56], { corner: 40, cap: 0.3 })
    const neckAt = b.neck
    const tilt = p.head + p.lean * 0.4 + p.bend * 0.25
    const neck = tube([[neckAt[0] - b.up[0] * 26, neckAt[1] - b.up[1] * 26], [neckAt[0] + sin(rad(tilt)) * 34, neckAt[1] - cos(rad(tilt)) * 34]], [60, 54], [s.skin, -14], { cap: 0.2, spray: 0 })
    const headAt = `translate(${n1(neckAt[0] - sin(rad(tilt)) * 4)} ${n1(neckAt[1] + cos(rad(tilt)) * 4)}) rotate(${n1(tilt)})`
    const top = `<g transform="${headAt}">${head(s)}</g>`
    const behind = `<g transform="${headAt}">${head(s, false, 'behind')}</g>`
    const collar = s.sleeves === 'hood' ? form(blob([[neckAt[0] - 66, neckAt[1] + 16], [neckAt[0] - 40, neckAt[1] - 26], [neckAt[0] + 20, neckAt[1] - 6], [neckAt[0] + 34, neckAt[1] + 30], [neckAt[0] - 20, neckAt[1] + 40]]), [s.top, -10]) : ''
    const body = form(torso, s.top, { edge: 20, inside: line([[st[0][0] - 60, st[0][1] + 22], [st[0][0], st[0][1] + 30], [st[0][0] + 60, st[0][1] + 22]], 9, [s.top, -16]) })
    if (s.empty) {
      // Nobody there: only the outline of somebody.
      const leg2 = L => limb([[0, -6], L.knee, [L.foot[0], L.foot[1] + 34], [L.foot[0] + 46, L.foot[1] + 34]], [92, 66, 46, 34], { corner: 40 })
      const all = [limb([b.armB.from, b.armB.elbow, b.armB.hand], [50, 42, 36]), leg2(b.B), leg2(b.A), torso, limb([neckAt, [neckAt[0], neckAt[1] - 40]], [56, 52]), limb([b.armA.from, b.armA.elbow, b.armA.hand], [54, 46, 38])]
      const headD = `<g transform="${headAt}">`
      const paint = (fill, more) => all.map(d => flat(d, fill, more)).join('') + `${headD}${flat(oval(2, -92, 66, 76), fill, more)}</g>`
      return { art: `<g transform="translate(0 ${n1(b.hipY)})">${paint(s.top, { stroke: c(s.top), 'stroke-width': 18, 'stroke-linejoin': 'round' })}${paint(Kit.wall(isDark() ? -10 : 8))}</g>`, shadow: null }
    }
    const both = s.holds === 'barbell' ? `<g transform="translate(${n1((b.armA.hand[0] + b.armB.hand[0]) / 2)} ${n1((b.armA.hand[1] + b.armB.hand[1]) / 2)})">${Kit.barbell({ x: 0, y: 130, shadow: 0 })}</g>` : ''
    const art = `<g transform="rotate(${n1(p.tip)}) translate(${n1((p.tip / -90) * 0)} ${n1(lerp(b.hipY, 0, abs(p.tip) / 90))})">${p.tip ? `<g transform="translate(${n1((p.tip / -90) * 62)} ${n1((p.tip / -90) * -20)})">` : ''}${behind}${both}${arm(b.armB, true)}${leg(b.B, true)}${leg(b.A, false)}${b.armA.angle > 120 && p.sA > 115 ? arm(b.armA, false) : ''}${neck}${body}${collar}${top}${b.armA.angle > 120 && p.sA > 115 ? '' : arm(b.armA, false)}${p.tip ? '</g>' : ''}</g>`
    const reach = [b.A.foot[0], b.B.foot[0], b.A.knee[0] * 0.4]
    const [x0, x1] = [min(...reach) - 34, max(...reach) + 74]
    return { art, shadow: p.tip ? { w: 820, x: 40 } : { w: x1 - x0 + 40, x: (x0 + x1) / 2 - 6 }, tall }
  })
  /** One step carries a person this far, so feet don't slide. */
  const STRIDE = { walk: 330, run: 620 }
  /** Walks (or runs) from where the part stands to x. The legs follow the distance. */
  Kit.walk = function (tl, id, o) {
    const L = live.get(String(id).replace(/^#/, ''))
    if (!L) throw new Error(`Kit.walk: draw a person with the id "${id}" first.`)
    const how = o.run ? 'run' : 'walk'
    const now = Kit._.stateAt(L, Number(o.at) || 0)
    const steps = abs(o.x - now.x) / (STRIDE[how] * now.scale)
    const duration = o.duration ?? max(0.6, steps * (o.run ? 0.3 : 0.52))
    const at = max(0, Number(o.at) || 0)
    const going = { at, x: o.x, step: (now.step || 0) + steps, duration, ease: 'none' }
    if (o.flip !== false && abs(o.x - now.x) > 1) Kit.go(tl, id, { at, flip: o.x < now.x, duration: 0 })
    Kit.go(tl, id, { at: max(0, at - 0.12), pose: how, duration: 0.24 }, going)
    if (o.then !== null) Kit.go(tl, id, { at: at + duration - 0.1, pose: o.then || 'stand', duration: 0.35 })
    return at + duration
  }

  /** Head and shoulders, for close shots. 640 wide, 760 tall. */
  Kit.face = Kit.part('face', { ...WHO, sleeves: 'long', beard: null, look: null, tilt: 0, ledge: true, body: 0 }, s => {
    const m = mood(s.mood)
    const at = Array.isArray(s.look) ? { ...m, lookX: s.look[0], lookY: s.look[1] } : m
    // body: how much further down he goes on, for a picture without a table edge.
    const shoulders = blob([...(s.body ? [[-344, 20 + s.body]] : []), [-334, 20], [-318, -110], [-226, -186], [-96, -226], [0, -232], [96, -226], [226, -186], [318, -110], [334, 20], ...(s.body ? [[344, 20 + s.body]] : []), [0, 30 + s.body]])
    const neckline = blob([[-92, -240], [0, -150], [92, -240], [0, -262]])
    const cover = `<g>${tube([[2, -166], [0, -300]], [164, 150], [s.skin, -14], { cap: 0.5, rim: 0 })}</g>`
    const collar = s.sleeves === 'hood' ? form(blob([[-150, -160], [-120, -262], [-40, -230], [0, -150], [60, -226], [128, -258], [150, -160], [0, -96]]), [s.top, -8]) : form(blob([[-104, -238], [-60, -176], [0, -150], [60, -176], [104, -238], [120, -214], [70, -140], [0, -112], [-70, -140], [-120, -214]]), [s.top, -14], { spray: 0.4 })
    const at3 = `translate(-6 -236) rotate(${n1(s.tilt)}) scale(2.95)`
    const air = sin(s.breath * 2 * PI) * 3
    return `<g transform="translate(0 ${n1(air)})"><g transform="${at3}">${head(s, true, 'behind')}</g>${form(shoulders, s.top, { edge: 34, inside: '' })}${flat(neckline, [s.skin, -14])}${cover}${collar}<g transform="${at3}">${head({ ...s, mood: at }, true)}</g></g>${s.ledge ? spot(20, -8, 900, 60, 0.5) + flat(box(-1600, 30, 3200, 2200), Kit._.blend(Kit.wall(-14), c('wood'), 0.28)) + form(box(-1600, -14, 3200, 50, 6), Kit._.blend(Kit.wall(-14), c('wood'), 0.6), { edge: 10, spray: 0 }) : ''}`
  })

  /** Hands, close. 0,0 is the point that touches: the fingertip, the grip, the palm. The arm runs out of the picture. */
  const HANDS = {
    // Points to the right with one finger.
    point: (f, p, sl) =>
      f([[-204, 98], [-120, 122], [-162, 150]], [62, 56, 50], -8) +
      f([[-214, 66], [-104, 92], [-150, 124]], [66, 60, 52], -4) +
      f([[-220, 32], [-92, 58], [-146, 92]], [68, 62, 54]) +
      p([[-400, 82], [-290, 60], [-196, 34]], [132, 150, 92]) +
      sl([[-340, 74], [-900, 170]], 176) +
      f([[-236, 8], [-110, -4], [-22, 14]], [66, 58, 44]) +
      f([[-262, 40], [-196, 66], [-116, 48]], [70, 58, 44], 5),
    // Closes around a bar or a handle that runs left to right through 0,0.
    grip: (f, p, sl) =>
      p([[4, 60], [6, 220], [12, 380]], [196, 158, 142], -8) +
      sl([[8, 300], [50, 1700]], 196) +
      f([[-92, 60], [-20, 66], [64, 50]], [74, 64, 52], -4) +
      [-74, -25, 24, 72].map((x, k) => f([[x, 40 - k * 2], [x - 1, -6 + abs(k - 1.4) * 8], [x, -34 + abs(k - 1.4) * 9]], [48, 52, 50], k % 2 ? 0 : -3)).join(''),
    // Lies open, palm up, ready to give or to take.
    open: (f, p, sl) =>
      f([[-50, 26], [80, 8], [190, -40]], [60, 52, 38], -12) +
      f([[-60, 34], [90, 26], [216, -14]], [66, 56, 42], -7) +
      f([[-70, 44], [80, 48], [214, 18]], [70, 58, 44], -2) +
      p([[-420, 92], [-200, 48], [-70, 36], [50, 46]], [122, 130, 116, 74]) +
      sl([[-320, 70], [-900, 214]], 172) +
      f([[-160, 20], [-70, -40], [6, -66]], [70, 56, 40], 4),
    // An arm that shows its muscle. 0,0 is the elbow, the shoulder is on the left.
    flex: (f, p, sl, s) =>
      form(blob([[-560, -150], [-400, -196], [-300, -262], [-196, -270], [-110, -196], [-82, -240], [-88, -380], [-70, -440], [54, -440], [78, -330], [96, -170], [84, -40], [10, 34], [-120, 30], [-300, 4], [-460, 40], [-580, 60]]), s.skin, { edge: 26, inside: line([[-262, -196], [-196, -214], [-140, -176]], 10, [s.skin, -18]) }) +
      p([[-10, -420], [-4, -480]], [118, 130]) +
      f([[-86, -556], [-92, -500], [-40, -470]], [62, 58, 48], -4) +
      [-60, -18, 24, 64].map((x, k) => f([[x, -500], [x + 2, -556 + abs(k - 1.4) * 6]], [50, 48], k % 2 ? 0 : -3)).join('') +
      f([[-88, -486], [-24, -462], [44, -480]], [58, 50, 42]) +
      sl([[-470, -52], [-1100, 20]], 262),
    // Finger and thumb hold something small at 0,0.
    pinch: (f, p, sl) =>
      f([[-190, 120], [-92, 150], [-110, 196]], [64, 56, 46], -12) +
      f([[-196, 88], [-70, 104], [-84, 156]], [68, 58, 48], -7) +
      p([[-400, 162], [-240, 92], [-168, 66]], [136, 150, 96]) +
      sl([[-330, 134], [-860, 310]], 178) +
      f([[-206, 44], [-94, -30], [-8, -10]], [68, 58, 42]) +
      f([[-222, 88], [-112, 74], [-10, 18]], [74, 60, 42], 6),
  }
  const finger = skin => (pts, w, tone = 0) => `<g>${flat(limb(pts, w.map(v => v + 8), { corner: 44 }), [skin, tone - 30], { opacity: 0.6 })}${tube(pts, w, [skin, tone], { corner: 44, spray: 0.4 })}</g>`
  Kit.hand = Kit.part('hand', { does: 'point', skin: 'skin3', top: 'accent', arm: 1, x: 540, y: 700 }, s => {
    const f = finger(s.skin)
    const p = (pts, w, tone = 0) => tube(pts, w, [s.skin, tone], { corner: 60 })
    const sl = (pts, w) => {
      // arm: how many times as long, when all of it is seen.
      const [a, to] = pts
      const b = [lerp(a[0], to[0], s.arm), lerp(a[1], to[1], s.arm)]
      const l = Math.hypot(b[0] - a[0], b[1] - a[1])
      const cuff = [lerp(a[0], b[0], 46 / l), lerp(a[1], b[1], 46 / l)]
      return tube([a, b], [w, w + 60], s.top, { cap: 0.12, spray: 0.9 }) + tube([a, cuff], [w + 14, w + 14], [s.top, -12], { cap: 0.12 })
    }
    return (HANDS[s.does] || HANDS.point)(f, p, sl, s)
  })
  /** The two halves of a hand that holds a phone-sized thing: what goes behind it and what goes in front. */
  Kit._.holding = (skin, top, w, h) => {
    const f = finger(skin)
    const x = w / 2
    return {
      back: tube([[-60, 420], [-40, 120], [0, -h * 0.28]], [200, 260, 250], [skin, -8], { corner: 80 }) + tube([[-66, 300], [-150, 1200]], [246, 310], top, { cap: 0.1 }) + tube([[-66, 300], [-72, 362]], [262, 266], [top, -12], { cap: 0.1 }),
      front:
        [0, 1, 2, 3].map(k => f([[x + 34, -h * 0.52 + k * 92], [x - 2, -h * 0.525 + k * 92]], [56 - k * 2, 48 - k * 2], k % 2 ? -3 : 0)).join('') +
        f([[-x + 36, 60], [-x - 34, -h * 0.17], [-x - 8, -h * 0.36], [-x + 46, -h * 0.47]], [112, 82, 64, 48], 0),
    }
  }

  /** Rows of heads and shoulders seen from the front, one of them in colour. */
  Kit.crowd = Kit.part('crowd', { n: 9, marked: -1, fill: 'mid', mark: 'accent' }, s => {
    const rows = Math.ceil(s.n / 5)
    const one = (x, y, k, on) => {
      const col = on ? s.mark : [s.fill, -6 + (k % 3) * 7]
      return `<g transform="translate(${n1(x)} ${n1(y)})">${form(blob([[-96, 8], [-88, -76], [-44, -112], [0, -118], [44, -112], [88, -76], [96, 8]]), col)}${tube([[0, -104], [0, -138]], [46, 42], [on ? 'skin3' : s.fill, -10], { cap: 0.1 })}${form(oval(0, -184, 46, 54), on ? 'skin3' : [s.fill, 8 + (k % 2) * 5])}${form(blob([[-48, -186], [-44, -226], [0, -246], [44, -226], [48, -186], [20, -212], [-20, -212]]), on ? 'hair' : [s.fill, -22 - (k % 4) * 5], { spray: 0 })}</g>`
    }
    let k = 0
    let out = ''
    for (let r = 0; r < rows; r++) {
      const inRow = r % 2 ? 4 : 5
      for (let i = 0; i < inRow && k < s.n; i++, k++) out += one((i - (inRow - 1) / 2) * 190, -(rows - 1 - r) * 128, k, k === s.marked)
    }
    return { art: out, shadow: { w: 900 } }
  })
  Kit._.head = head
  Kit._.WHO = WHO
})()

// Things: everyday objects and small machines. Each one has a setting that shows it working.
;(function () {
  const Kit = window.Kit
  const { c, form, flat, tube, line, words, box, oval, blob, poly, limb, ray, bounds } = Kit
  const { specials, rad, lerp, clamp, n1, many, walkPath, isDark, WHO } = Kit._
  const { sin, cos, PI, abs, max, min, round, floor } = Math
  const g = (t, body) => `<g transform="${t}">${body}</g>`
  const hm = t => {
    const m = round((((t % 24) + 24) % 24) * 60) % 1440
    return `${floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
  }

  // What a phone (394 x 844) or a laptop shows. 0,0 is the top left corner of the screen.
  const SCREENS = {
    off: (s, w, h) => flat(box(0, 0, w, h), '#10131c'),
    blank: (s, w, h) => flat(box(0, 0, w, h), s.fill),
    lock: (s, w, h) => flat(box(0, 0, w, h), ['second', -30]) + flat(blob([[-20, h * 0.62], [w * 0.3, h * 0.5], [w * 0.7, h * 0.6], [w + 20, h * 0.48], [w + 20, h + 20], [-20, h + 20]]), ['second', -50]) + flat(blob([[-20, h * 0.8], [w * 0.4, h * 0.7], [w + 20, h * 0.78], [w + 20, h + 20], [-20, h + 20]]), ['second', -64]) + words(w / 2, 220, 104, hm(s.time), '#ffffff', { weight: 600 }) + (s.text ? flat(box(24, 290, w - 48, 104, 26), '#ffffff', { opacity: 0.92 }) + flat(box(44, 314, 56, 56, 16), 'accent') + words(118, 352, 30, s.text, '#1c1f2a', { anchor: 'start', weight: 600 }) : ''),
    alarm: (s, w, h) => flat(box(0, 0, w, h), '#151826') + words(w / 2, 250, 112, hm(s.time), '#ffffff', { weight: 700 }) + words(w / 2, 312, 32, s.text || 'Alarm', '#aab0c4', { weight: 500 }) + g(`translate(${w / 2} 470)`, flat(blob([[-44, 30], [-34, 6], [-32, -28], [0, -56], [32, -28], [34, 6], [44, 30], [0, 34]]), 'accent') + flat(oval(0, 44, 12, 10), 'accent')) + form(box(44, 590, w - 88, 92, 46), 'accent', { spray: 0 }) + form(box(44, 706, w - 88, 78, 39), '#2b3044', { spray: 0 }),
    messages: (s, w, h) =>
      flat(box(0, 0, w, h), '#f3f1ec') + flat(box(0, 0, w, 122), '#e4e1da') + flat(oval(w / 2, 82, 26), 'second') +
      many(7, k => {
        const p = clamp(s.count - k)
        if (p <= 0) return ''
        const mine = k % 3 === 1 || k % 5 === 4
        const bw = [230, 190, 270, 210, 180, 250, 200][k]
        const bh = [84, 60, 108, 60, 84, 60, 84][k]
        const y = 150 + [0, 98, 172, 294, 368, 466, 540][k]
        return g(`translate(${mine ? w - 24 : 24} ${y + bh}) scale(${n1(p * 100) / 100})`, flat(box(mine ? -bw : 0, -bh, bw, bh, 28), mine ? 'accent' : '#d5d2cb') + many(bh > 100 ? 3 : bh > 70 ? 2 : 1, i => flat(box((mine ? -bw : 0) + 24, -bh + 22 + i * 26, bw - 48 - (i ? 60 : 0), 12, 6), mine ? ['accent', 60] : '#a8a59f')))
      }),
    feed: (s, w, h) =>
      flat(box(0, 0, w, h), '#f3f1ec') +
      many(4, k => {
        const y = k * 430 - (((s.scroll || 0) * 430) % 430) + 24
        const tone = ['accent', 'second', 'wood', 'leaf'][(k + floor(s.scroll || 0)) % 4]
        return flat(oval(50, y + 30, 24), [tone, -10]) + flat(box(88, y + 14, 150, 14, 7), '#b9b5ad') + flat(box(88, y + 38, 90, 10, 5), '#d2cec6') + flat(box(20, y + 72, w - 40, 300, 22), [tone, 30]) + flat(blob([[20, y + 330], [110, y + 220], [190, y + 300], [280, y + 190], [w - 20, y + 290], [w - 20, y + 372], [20, y + 372]]), [tone, -6]) + flat(oval(w - 96, y + 136, 30), [tone, 70])
      }),
    call: (s, w, h) => flat(box(0, 0, w, h), ['second', -45]) + flat(oval(w / 2, 270, 96), ['second', 20]) + flat(oval(w / 2, 250, 36, 42), ['second', 70]) + flat(blob([[w / 2 - 66, 338], [w / 2 - 40, 304], [w / 2, 296], [w / 2 + 40, 304], [w / 2 + 66, 338], [w / 2, 366]]), ['second', 70]) + words(w / 2, 440, 44, s.text || 'Mum', '#ffffff') + flat(oval(96, 700, 52), '#d8493f') + flat(oval(w - 96, 700, 52), '#4caf62'),
    record: (s, w, h) => flat(box(0, 0, w, h), '#151826') + many(17, k => { const a = 26 + 120 * abs(sin(k * 1.7 + (s.scroll || 0) * 6) * sin(k * 0.5 + 0.6)); return flat(box(34 + k * 20, 360 - a / 2, 9, a, 4.5), k / 17 < s.level ? 'accent' : '#4b5168') }) + words(w / 2, 540, 54, `0:${String(floor(s.level * 40)).padStart(2, '0')}`, '#ffffff', { weight: 600 }) + flat(oval(w / 2, 690, 62), '#ffffff') + flat(oval(w / 2, 690, 50), 'accent'),
    charging: (s, w, h) => flat(box(0, 0, w, h), '#151826') + flat(box(w / 2 - 74, 300, 148, 250, 30), '#2b3044') + flat(box(w / 2 - 26, 278, 52, 24, 8), '#2b3044') + flat(box(w / 2 - 58, 534 - 218 * clamp(s.level), 116, max(12, 218 * clamp(s.level)), 18), '#5aa866') + flat(poly([[w / 2 + 14, 344], [w / 2 - 34, 436], [w / 2 - 2, 436], [w / 2 - 14, 506], [w / 2 + 34, 412], [w / 2 + 2, 412]], 4), '#ffffff') + words(w / 2, 640, 58, `${round(s.level * 100)}%`, '#ffffff'),
    map: (s, w, h) => flat(box(0, 0, w, h), '#dfe3da') + line([[-20, 200], [160, 260], [w + 20, 180]], 34, '#ffffff') + line([[120, -20], [150, 400], [90, h + 20]], 34, '#ffffff') + line([[-20, 620], [220, 560], [w + 20, 640]], 34, '#ffffff') + flat(blob([[230, 320], [w + 30, 300], [w + 30, 500], [250, 470]]), '#bcd3b4') + Kit._.partLine([[96, 760], [130, 580], [148, 420], [150, 270], [270, 232]], s.level, 16, 'accent') + flat(blob([[270, 236], [236, 172], [270, 138], [304, 172]]), 'accent') + flat(oval(270, 174, 13), '#ffffff'),
    list: (s, w, h) => flat(box(0, 0, w, h), '#f3f1ec') + flat(box(34, 90, 190, 26, 13), 'accent') + many(6, k => { const on = s.count > k + 0.5; const y = 180 + k * 96; return flat(box(34, y, 50, 50, 15), on ? 'second' : '#d2cec6') + (on ? line([[47, y + 26], [56, y + 36], [72, y + 16]], 7, '#ffffff', { straight: true }) : '') + flat(box(108, y + 16, [220, 170, 240, 190, 210, 150][k], 18, 9), on ? '#d2cec6' : '#8f8b84') }),
    write: (s, w, h) => flat(box(0, 0, w, h), '#fbf9f4') + many(9, k => { const p = clamp(s.count * 1 - k); return p > 0 ? flat(box(34, 110 + k * 62, (w - 68) * [0.9, 1, 0.8, 0.95, 0.6, 1, 0.85, 0.92, 0.5][k] * p, 18, 9), k === 0 ? 'accent' : '#8f8b84') : '' }),
  }
  const screen = (s, w, h) => (s.draw ? flat(box(0, 0, w, h), s.fill) + s.draw : (SCREENS[s.screen] || SCREENS.lock)(s, w, h))

  Kit.phone = Kit.part('phone', { screen: 'lock', time: 7, text: '', count: 7, scroll: 0, level: 0.5, fill: 'accent', draw: '', held: false, cable: false, skin: 'skin3', top: 'accent', buzz: 0 }, s => {
    const id = Kit._.uid()
    const hand = s.held ? Kit._.holding(s.skin, s.top, 430, 880) : { back: '', front: '' }
    const shake = s.buzz ? sin(s.buzz * PI * 18) * 9 : 0
    const body =
      flat(box(208, -640, 14, 120, 6), ['dark', -20]) + flat(box(-222, -690, 14, 60, 6), ['dark', -20]) + flat(box(-222, -600, 14, 96, 6), ['dark', -20]) +
      form(box(-215, -880, 430, 880, 66), 'dark', { spray: 0.6, rim: 5, rimLight: 0.6 }) +
      `<clipPath id="${id}"><path d="${box(-197, -862, 394, 844, 50)}"/></clipPath><g clip-path="url(#${id})">${g('translate(-197 -862)', screen(s, 394, 844))}${flat(poly([[-197, -862], [40, -862], [-197, -330]]), '#ffffff', { opacity: 0.07 })}</g>` +
      flat(box(-52, -846, 104, 28, 14), '#0a0c12')
    return { art: g(`rotate(${n1(shake * 0.35)}) translate(${n1(shake)} 0)`, (s.cable ? line([[0, 0], [10, 90], [-120, 120], [-420, 60], [-900, 110]], 16, 'light') + form(box(-26, -8, 52, 62, 12), 'light') : '') + hand.back + body + hand.front), shadow: s.held ? null : { w: 430 } }
  })

  Kit.laptop = Kit.part('laptop', { screen: 'write', count: 6, time: 9, text: '', scroll: 0, level: 0.5, fill: 'accent', draw: '' }, s => {
    const id = Kit._.uid()
    const art =
      form(box(-370, -510, 740, 478, 26), 'dark', { rim: 4, rimLight: 0.55 }) +
      `<clipPath id="${id}"><path d="${box(-346, -486, 692, 424, 10)}"/></clipPath><g clip-path="url(#${id})">${g('translate(-346 -486)', screen(s, 692, 424))}${flat(poly([[-346, -486], [60, -486], [-346, -140]]), '#ffffff', { opacity: 0.07 })}</g>` +
      form(poly([[-420, -36], [420, -36], [452, -8], [436, 0], [-436, 0], [-452, -8]], 8), 'metal', { edge: 6 }) + flat(box(-70, -36, 140, 10, 5), ['metal', -24])
    return { art, shadow: { w: 900 } }
  })

  Kit.clock = Kit.part('clock', { time: 7, fill: 'accent', from: null, to: null, mark: 'accent', bells: false, seconds: null }, s => {
    const R = 270
    const cy = s.bells ? -330 : -300
    const at = (h, r) => [sin((h / 12) * 2 * PI) * r, cy - cos((h / 12) * 2 * PI) * r]
    let wedge = ''
    if (s.from !== null && s.to !== null && abs(s.to - s.from) > 0.02) {
      const span = s.to - s.from
      const pts = Array.from({ length: 25 }, (_, k) => at(s.from + (span * k) / 24, R * 0.9))
      wedge = flat(`M0 ${cy}L${pts.map(p => p.map(n1).join(' ')).join('L')}Z`, s.mark, { opacity: 0.9 })
    }
    const legs = s.bells ? tube([[-120, -110], [-176, -14]], [42, 30], [s.fill, -26]) + tube([[120, -110], [176, -14]], [42, 30], [s.fill, -26]) + [-1, 1].map(k => g(`translate(${150 * k} ${cy - 262}) rotate(${36 * k})`, form(blob([[-86, 16], [-66, -38], [0, -62], [66, -38], [86, 16], [0, 24]]), [s.fill, 10]))).join('') + tube([[0, cy - 270], [0, cy - 330]], [24, 30], [s.fill, -26]) : ''
    const face = flat(oval(0, cy, R * 0.86), 'light') + many(12, k => { const [a, b] = [at(k, R * 0.78), at(k, R * (k % 3 ? 0.71 : 0.64))]; return line([a, b], k % 3 ? 8 : 15, ['ink', isDark() ? -78 : 10], { straight: true }) })
    const hand = (h, r, w, color) => line([at(h + 6, r * 0.16), at(h, r)], w, color, { straight: true })
    const inkish = isDark() ? c('dark', 6) : c('ink')
    const shadow = `<g transform="translate(9 11)" opacity="0.16">${hand(s.time, R * 0.44, 24, '#0e1022')}${hand((s.time % 1) * 12, R * 0.68, 15, '#0e1022')}</g>`
    const art = legs + form(oval(0, cy, R), s.fill, { edge: 26 }) + form(oval(0, cy, R * 0.86), 'light', { edge: -14, rim: 0, spray: 0.5, inside: face + wedge }) + shadow + hand(s.time, R * 0.44, 24, inkish) + hand((s.time % 1) * 12, R * 0.68, 15, inkish) + (s.seconds === null ? '' : hand((s.seconds % 60) / 5, R * 0.72, 6, 'accent')) + form(oval(0, cy, 21), s.fill, { spray: 0 })
    return { art, shadow: s.bells ? { w: 420 } : null }
  })

  Kit.calendar = Kit.part('calendar', { done: 0, fill: 'accent', day: null, mark: 'second', days: 28, name: '' }, s => {
    const cells = s.day !== null
      ? words(0, -170, 330, round(s.day), isDark() ? ['dark', 6] : 'ink', { weight: 800 })
      : many(s.days, k => {
          const x = -204 + (k % 7) * 68
          const y = -400 + floor(k / 7) * 82
          const p = clamp(s.done - k)
          return flat(box(x - 27, y - 27, 54, 54, 14), ['light', -12]) + (p > 0 ? g(`translate(${x} ${y}) scale(${n1(p * 100) / 100})`, form(box(-27, -27, 54, 54, 14), s.mark, { spray: 0.4 })) : '')
        })
    const art = form(box(-262, -560, 524, 560, 34), ['light', -14]) + form(box(-262, -566, 524, 552, 34), 'light', { spray: 0.5 }) + form(box(-262, -566, 524, 112, [34, 34, 0, 0]), s.fill) + (s.name ? words(0, -490, 50, s.name, 'light') : '') + cells + many(4, k => flat(box(-186 + k * 114, -596, 20, 62, 10), ['ink', isDark() ? -60 : 30]) + flat(oval(-176 + k * 114, -528, 15), [s.fill, -40]))
    return { art, shadow: { w: 540 } }
  })

  Kit.book = Kit.part('book', { open: 0, fill: 'accent', pages: 'light', flip: 0, title: '', flat: false }, s => {
    // Lying closed on a table or a pillow, seen from the side.
    if (s.flat) return { art: form(box(-215, -84, 430, 84, 14), s.fill) + form(box(-190, -68, 412, 52, 5), s.pages, { edge: 10, spray: 0.4, inside: [14, 26, 38].map(y => flat(box(-190, -68 + y, 420, 3), '#0e1022', { opacity: 0.12 })).join('') }) + form(box(-215, -84, 40, 84, 12), [s.fill, -14], { spray: 0.3 }), shadow: { w: 420 } }
    const o = clamp(s.open)
    const [w, h] = [310, 430]
    const swing = cos(o * PI)
    const page = side => {
      const d = `M0 ${-h + 14}C${60 * side} ${-h - 14} ${200 * side} ${-h - 8} ${(w - 14) * side} ${-h + 12}L${(w - 14) * side} -14C${200 * side} -34 ${60 * side} -40 0 -12Z`
      return form(d, s.pages, { spray: 0.6, inside: many(8, k => flat(box(side > 0 ? 44 : -w + 40, -h + 58 + k * 42, [220, 232, 200, 226, 232, 190, 228, 130][k], 11, 5), ['ink', isDark() ? -40 : 45], { opacity: 0.4 })) + flat(box(side > 0 ? 0 : -46, -h - 20, 46, h + 20), '#0e1022', { opacity: 0.08 }) })
    }
    const cover = form(box(0, -h, w, h, [4, 20, 20, 4]), s.fill, { inside: flat(box(0, -h, 40, h), [s.fill, -18]) + (s.title ? words(w / 2 + 18, -h + 150, 44, s.title, 'light') : flat(box(88, -h + 86, 170, 24, 12), 'light', { opacity: 0.85 }) + flat(box(88, -h + 128, 110, 16, 8), 'light', { opacity: 0.6 })) + flat(oval(w / 2 + 18, -120, 46), 'light', { opacity: 0.25 }) })
    const lean = 1 + 0.16 * sin(o * PI)
    const art = g(`translate(${n1((-w / 2) * (1 - o))} 0)`, form(box(0, -h, w + 8, h, [4, 20, 20, 4]), [s.fill, -26]) + (o > 0.02 ? form(box(4, -h + 10, w - 12, h - 16, 6), [s.pages, -16], { spray: 0 }) + page(1) : flat(box(8, -h + 8, w - 4, h - 14, 6), s.pages)) + (s.flip > 0.02 && s.flip < 0.98 ? g(`scale(${n1(cos(s.flip * PI) * 100) / 100} ${n1((1 + 0.12 * sin(s.flip * PI)) * 100) / 100})`, page(1)) : '') + g(`scale(${n1(swing * 100) / 100} ${n1(lean * 100) / 100})`, swing > 0 ? cover : cover + g('scale(-1 1)', page(-1))))
    return { art, shadow: { w: lerp(w, w * 2, o) + 20 } }
  })

  Kit.bed = Kit.part('bed', { fill: 'accent', sheet: 'light', frame: 'wood', sleeper: false, ...WHO, mood: 'sleep', breath: 0, pillow: '' }, s => {
    const up = s.sleeper ? 74 + sin(s.breath * PI * 2) * 7 : 0
    const cover = blob([[-196, -262], [-120, -272 - up * 0.7], [0, -268 - up], [130, -264 - up * 0.9], [262, -262 - up * 0.45], [372, -258], [406, -220], [402, -132], [396, -84], [300, -92], [220, -78], [120, -94], [20, -80], [-90, -92], [-178, -82], [-206, -120], [-212, -200]])
    const art =
      form(box(-446, -430, 52, 430, [26, 26, 8, 8]), s.frame) + form(box(394, -250, 46, 250, [23, 23, 8, 8]), s.frame) + form(box(-400, -128, 800, 62, 10), [s.frame, -12]) +
      form(box(-396, -224, 794, 112, 40), s.sheet) +
      form(blob([[-388, -226], [-380, -286], [-310, -308], [-226, -292], [-206, -244], [-234, -216], [-320, -210]]), [s.sheet, -4]) + (s.pillow || '') +
      (s.sleeper ? g('translate(-226 -262) rotate(-84) scale(0.98)', Kit._.head(s, false, 'behind') + Kit._.head(s)) : '') +
      form(cover, s.fill, { edge: 26, inside: line([[-60, -252 - up * 0.8], [-20, -180], [-40, -90]], 9, [s.fill, -14]) + line([[120, -240 - up * 0.7], [170, -170], [150, -86]], 9, [s.fill, -14]) + line([[290, -250], [318, -180], [300, -96]], 9, [s.fill, -14]) }) +
      form(blob([[-212, -196], [-200, -268], [-132, -278 - up * 0.7], [-118, -262 - up * 0.6], [-134, -180], [-132, -90], [-180, -78], [-210, -120]]), [s.sheet, -2])
    return { art, shadow: { w: 900 } }
  })

  Kit.table = Kit.part('table', { fill: 'wood', w: 860 }, s => ({ art: form(poly([[-s.w / 2 + 70, -300], [-s.w / 2 + 116, -300], [-s.w / 2 + 82, 0], [-s.w / 2 + 52, 0]], 6), [s.fill, -20]) + form(poly([[s.w / 2 - 70, -300], [s.w / 2 - 116, -300], [s.w / 2 - 82, 0], [s.w / 2 - 52, 0]], 6), [s.fill, -20]) + form(box(-s.w / 2 + 50, -312, s.w - 100, 48, 4), [s.fill, -12], { spray: 0.4 }) + form(box(-s.w / 2, -340, s.w, 40, 14), s.fill), shadow: { w: s.w } }))

  /** A counter or a low wall. Draw a person before it to put them behind it. */
  Kit.counter = Kit.part('counter', { fill: 'second', top: 'wood', w: 900, h: 430 }, s => ({ art: form(box(-s.w / 2 + 16, -s.h + 30, s.w - 32, s.h - 30, 8), s.fill, { inside: many(floor(s.w / 74), k => flat(box(-s.w / 2 + 60 + k * 74, -s.h, 6, s.h), [s.fill, -14])) }) + flat(box(-s.w / 2 + 16, -s.h + 40, s.w - 32, 18), '#0e1022', { opacity: 0.18 }) + form(box(-s.w / 2, -s.h, s.w, 42, 12), s.top), shadow: { w: s.w } }))

  Kit.chair = Kit.part('chair', { fill: 'second', frame: 'wood' }, s => ({ art: form(poly([[-120, -200], [-90, -200], [-122, 0], [-148, 0]], 6), [s.frame, -16]) + form(poly([[112, -200], [82, -200], [106, 0], [132, 0]], 6), [s.frame, -16]) + form(poly([[-150, -520], [-108, -520], [-84, -200], [-130, -200]], 14), s.frame) + form(blob([[-138, -510], [-92, -516], [-72, -380], [-78, -290], [-112, -286], [-128, -390]]), s.fill) + form(box(-142, -232, 288, 52, 24), s.fill), shadow: { w: 330 } }))

  Kit.sofa = Kit.part('sofa', { fill: 'second' }, s => ({ art: flat(box(-350, -40, 34, 40, 6), ['wood', -20]) + flat(box(316, -40, 34, 40, 6), ['wood', -20]) + form(box(-360, -420, 720, 340, 70), [s.fill, -12]) + form(box(-350, -238, 352, 130, 44), s.fill) + form(box(-2, -238, 352, 130, 44), s.fill) + form(box(-430, -300, 116, 268, 56), [s.fill, 6]) + form(box(314, -300, 116, 268, 56), [s.fill, 6]) + form(box(-330, -112, 660, 80, 24), [s.fill, -18]), shadow: { w: 900 } }))

  Kit.lamp = Kit.part('lamp', { on: 1, fill: 'accent', tall: true }, s => {
    const h = s.tall ? 860 : 440
    const top = -h
    const w = s.tall ? 130 : 120
    const shade = poly([[-w * 0.62, top], [w * 0.62, top], [w, top + 170], [-w, top + 170]], 16)
    return { art: (s.on > 0.02 ? ray(poly([[-w * 0.9, top + 168], [w * 0.9, top + 168], [w * 2.5, 0], [-w * 2.5, 0]]), 0.62 * s.on) : '') + form(box(-9, top + 160, 18, h - 176, 6), 'metal') + form(blob([[-92, 0], [-84, -20], [0, -34], [84, -20], [92, 0], [0, 4]]), 'metal') + form(shade, blendOn(s.fill, s.on)), shadow: { w: 210 } }
  })
  const blendOn = (fill, on) => Kit._.blend(c(fill, -34), c(fill, 26), clamp(on))

  Kit.mug = Kit.part('mug', { fill: 'accent', steam: 0, full: 1 }, s => ({ art: (s.steam ? [-46, 10, 62].map((x, k) => { const p = (s.steam * 0.6 + k * 0.33) % 1; return line(Array.from({ length: 5 }, (_, i) => [x + sin(i * 1.5 + s.steam * 5 + k) * 16, -290 - i * 36 - p * 60]), 13, 'light', { opacity: n1(sin(p * PI) * 6) / 10 }) }).join('') : '') + `<path d="M104 -196C196 -204 200 -66 92 -64" fill="none" stroke="${c(s.fill, -14)}" stroke-width="34" stroke-linecap="round"/>` + form(poly([[-128, -252], [128, -252], [112, -26], [86, 0], [-86, 0], [-112, -26]], 22), s.fill) + flat(oval(0, -250, 124, 22), [s.fill, -34]) + flat(oval(0, -244, 110, 16 * s.full), '#5b3a29'), shadow: { w: 250 } }))

  Kit.cup = Kit.part('cup', { fill: 'light', sleeve: 'second', lid: 'dark', steam: 0 }, s => ({ art: form(poly([[-126, -400], [126, -400], [92, 0], [-92, 0]], 16), s.fill) + form(poly([[-117, -290], [117, -290], [101, -110], [-101, -110]], 8), s.sleeve) + form(box(-146, -436, 292, 46, 16), s.lid) + form(poly([[-108, -482], [108, -482], [122, -434], [-122, -434]], 12), s.lid), shadow: { w: 210 } }))

  Kit.door = Kit.part('door', { open: 0, fill: 'accent', frame: 'light', beyond: '#ffe2a8', glass: 0 }, s => {
    const o = clamp(s.open)
    const turn = o * 1.32
    const [x0, w, h] = [-190, 380, 860]
    const x1 = x0 + w * cos(turn)
    const near = sin(turn) * 62
    // A point on the leaf: u across from the hinge, v up from the floor.
    const at = (u, v) => [lerp(x0, x1, u), lerp(near * u, -h - near * u * 0.8, v)]
    const panel = (u0, u1, v0, v1) => poly([at(u0, v1), at(u1, v1), at(u1, v0), at(u0, v0)], 10)
    const leaf = poly([at(0, 1), at(1, 1), at(1, 0), at(0, 0)], 3)
    const inner = s.glass ? 'light' : [s.fill, -13]
    const art =
      form(box(-232, -h - 46, 464, h + 46, [14, 14, 0, 0]), s.frame, { edge: 12 }) + flat(box(x0, -h, w, h), o > 0.01 ? s.beyond : ['dark', 0]) +
      (o > 0.02 ? flat(poly([[x0 + 8, 0], [x0 + w, 0], [x0 + w + 130 * o, 104], [x0 - 40, 104]]), s.beyond, { opacity: n1(min(0.55, o) * 10) / 10 }) : '') +
      (o > 0.03 ? flat(poly([at(1, 1), [x1 + 16 * sin(turn), at(1, 1)[1] + 6], [x1 + 16 * sin(turn), at(1, 0)[1] - 4], at(1, 0)]), [s.fill, -36]) : '') +
      form(leaf, s.fill, { edge: 14 }) + form(panel(0.14, 0.86, 0.54, 0.92), inner, { edge: -7, spray: 0.4, rim: 2 }) + form(panel(0.14, 0.86, 0.1, 0.42), [s.fill, -13], { edge: -7, spray: 0.4, rim: 2 }) + form(oval(at(0.9, 0.48)[0], at(0.9, 0.48)[1], 17 * max(0.45, cos(turn)), 17), 'metal')
    return { art, shadow: { w: 470 } }
  })

  /** A window with weather and a time of day. day: 0 night, 1 noon. rain: how much. fall: moves the rain. */
  Kit.window = Kit.part('window', { day: 1, rain: 0, fall: 0, fill: 'light', curtains: 'second', view: '', x: 540, y: 820 }, s => {
    const id = Kit._.uid()
    const [w, h] = [500, 600]
    const sky = Kit._.sky(s.day)
    const body =
      form(box(-w / 2 - 26, -h - 26, w + 52, h + 52, 16), s.fill) +
      `<clipPath id="${id}"><path d="${box(-w / 2, -h, w, h, 4)}"/></clipPath><g clip-path="url(#${id})">${flat(box(-w / 2, -h, w, h), sky)}` +
      (s.day > 0.35 ? flat(oval(-110 + s.day * 210, -160 - 270 * s.day, 52), blendSun(s.day)) : flat(oval(110, -440, 44), '#f4efdc') + flat(oval(128, -452, 38), sky) + many(9, k => flat(oval(-210 + ((k * 137) % 420), -560 + ((k * 211) % 300), 3.6), '#fffbe8', { opacity: 1 - s.day * 2 }))) +
      (s.view || flat(blob([[-280, -150], [-140, -230], [20, -170], [160, -250], [290, -170], [290, 30], [-280, 30]]), Kit._.blend(sky, c('second'), 0.45)) + flat(blob([[-280, -80], [-90, -130], [110, -80], [290, -120], [290, 30], [-280, 30]]), Kit._.blend(sky, c('second'), 0.75))) +
      (s.rain ? flat(box(-w / 2, -h, w, h), '#5b6b7d', { opacity: 0.35 * s.rain }) + many(34 * s.rain, k => { const y = -h - 40 + ((((k * 0.618) % 1) * (h + 80) + s.fall * 900) % (h + 80)); const x = -w / 2 + (((k * 0.382 + (k % 3) * 0.21) % 1) * (w + 60)) - (y + h) * 0.12; return line([[x, y], [x - 6, y + 42]], 4, '#e6f0f5', { straight: true, opacity: 0.7 }) }) : '') +
      flat(poly([[-w / 2, -h], [-60, -h], [-w / 2, -120]]), '#ffffff', { opacity: 0.1 }) + `</g>` +
      form(box(-9, -h, 18, h), s.fill, { spray: 0 }) + form(box(-w / 2, -h * 0.55, w, 18), s.fill, { spray: 0 }) + form(box(-w / 2 - 56, 8, w + 112, 34, 10), [s.fill, -6])
    const cur = s.curtains ? [-1, 1].map(k => form(blob([[k * 332, -h - 58], [k * 330, -h - 56], [k * 184, -h - 56], [k * 182, -h - 54], [k * 196, -h * 0.6], [k * 232, -120], [k * 216, 60], [k * 270, 74], [k * 338, 60]]), s.curtains, { inside: line([[k * 290, -h - 50], [k * 282, -200], [k * 296, 60]], 8, [s.curtains, -14]) + line([[k * 232, -h - 50], [k * 244, -240], [k * 254, 60]], 8, [s.curtains, -14]) })).join('') + form(box(-366, -h - 90, 732, 40, 20), 'wood') : ''
    return body + cur
  })
  const blendSun = d => Kit._.blend('#ff9a5a', '#ffe08a', clamp((d - 0.35) / 0.5))
  /** Sky from night (0) through a warm edge (0.35) to day (1). */
  Kit._.sky = d => (d < 0.35 ? Kit._.blend('#1b2440', '#e59a76', clamp(d / 0.35) ** 1.6) : Kit._.blend('#efb48c', '#a9d3de', clamp((d - 0.35) / 0.4)))

  Kit.car = Kit.part('car', { ...WHO, fill: 'second', roll: 0, lights: 0, driver: '' }, s => {
    const wheel = x => g(`translate(${x} -78) rotate(${n1(s.x * 0.36 + s.roll * 360)})`, form(oval(0, 0, 80), 'dark', { rim: 4 }) + form(oval(0, 0, 44), 'metal', { edge: 6 }) + many(5, k => line([[0, 0], [sin(k * 1.257) * 32, cos(k * 1.257) * 32]], 10, ['metal', -30], { straight: true })))
    const cabin = blob([[-256, -238], [-196, -386], [-126, -436], [46, -440], [140, -390], [226, -240], [0, -228]])
    const glass = blob([[-212, -246], [-168, -368], [-114, -404], [28, -408], [104, -372], [184, -246]], { tension: 0.8 })
    const pane = s.driver ? (isDark() ? Kit._.blend(c('dark'), '#b9d3dc', 0.16) : '#8fb0bc') : isDark() ? Kit._.blend(c('ground'), '#b9d3dc', 0.4) : '#b9d3dc'
    const inside = s.driver ? g('translate(-40 -238) scale(0.92)', flat(blob([[-110, 30], [-92, -8], [-30, -28], [30, -26], [84, 0], [100, 30]]), s.top) + Kit._.head({ ...s, mood: s.driver }, false, 'behind') + g('translate(0 0)', tube([[0, 0], [0, -40]], [54, 50], [s.skin, -14], { cap: 0.2, spray: 0 }) + Kit._.head({ ...s, mood: s.driver }))) + line([[96, -252], [70, -330]], 17, 'dark') : ''
    const art =
      (s.lights > 0.02 ? ray(poly([[424, -196], [1000, -300], [1000, 0], [424, -140]]), 0.6 * s.lights) : '') + form(cabin, s.fill) + form(glass, pane, { spray: 0.3, inside }) + (s.driver ? '' : line([[-16, -412], [-16, -240]], 20, s.fill, { straight: true, cap: 'butt' })) +
      form(blob([[-446, -120], [-452, -190], [-410, -236], [-260, -246], [0, -250], [214, -244], [380, -218], [444, -176], [450, -110], [420, -72], [0, -66], [-420, -70]]), s.fill, { edge: 30, inside: flat(box(-460, -108, 920, 14), [s.fill, -26]) + line([[-10, -240], [-14, -90]], 6, [s.fill, -24]) + flat(box(40, -196, 60, 13, 6), [s.fill, -30]) }) +
      form(oval(418, -168, 24, 20), '#fff0c4', { spray: 0 }) + form(box(-452, -194, 28, 44, 10), '#d8493f', { spray: 0 }) + flat(oval(-262, -78, 96), ['dark', -20]) + flat(oval(262, -78, 96), ['dark', -20]) + wheel(-262) + wheel(262)
    return { art, shadow: { w: 900 } }
  })

  /** A house cut open: bedroom upstairs, kitchen downstairs, stairs between. up, down: the light in each room. */
  Kit.home = Kit.part('home', { up: 1, down: 1, day: null, fill: 'second', sleeper: false, ...WHO, mood: 'sleep', bed: 'accent' }, s => {
    const day = s.day ?? (isDark() ? 0.08 : 0.8)
    const out = c(s.fill, isDark() ? -38 : -8)
    const room = (y, tint, light) => {
      const warm = Kit._.blend(c(tint, isDark() ? 24 : 62), '#ffe0a0', isDark() ? 0.42 : 0.3)
      return form(box(-400, y - 400, 800, 400, 6), Kit._.blend(Kit._.blend(c(s.fill, -58), c('dark'), 0.35), warm, clamp(light, 0, 1)), { edge: -16, rim: 0, spray: 0.35 })
    }
    const pane = (x, y) => form(box(x - 78, y - 186, 156, 186, 8), 'light', { edge: 6 }) + flat(box(x - 64, y - 172, 128, 158, 3), Kit._.sky(day)) + (day < 0.35 ? flat(oval(x + 20, y - 124, 17), '#f4efdc') + flat(oval(x + 28, y - 130, 15), Kit._.sky(day)) : flat(oval(x + 18, y - 116, 19), '#ffd98a')) + form(box(x - 5, y - 172, 10, 158), 'light', { spray: 0 })
    const bulbAt = (x, y, on) => line([[x, y - 400], [x, y - 330]], 6, 'dark', { straight: true }) + form(poly([[x - 26, y - 336], [x + 26, y - 336], [x + 58, y - 286], [x - 58, y - 286]], 8), blendOn('accent', on)) + (on > 0.03 ? flat(poly([[x - 52, y - 286], [x + 52, y - 286], [x + 150, y], [x - 150, y]]), '#fff3d6', { opacity: n1(2.4 * on) / 10 }) : '')
    const steps = Array.from({ length: 7 }, (_, k) => form(box(168 + k * 32, -58 * (k + 1) - 24, 232 - k * 32, 58 * (k + 1) + 24, 4), c('wood', -10 - (k % 2) * 5), { edge: 0, rim: 3, spray: 0.3 })).join('')
    const art =
      form(poly([[-490, -920], [0, -1230], [490, -920], [440, -890], [-440, -890]], 20), c(s.fill, isDark() ? -14 : -30), { edge: 18 }) + form(box(200, -1190, 84, 170, 8), out) +
      form(box(-436, -906, 872, 906, 14), out, { edge: 18 }) + room(-466, 'second', s.up) + room(-24, 'accent', s.down) +
      pane(40, -640) + bulbAt(-60, -466, s.up) + Kit.bed({ x: -140, y: -466, scale: 0.52, fill: s.bed, sleeper: s.sleeper, mood: s.mood, skin: s.skin, hair: s.hair, breath: s.breath, blink: s.blink, shadow: 0 }) +
      steps + pane(-300, -196) + bulbAt(-120, -24, s.down) + Kit.counter({ x: -190, y: -24, scale: 0.44, w: 880, h: 390, fill: 'second', shadow: 0 }) +
      form(box(-436, -480, 872, 28, 4), c(out, -20), { edge: 5, spray: 0.3 }) + form(box(-436, -26, 872, 26, 4), c(out, -20), { edge: 5, spray: 0.3 })
    return { art, shadow: { w: 900 } }
  })

  /** The front of a shop, a gym, a clinic: a door that opens under a lit sign. sign: a picture name or a word. */
  const SIGNS = {
    dumbbell: k => line([[-70, 0], [70, 0]], 13, k) + [-74, 74].map(x => flat(box(x - 11, -40, 22, 80, 8), k)).join('') + [-100, 100].map(x => flat(box(x - 9, -26, 18, 52, 7), k)).join(''),
    cup: k => line([[30, -18], [58, -12], [52, 16], [28, 18]], 11, k) + flat(poly([[-44, -36], [38, -36], [30, 34], [-36, 34]], 12), k),
    cross: k => flat(box(-14, -46, 28, 92, 5), k) + flat(box(-46, -14, 92, 28, 5), k),
    book: k => flat(blob([[-70, -34], [-34, -42], [-3, -28], [-3, 40], [-34, 28], [-70, 34]], { tension: 0.6 }), k) + flat(blob([[70, -34], [34, -42], [3, -28], [3, 40], [34, 28], [70, 34]], { tension: 0.6 }), k),
    heart: k => flat('M0 44C-14 30 -56 8 -56 -20C-56 -38 -42 -48 -28 -48C-14 -48 -4 -40 0 -28C4 -40 14 -48 28 -48C42 -48 56 -38 56 -20C56 8 14 30 0 44Z', k),
    house: k => flat(poly([[-60, -4], [0, -50], [60, -4], [46, -4], [46, 44], [-46, 44], [-46, -4]], 5), k),
    coin: k => flat(oval(0, 0, 46), k) + words(0, 22, 62, '$', 'dark', { weight: 800 }),
  }
  Kit.shop = Kit.part('shop', { open: 0, sign: 'dumbbell', fill: 'second', door: 'accent', lit: 1, beyond: '#ffe2a8' }, s => {
    const wallD = c(s.fill, isDark() ? -42 : -6)
    const glow = lerp(0, 1, s.lit) > 0.5 ? 'accent' : 'metal'
    const glass = Kit._.blend(isDark() ? c(s.fill, -46) : '#a9d3de', '#ffd07c', 0.86 * s.lit)
    return {
      art: form(box(-330, -1000, 660, 1000, [20, 20, 0, 0]), wallD, { edge: 16 }) + form(box(-350, -1030, 700, 54, 12), c(wallD, -20), { edge: 8 }) +
        form(box(-250, -930, 500, 150, 24), 'dark', { spray: 0, rim: 4 }) + g('translate(0 -855)', SIGNS[s.sign] ? SIGNS[s.sign](glow) : words(0, 26, min(82, 640 / max(4, String(s.sign).length)), s.sign, glow, { weight: 800 })) +
        form(box(-284, -560, 230, 330, 12), 'light', { edge: 8 }) + flat(box(-266, -542, 194, 294, 5), glass) + flat(poly([[-266, -542], [-180, -542], [-266, -380]]), '#ffffff', { opacity: 0.16 }) + form(box(-300, -232, 262, 26, 6), 'light', { edge: 5 }) +
        many(6, k => form(poly([[-300 + k * 100, -700], [-200 + k * 100, -700], [-200 + k * 100 + (k - 2) * 8, -610], [-300 + k * 100 + (k - 3) * 8, -610]]), k % 2 ? 'light' : s.door, { edge: 0, spray: 0.4 })) + flat(box(-316, -608, 632, 12), '#0e1022', { opacity: 0.16 }) +
        Kit.door({ x: 140, y: 0, scale: 0.63, open: s.open, fill: s.door, beyond: s.beyond, shadow: 0 }),
      shadow: { w: 680 },
    }
  })

  /** A heavy grey stone, for worry and weight. crack: 0 to 1. */
  Kit.stone = Kit.part('stone', { fill: 'metal', crack: 0 }, s => {
    const d = poly([[-190, -8], [-262, -140], [-214, -286], [-88, -372], [84, -384], [206, -310], [262, -170], [206, -24], [20, 0]], 46)
    return { art: form(d, s.fill, { edge: 34, spray: 1.3, inside: flat(poly([[-88, -372], [84, -384], [30, -250], [-120, -230]], 20), [s.fill, 22], { opacity: 0.6 }) + flat(poly([[84, -384], [206, -310], [262, -170], [120, -150], [30, -250]], 16), [s.fill, -8], { opacity: 0.6 }) + (s.crack > 0.02 ? line([[-20, -390], [24, -310], [-22, -240], [36, -160], [-6, -80], [24, 10]].slice(0, max(2, Math.ceil(s.crack * 6))), 15, [s.fill, -48], { straight: true }) : '') }), shadow: { w: 460 } }
  })

  Kit.coin = Kit.part('coin', { n: 1, spin: 0, fill: '#e8b23c', sign: '$' }, s => {
    if (s.n > 1.01) return { art: many(Math.ceil(s.n), k => { const p = clamp(s.n - k); return g(`translate(${((k * 37) % 23) - 11} ${n1(-k * 46 - (1 - p) * 260)})`, `<g opacity="${n1(min(1, p * 3) * 10) / 10}">${form(box(-130, -46, 260, 46, 14), s.fill, { inside: many(13, i => flat(box(-124 + i * 20, -46, 5, 46), [s.fill, -20])) })}</g>`) }), shadow: { w: 280 } }
    const w = cos(s.spin * PI * 2)
    return { art: form(oval(22 * sin(s.spin * PI * 2), -150, max(16, abs(w) * 150), 150), [s.fill, -26]) + g(`translate(0 -150) scale(${n1((abs(w) < 0.06 ? 0.06 : abs(w)) * 100) / 100} 1)`, form(oval(0, 0, 150), s.fill) + form(oval(0, 0, 116), [s.fill, 12], { edge: -8, rim: 0 }) + words(0, 52, 150, s.sign, [s.fill, -34], { weight: 800 })), shadow: { w: 170 + 90 * abs(w) } }
  })

  Kit.brain = Kit.part('brain', { fill: '#e79a8f', lit: 0, mark: 'accent' }, s => {
    const out = blob([[-300, -250], [-290, -360], [-210, -450], [-90, -500], [50, -506], [180, -470], [270, -380], [300, -270], [262, -180], [160, -150], [120, -90], [40, -60], [-40, -110], [-160, -120], [-260, -160]])
    const folds = [[[-250, -330], [-170, -360], [-150, -290], [-70, -300]], [[-180, -430], [-100, -400], [-60, -450], [20, -420]], [[-240, -220], [-150, -220], [-110, -170], [-30, -190]], [[-20, -350], [50, -330], [70, -260], [150, -280]], [[60, -470], [100, -400], [180, -400], [220, -330]], [[20, -200], [100, -210], [130, -170], [220, -210]], [[-60, -240], [0, -250], [20, -300]]]
    const stem = form(blob([[20, -110], [90, -110], [84, -40], [96, 0], [30, 0], [34, -40]]), [s.fill, -18])
    const little = form(blob([[110, -140], [190, -160], [246, -130], [220, -76], [140, -64], [100, -96]]), [s.fill, -12], { inside: many(4, k => line([[110, -130 + k * 18], [180, -136 + k * 18], [240, -126 + k * 16]], 5, [s.fill, -30])) })
    const id = Kit._.uid()
    const lit = s.lit > 0.01 ? `<clipPath id="${id}"><path d="${out}"/></clipPath><g clip-path="url(#${id})">${flat(oval(-70, -330, 420 * s.lit, 330 * s.lit), s.mark, { opacity: 0.85 })}${folds.map(f => line(f, 17, [s.mark, -28])).join('')}</g>` : ''
    return { art: stem + little + form(out, s.fill, { edge: 26, inside: folds.map(f => line(f, 17, [s.fill, -20])).join('') + lit }), shadow: null }
  })

  Kit.pillow = Kit.part('pillow', { fill: 'light', dent: 0 }, s => ({ art: form(blob([[-360, -40], [-388, -170], [-352, -300], [-180, -290 + s.dent * 40], [0, -300 + s.dent * 90], [180, -290 + s.dent * 40], [352, -300], [388, -170], [360, -40], [180, -22], [0, -14], [-180, -22]], { tension: 0.85 }), s.fill, { edge: 34, inside: line([[-350, -290], [-250, -236]], 9, [s.fill, -12]) + line([[350, -290], [250, -236]], 9, [s.fill, -12]) + line([[-346, -44], [-260, -84]], 9, [s.fill, -12]) + line([[346, -44], [260, -84]], 9, [s.fill, -12]) }), shadow: { w: 760 } }))

  Kit.shoe = Kit.part('shoe', { fill: 'accent', laces: 'light' }, s => ({ art: form(blob([[-250, -40], [-262, -170], [-246, -264], [-150, -280], [-70, -250], [10, -190], [130, -140], [236, -112], [276, -50], [262, -26], [0, -22], [-240, -24]], { tension: 0.8 }), s.fill, { inside: flat(blob([[120, -150], [220, -120], [290, -60], [270, -10], [150, -10], [110, -70]]), [s.fill, 26]) + line([[-250, -150], [-120, -120], [-60, -60]], 14, [s.fill, -20]) }) + [0, 1, 2, 3].map(k => line([[-66 + k * 44, -238 + k * 27], [-22 + k * 44, -196 + k * 24]], 15, s.laces, { straight: true })).join('') + form(box(-268, -44, 552, 44, 20), 'light', { edge: 8 }), shadow: { w: 560 } }))

  Kit.heart = Kit.part('heart', { fill: 'accent', beat: 0, crack: 0 }, s => {
    const k = 1 + 0.09 * max(0, sin(s.beat * PI * 2)) ** 3
    const d = 'M0 0C-60 -60 -250 -190 -250 -320C-250 -400 -190 -446 -128 -446C-66 -446 -22 -408 0 -356C22 -408 66 -446 128 -446C190 -446 250 -400 250 -320C250 -190 60 -60 0 0Z'
    return { art: g(`translate(0 -200) scale(${n1(k * 100) / 100}) translate(0 200)`, form(d, s.fill, { edge: 28, inside: flat(oval(-140, -350, 40, 30), 'light', { opacity: 0.35 }) + (s.crack ? line([[0, -356], [-34, -270], [26, -200], [-26, -140], [14, -80], [0, 0]].slice(0, max(2, Math.ceil(s.crack * 6))), 16, [s.fill, -46], { straight: true }) : '') })), shadow: { w: 200 } }
  })

  Kit.bulb = Kit.part('bulb', { on: 0, fill: '#ffd35c' }, s => {
    const glass = Kit._.blend(c('light', -14), c(s.fill), clamp(s.on))
    const rays = s.on > 0.05 ? many(9, k => { const a = rad(-100 + k * 25 - 90 + 90); const [x, y] = [sin(rad(-120 + k * 30)), -cos(rad(-120 + k * 30))]; return line([[x * 236, -370 + y * 236], [x * lerp(236, 306, s.on), -370 + y * lerp(236, 306, s.on)]], 20, s.fill, { straight: true, opacity: n1(min(1, s.on * 1.4) * 10) / 10 }) + (a ? '' : '') }) : ''
    return { art: rays + form(blob([[-70, -170], [-104, -250], [-176, -350], [-160, -480], [-60, -552], [60, -552], [160, -480], [176, -350], [104, -250], [70, -170]]), glass, { edge: 24, inside: flat(oval(-88, -440, 26, 52), '#ffffff', { opacity: 0.5 }) + line([[-34, -170], [-46, -330], [-16, -372], [0, -330], [16, -372], [46, -330], [34, -170]], 10, s.on > 0.5 ? '#b56a17' : ['metal', -30]) }) + form(box(-74, -176, 148, 40, 14), 'metal') + form(box(-68, -138, 136, 36, 14), 'metal') + form(box(-60, -104, 120, 36, 14), 'metal') + form(blob([[-40, -66], [40, -66], [22, -26], [0, -20], [-22, -26]]), 'dark', { spray: 0 }), shadow: null }
  })

  Kit.battery = Kit.part('battery', { level: 1, fill: null }, s => {
    const col = s.fill || (s.level < 0.26 ? '#d8493f' : s.level < 0.5 ? '#e3a43a' : '#5aa866')
    const h = 540 * clamp(s.level)
    return { art: form(box(-64, -676, 128, 60, 18), 'metal') + form(box(-180, -630, 360, 630, 62), 'dark', { rim: 5, rimLight: 0.55 }) + form(box(-146, -596, 292, 562, 38), ['dark', 14], { edge: -10, spray: 0, rim: 0 }) + (h > 12 ? form(box(-132, -46 - h, 264, h, 28), col) : ''), shadow: { w: 380 } }
  })

  /** A glass jar that fills. level 0 to 1, wave moves the surface. */
  Kit.jar = Kit.part('jar', { level: 0.5, fill: 'accent', wave: 0, inside: '' }, s => {
    const id = Kit._.uid()
    const glass = box(-220, -600, 440, 600, [40, 40, 74, 74])
    const y = -18 - 540 * clamp(s.level)
    const surface = blob([[-230, y], [-110, y + sin(s.wave * 6.3) * 13], [0, y + sin(s.wave * 6.3 + 1.6) * 13], [110, y + sin(s.wave * 6.3 + 3.1) * 13], [230, y]], { open: true })
    return { art: flat(glass, 'light', { opacity: isDark() ? 0.16 : 0.55 }) + `<clipPath id="${id}"><path d="${box(-204, -590, 408, 576, [30, 30, 62, 62])}"/></clipPath><g clip-path="url(#${id})">${s.level > 0.005 ? form(`${surface}L230 20L-230 20Z`, s.fill, { edge: 30 }) + flat(`${surface}L230 ${y + 24}L-230 ${y + 24}Z`, [s.fill, 34]) : ''}${s.inside}</g>` + flat(blob([[-176, -540], [-150, -544], [-152, -300], [-160, -120], [-182, -140]]), '#ffffff', { opacity: 0.4 }) + `<path d="${glass}" fill="none" stroke="${c('light', isDark() ? -30 : -22)}" stroke-width="10"/>` + form(box(-236, -636, 472, 52, 26), ['light', -8]), shadow: { w: 440 } }
  })

  Kit.hourglass = Kit.part('hourglass', { level: 0.5, fill: 'accent', frame: 'wood' }, s => {
    const id = Kit._.uid()
    const glass = blob([[-140, -520], [140, -520], [150, -440], [90, -340], [20, -280], [90, -220], [150, -120], [140, -44], [-140, -44], [-150, -120], [-90, -220], [-20, -280], [-90, -340], [-150, -440]], { tension: 0.8 })
    const l = clamp(s.level)
    return { art: flat(glass, 'light', { opacity: isDark() ? 0.2 : 0.65 }) + `<clipPath id="${id}"><path d="${glass}"/></clipPath><g clip-path="url(#${id})">${form(poly([[-170, -284 - 210 * l], [0, -270 - 200 * l], [170, -284 - 210 * l], [170, -270], [-170, -270]]), s.fill)}${l > 0.01 && l < 0.99 ? flat(box(-6, -290, 12, 250), s.fill) : ''}${l < 0.995 ? form(blob([[-190, -30], [-90, -40 - 150 * (1 - l)], [0, -44 - 190 * (1 - l)], [90, -40 - 150 * (1 - l)], [190, -30], [0, 10]]), s.fill) : ''}</g><path d="${glass}" fill="none" stroke="${c('light', isDark() ? -30 : -24)}" stroke-width="9"/>` + form(box(-186, -566, 372, 50, 18), s.frame) + form(box(-186, -50, 372, 50, 18), s.frame) + form(box(-172, -520, 20, 474, 8), [s.frame, -10]) + form(box(152, -520, 20, 474, 8), [s.frame, -10]), shadow: { w: 390 } }
  })

  Kit.gauge = Kit.part('gauge', { value: 0.3, fill: 'accent', low: 'second' }, s => {
    const R = 330
    const at = (v, r) => [-cos(v * PI) * r, -60 - sin(v * PI) * r]
    const arc = (a, b, r0, r1) => { const n = 16; const o = Array.from({ length: n + 1 }, (_, k) => at(lerp(a, b, k / n), r1)); const i = Array.from({ length: n + 1 }, (_, k) => at(lerp(b, a, k / n), r0)); return `M${[...o, ...i].map(p => p.map(n1).join(' ')).join('L')}Z` }
    const v = clamp(s.value)
    const face = `M${-R - 40} 0L${-R - 40} -60${arc(0, 1, 1, R + 40).replace(/^M/, 'L').split('L').slice(0, 18).join('L')}L${R + 40} 0Z`
    return { art: form(face, 'light', { edge: 24 }) + flat(arc(0, 1, R - 76, R), ['light', -16]) + (v > 0.01 ? form(arc(0, v, R - 76, R), Kit._.blend(c(s.low), c(s.fill), v), { edge: 10, spray: 0.4 }) : '') + many(9, k => line([at(k / 8, R - 100), at(k / 8, R - 118)], 9, ['ink', isDark() ? -60 : 30], { straight: true })) + g(`translate(0 -60) rotate(${n1(-90 + v * 180)})`, flat(poly([[-17, 16], [17, 16], [6, -R + 96], [-6, -R + 96]], 5), '#0e1022', { opacity: 0.14, transform: 'translate(10 8)' }) + form(poly([[-17, 16], [17, 16], [6, -R + 96], [-6, -R + 96]], 5), isDark() ? ['dark', 4] : 'ink', { spray: 0 })) + form(oval(0, -60, 38), isDark() ? ['dark', 4] : 'ink', { spray: 0.3 }), shadow: { w: 760 } }
  })

  const cog = (r, teeth) => { const pts = []; for (let k = 0; k < teeth; k++) for (const [o, q] of [[-0.3, 0.84], [-0.2, 1], [0.2, 1], [0.3, 0.84]]) { const a = ((k + o) / teeth) * 2 * PI; pts.push([sin(a) * r * q, -cos(a) * r * q]) } return poly(pts, r * 0.035) }
  Kit._.cog = cog
  /** Three cogs that turn together. spin: turns of the big one. stuck: jams it. */
  Kit.gears = Kit.part('gears', { spin: 0, fill: 'accent', other: 'second' }, s => {
    const one = (x, y, r, teeth, a, fill) => g(`translate(${x} ${y})`, `<g transform="rotate(${n1(a)})">${flat(cog(r, teeth), fill)}</g>` + `<g transform="rotate(${n1(a)})">${line(cog(r, teeth), 5, [fill, -18])}</g>` + form(oval(0, 0, r * 0.66), [fill, 8], { edge: r * 0.05 }) + `<g transform="rotate(${n1(a)})">${many(4, k => flat(oval(sin((k * PI) / 2) * r * 0.4, cos((k * PI) / 2) * r * 0.4, r * 0.1), [fill, -26]))}</g>` + form(oval(0, 0, r * 0.18), 'metal', { spray: 0 }))
    return { art: one(-130, -270, 236, 16, s.spin * 360, s.fill) + one(196, -430, 148, 10, -s.spin * 576 + 14, s.other) + one(212, -140, 134, 9, -s.spin * 640 + 6, 'metal'), shadow: null }
  })

  /** Old kitchen scales. tilt: -1 left side down, 1 right side down. left, right: markup standing on each pan at 0,0. */
  Kit.balance = Kit.part('balance', { tilt: 0, fill: 'accent', left: '', right: '' }, s => {
    const a = clamp(s.tilt, -1, 1) * 15
    const end = k => [k * 320 * cos(rad(a)), -560 + k * 320 * sin(rad(a))]
    const pan = k => { const [x, y] = end(k); return line([[x, y], [x - 118, y + 236]], 6, ['metal', -20], { straight: true }) + line([[x, y], [x + 118, y + 236]], 6, ['metal', -20], { straight: true }) + g(`translate(${n1(x)} ${n1(y + 238)})`, (k < 0 ? s.left : s.right) + form(blob([[-142, -4], [142, -4], [104, 36], [0, 52], [-104, 36]]), s.fill)) }
    return { art: form(poly([[-20, -560], [20, -560], [30, -40], [-30, -40]], 8), 'metal') + form(blob([[-190, 0], [-150, -40], [0, -58], [150, -40], [190, 0], [0, 6]]), 'metal') + pan(-1) + pan(1) + tube([end(-1), [0, -572], end(1)], [22, 40, 22], 'metal', { corner: 90 }) + form(oval(0, -566, 32), s.fill), shadow: { w: 420 } }
  })

  /** Dominoes that knock each other over. fall: 0 all up, 1 all down. big: the last one is this much taller. */
  Kit.dominoes = Kit.part('dominoes', { n: 7, fall: 0, fill: 'accent', last: 'second', big: 1.7 }, s => {
    const gap = 820 / s.n
    return { art: Array.from({ length: s.n }, (_, i) => s.n - 1 - i).map(k => { const end = k === s.n - 1; const h = lerp(210, 210 * s.big, (k / max(1, s.n - 1)) ** 2); const p = clamp(s.fall * (s.n + 1.4) - k); const a = p * p * (end ? 88 : 66); return g(`translate(${n1(-410 + gap * (k + 0.45))} 0) rotate(${n1(a)})`, form(box(-46, -h, 46, h, 10), end ? s.last : [s.fill, k % 2 ? 0 : 8])) }).join(''), shadow: { w: 880 } }
  })

  // How high and how wide each thing is on the tower, and how it is drawn there.
  const PILE = {
    shoe: [210, 420, o => Kit.shoe({ ...o, scale: 0.76, fill: 'second' })], book: [84, 430, o => Kit.book({ ...o, flat: true, scale: 1 })], books: [168, 430, o => Kit.book({ ...o, flat: true, fill: 'second' }) + Kit.book({ ...o, x: 14, y: -84, flat: true, scale: 0.92 })],
    mug: [204, 270, o => Kit.mug({ ...o, scale: 0.8, fill: 'light' })], cup: [290, 176, o => Kit.cup({ ...o, scale: 0.6 })], clock: [348, 300, o => Kit.clock({ ...o, bells: true, scale: 0.54 })], phone: [56, 380, o => form(box(-190, -56, 380, 56, 20), 'dark', { rim: 4, rimLight: 0.6 }) + flat(box(-150, -56, 300, 9, 4), 'accent')],
    stone: [234, 320, o => Kit.stone({ ...o, scale: 0.6 })], letter: [240, 360, o => Kit.letter({ ...o, scale: 0.6 })], coin: [138, 260, o => Kit.coin({ ...o, n: 3 })], heart: [214, 240, o => Kit.heart({ ...o, scale: 0.48 })], brain: [250, 300, o => Kit.brain({ ...o, scale: 0.5 })], house: [260, 250, o => Kit.thing({ ...o, scale: 0.42, shape: 'house' })],
    pillow: [168, 430, o => Kit.pillow({ ...o, scale: 0.56 })], laptop: [240, 420, o => Kit.laptop({ ...o, scale: 0.47 })], calendar: [270, 240, o => Kit.calendar({ ...o, scale: 0.46, done: 12 })], plant: [330, 200, o => Kit.plant({ ...o, scale: 0.47 })], dumbbell: [120, 420, o => Kit.dumbbell({ ...o, scale: 0.7 })], block: [180, 300, o => form(box(-150, -180, 300, 180, 24), 'second')],
  }
  /** Real things piled up. sway: -1 to 1 leans it. fall: 0 standing to 1 on the floor. items: from the bottom up. */
  Kit.tower = Kit.part('tower', { items: ['shoe', 'book', 'mug', 'clock'], sway: 0, fall: 0, up: 9 }, s => {
    const list = s.items.map(name => PILE[name] || PILE.block)
    const total = list.length
    const r = Kit.random(total * 7 + 3)
    let y = 0
    const art = list.map(([h, w, draw], k) => {
      const base = -y
      y += h
      const side = k % 2 ? 1 : -1
      const far = k ? side * (150 + (k / max(1, total - 1)) * 170) : 0
      const flatThing = w > h * 1.8
      const turn = k ? side * (flatThing ? 6 + r() * 12 : 62 + r() * 34) : 0
      const [co, si] = [abs(cos(rad(turn))), abs(sin(rad(turn)))]
      // The top goes first and flies furthest; the bottom one stays where it is.
      const wait = (1 - k / total) * 0.25
      const f = clamp((s.fall - wait) / (1 - wait))
      const lean = s.sway * k * 17
      const tilt = s.sway * (k + 1) * 1.6
      const grown = clamp(s.up - k)
      if (grown <= 0) return ''
      const middle = lerp(base - h / 2, -(co * h + si * w) / 2 + 4, f * f) - (1 - grown) ** 2 * 420 - (k ? sin(f * PI) * 60 : 0)
      return g(`translate(${n1(lean + (far - lean) * f)} ${n1(middle)}) rotate(${n1(tilt + (turn - tilt) * f)})`, `<g opacity="${n1(min(1, grown * 4) * 10) / 10}">${g(`translate(0 ${h / 2})`, draw({ x: 0, y: 0, shadow: 0 }))}</g>`)
    })
    return { art: art.join(''), shadow: { w: lerp(400, 800, s.fall) } }
  })

  /** Steps that climb to the right. done: how many are in colour. Step k (from 1) has its top at y - k * 620 / n. */
  Kit.stairs = Kit.part('stairs', { n: 5, done: 0, fill: 'accent', base: null, w: 860, h: 600 }, s => ({ art: Array.from({ length: s.n }, (_, i) => s.n - 1 - i).map(k => { const [w, h] = [s.w / s.n, (s.h / s.n) * (k + 1)]; const x = -s.w / 2 + k * w; const p = clamp(s.done - k); const b = s.base || (isDark() ? 'mid' : ['ground', -16]); return form(box(x, -h, s.w / 2 - x, h, [10, 10, 0, 0]), b, { edge: 0, rim: 5, spray: 0.35 }) + (p > 0 ? form(box(x, -h, w * p, 30, 10), s.fill, { spray: 0.3 }) : '') }).join(''), shadow: { w: s.w } }))

  /** Tall solid columns. values: 0 to 1 each. on: which one is in colour. */
  Kit.bars = Kit.part('bars', { values: [0.3, 0.5, 0.9], on: -1, fill: 'accent', rest: 'second', w: 760, h: 700 }, s => ({ art: s.values.map((v, k) => { const w = s.w / s.values.length; const h = max(8, s.h * v); const lit = s.on < 0 ? k === s.values.length - 1 : k === round(s.on); return form(box(-s.w / 2 + k * w + w * 0.1, -h, w * 0.8, h, [22, 22, 4, 4]), lit ? s.fill : s.rest, { edge: 20 }) }).join(''), shadow: { w: s.w } }))

  /** A path that draws itself through points (frame coordinates). draw: 0 to 1. arrow: a head at the moving end. */
  Kit._.partLine = (points, share, width, color, o = {}) => {
    const p = clamp(share)
    if (p < 0.004) return ''
    const all = walkPath(blob(points, { open: true }), 90, false)
    const end = p * 89
    const cut = all.slice(0, floor(end) + 1)
    const [a, b] = [all[floor(end)], all[min(89, floor(end) + 1)]]
    cut.push([lerp(a[0], b[0], end % 1), lerp(a[1], b[1], end % 1)])
    const d = `M${cut.map(q => q.map(n1).join(' ')).join('L')}`
    const tip = cut[cut.length - 1]
    const from = cut[max(0, cut.length - 4)]
    const ang = (Math.atan2(tip[1] - from[1], tip[0] - from[0]) * 180) / PI
    return line(d, width, color, { dash: o.dash }) + (o.arrow ? g(`translate(${n1(tip[0])} ${n1(tip[1])}) rotate(${n1(ang)})`, flat(poly([[-width * 0.6, -width * 1.9], [width * 2.6, 0], [-width * 0.6, width * 1.9]], width * 0.5), color)) : '')
  }
  Kit.path = Kit.part('path', { points: [[200, 900], [540, 700], [880, 900]], draw: 1, width: 26, color: 'accent', arrow: false, dash: null, bed: null, x: 0, y: 0 }, s => (s.bed ? line(s.points, s.width + 26, s.bed) : '') + Kit._.partLine(s.points, s.draw, s.width, s.color, s))

  Kit.letter = Kit.part('letter', { open: 0, fill: 'light', seal: 'accent', paper: 'light' }, s => {
    const o = clamp(s.open)
    const flap = lerp(-1, 1, o)
    return { art: form(box(-300, -400, 600, 400, 20), [s.fill, -22]) + (o > 0.5 ? form(poly([[-296, -396], [296, -396], [0, -396 - 220 * flap]], 16), [s.fill, -14]) + form(box(-250, -380 - 330 * (o - 0.5) * 2, 500, 400, 10), s.paper, { inside: many(6, k => flat(box(-200, -330 - 330 * (o - 0.5) * 2 + k * 44, [400, 360, 390, 300, 380, 200][k], 14, 7), ['ink', isDark() ? -40 : 40], { opacity: 0.4 })) }) : '') + form(poly([[-300, -390], [0, -170], [300, -390], [300, -16], [284, 0], [-284, 0], [-300, -16]], 14), s.fill) + line([[-290, -10], [-60, -200]], 6, [s.fill, -16], { straight: true }) + line([[290, -10], [60, -200]], 6, [s.fill, -16], { straight: true }) + (o <= 0.5 ? form(poly([[-296, -396], [296, -396], [0, -396 - 220 * flap]], 16), [s.fill, -6]) + (o < 0.1 ? form(oval(0, -180, 44), s.seal) : '') : ''), shadow: { w: 600 } }
  })

  /** Something said out loud. The tail points down at x, y. text in one or two short lines, or draw: markup around 0,0. */
  Kit.bubble = Kit.part('bubble', { text: '', draw: '', w: 460, h: 230, fill: 'light', ink: null, size: 62, side: 1, thought: false, x: 540, y: 520 }, s => {
    const cy = -s.h / 2 - 70
    const cx = s.side * s.w * 0.22
    const lines = String(s.text).split('|')
    const tail = s.thought ? form(oval(6 * s.side, -34, 18), s.fill, { spray: 0 }) + form(oval(0, 0, 10), s.fill, { spray: 0 }) : flat(poly([[-s.side * 2, 0], [s.side * 18, -92], [s.side * 88, -92]], 8), s.fill)
    return tail + form(box(cx - s.w / 2, cy - s.h / 2, s.w, s.h, min(s.h / 2, 90)), s.fill, { spray: 0.4 }) + (s.draw ? g(`translate(${n1(cx)} ${n1(cy)})`, s.draw) : lines.map((t, k) => words(cx, cy + s.size * 0.36 + (k - (lines.length - 1) / 2) * s.size * 1.12, s.size, t, s.ink || (isDark() ? ['dark', 6] : 'ink'))).join(''))
  })

  Kit.plant = Kit.part('plant', { grown: 1, fill: 'leaf', pot: 'accent', wilt: 0 }, s => {
    const p = clamp(s.grown, 0, 1.2)
    const h = 420 * p
    const bend = s.wilt * 120
    const stem = k => [sin(k * 2.4) * 14 + bend * k * k, -190 - h * k + s.wilt * 150 * k * k]
    const leaf = (k, side) => { const q = clamp((p - k * 0.8) / 0.25); if (q <= 0) return ''; const [x, y] = stem(k); return g(`translate(${n1(x)} ${n1(y)}) rotate(${n1(side * (58 + s.wilt * 60) - k * 14 * side)}) scale(${n1(q * (1 - k * 0.25) * 100) / 100})`, form(blob([[0, 6], [-52, -70], [-34, -160], [0, -206], [34, -160], [52, -70]]), [s.fill, side > 0 ? -8 : 6], { inside: line([[0, 0], [0, -180]], 6, [s.fill, -26]) })) }
    return { art: (p > 0.02 ? line([0, 0.25, 0.5, 0.75, 1].map(stem), 16, [s.fill, -20]) + [0.15, 0.32, 0.5, 0.68, 0.86].map((k, i) => leaf(k, i % 2 ? 1 : -1)).join('') + (p > 0.9 ? g(`translate(${stem(1).map(n1).join(' ')})`, form(blob([[0, 8], [-34, -50], [0, -130], [34, -50]]), [s.fill, 14])) : '') : '') + flat(oval(0, -196, 132, 24), '#4a342c') + form(poly([[-146, -200], [146, -200], [108, 0], [-108, 0]], 16), s.pot) + form(box(-162, -226, 324, 56, 16), [s.pot, 8]), shadow: { w: 260 } }
  })

  Kit.tree = Kit.part('tree', { fill: 'leaf', leaves: 1, sway: 0 }, s => ({ art: tube([[0, 0], [6, -300], [0, -480]], [76, 48, 20], 'wood', { cap: 0.1 }) + tube([[4, -260], [90, -380]], [30, 16], 'wood') + tube([[0, -300], [-86, -420]], [30, 16], 'wood') + (s.leaves > 0.02 ? g(`translate(0 -480) rotate(${n1(sin(s.sway * PI * 2) * 2)}) scale(${n1(s.leaves * 100) / 100})`, form(blob([[-250, 40], [-270, -90], [-170, -200], [-60, -300], [80, -296], [200, -200], [270, -70], [220, 60], [80, 100], [-100, 106]]), s.fill, { edge: 40, inside: flat(oval(-90, -140, 110, 80), [s.fill, 16], { opacity: 0.6 }) + flat(oval(110, -60, 80, 56), [s.fill, 16], { opacity: 0.4 }) })) : ''), shadow: { w: 360 } }))

  Kit.key = Kit.part('key', { fill: '#e8b23c' }, s => ({ art: g('translate(0 -90)', form(box(-60, -20, 330, 40, 12), s.fill) + form(box(180, 10, 34, 70, 6), s.fill) + form(box(232, 10, 34, 52, 6), s.fill) + form(oval(-150, 0, 110) + 'M-150 -46C-124.6 -46 -104 -25.4 -104 0C-104 25.4 -124.6 46 -150 46C-175.4 46 -196 25.4 -196 0C-196 -25.4 -175.4 -46 -150 -46Z', s.fill)), shadow: null }))

  Kit.lock = Kit.part('lock', { open: 0, fill: 'accent' }, s => ({ art: `<path d="M-110 ${-300 - 90 * s.open}V${-390 - 90 * s.open}C-110 ${-560 - 90 * s.open} 110 ${-560 - 90 * s.open} 110 ${-390 - 90 * s.open}V${n1(lerp(-290, -420, s.open))}" fill="none" stroke="${c('metal')}" stroke-width="56" stroke-linecap="butt"/>` + form(box(-200, -330, 400, 330, 54), s.fill) + flat(oval(0, -190, 36), [s.fill, -46]) + flat(poly([[-16, -180], [16, -180], [28, -88], [-28, -88]], 6), [s.fill, -46]), shadow: { w: 400 } }))

  /** A barbell seen from the front, 960 wide. The bar is at y - 130. plates: 1 to 3 on each side. */
  Kit.barbell = Kit.part('barbell', { plates: 2, fill: 'accent' }, s => ({ art: form(box(-480, -142, 960, 24, 12), 'metal') + [-1, 1].map(k => many(s.plates, i => { const j = s.plates - 1 - i; const h = 260 - j * 44; return form(box(k * (300 + j * 54) - 24, -130 - h / 2, 48, h, 16), j ? ['dark', 12] : s.fill) }) + form(box(k * 262 - 12, -160, 24, 60, 8), 'metal')).join(''), shadow: { w: 840 } }))
  Kit.dumbbell = Kit.part('dumbbell', { fill: 'dark' }, s => ({ art: form(box(-190, -112, 380, 44, 18), 'metal') + [-1, 1].map(k => form(box(k * 190 - 46, -174, 92, 168, 26), s.fill, { rim: 4, rimLight: 0.6 }) + form(box(k * 262 - 28, -146, 56, 112, 20), [s.fill, 10], { rim: 4, rimLight: 0.6 })).join(''), shadow: { w: 600 } }))

  /** Rain over the whole picture. fall: moves it, about 1 a second. */
  Kit.rain = Kit.part('rain', { n: 60, fall: 0, slant: 0.18, color: 'light', opacity: 0.5, top: 0, bottom: 1200, x: 0, y: 0 }, s => { const h = s.bottom - s.top; const r = Kit.random(41); return many(s.n, () => { const near = 0.6 + r() * 0.6; const y = s.top - 90 + ((r() * (h + 90) + s.fall * 1500 * near) % (h + 90)); const x = r() * 1320 - 60 - (y - s.top) * s.slant; return line([[x, y], [x - 60 * near * s.slant, y + 62 * near]], 6 * near, s.color, { straight: true, opacity: n1(s.opacity * near * 10) / 10 }) }) })
  Kit.cloud = Kit.part('cloud', { fill: 'light', x: 540, y: 420 }, s => form(blob([[-270, 0], [-310, -70], [-240, -140], [-160, -140], [-110, -230], [20, -250], [110, -180], [200, -180], [290, -100], [280, -20], [200, 6], [0, 10]]), s.fill, { edge: 34 }))
  Kit.sun = Kit.part('sun', { fill: '#ffcf6b', r: 130, moon: 0, x: 780, y: 420 }, s => { if (s.moon < 0.02) return form(oval(0, 0, s.r), s.fill, { edge: 14, spray: 0.6 }); const id = Kit._.uid(); return `<clipPath id="${id}" clip-rule="evenodd"><path clip-rule="evenodd" d="M-999 -999H999V999H-999Z${oval(s.r * lerp(1.9, 0.5, s.moon), -s.r * 0.24, s.r * 0.86)}"/></clipPath><g clip-path="url(#${id})">${form(oval(0, 0, s.r), Kit._.blend(c(s.fill), '#f4efdc', s.moon), { edge: 10, spray: 0.4 })}</g>` })

  // ---------------------------------------------------------------- one thing that turns into another

  // Outlines around 0,0 (the foot), and the details that show once the shape is at rest.
  const SHAPES = {
    circle: [() => oval(0, -300, 300), () => ''],
    square: [() => box(-280, -560, 560, 560, 60), () => ''],
    bar: [() => box(-110, -700, 220, 700, [24, 24, 6, 6]), () => ''],
    plank: [() => box(-420, -130, 840, 130, 40), () => ''],
    clock: [() => oval(0, -300, 300), () => flat(oval(0, -300, 246), 'light') + many(12, k => line([[sin((k * PI) / 6) * 222, -300 - cos((k * PI) / 6) * 222], [sin((k * PI) / 6) * (k % 3 ? 200 : 184), -300 - cos((k * PI) / 6) * (k % 3 ? 200 : 184)]], k % 3 ? 8 : 14, ['dark', 10], { straight: true })) + line([[0, -300], [-96, -384]], 22, ['dark', 4], { straight: true }) + line([[0, -300], [70, -458]], 14, ['dark', 4], { straight: true })],
    phone: [() => box(-190, -780, 380, 780, 58), s => flat(box(-166, -756, 332, 732, 40), s.screen || 'light') + flat(box(-44, -740, 88, 24, 12), ['dark', 0])],
    bed: [() => blob([[-440, -360], [-396, -380], [-384, -250], [-300, -300], [-200, -270], [0, -280], [240, -270], [372, -250], [400, -240], [436, -230], [440, -110], [436, -4], [396, -4], [388, -70], [0, -74], [-388, -70], [-396, -4], [-440, -4]], { tension: 0.6 }), s => form(blob([[-370, -210], [-360, -270], [-290, -286], [-216, -268], [-210, -210], [-290, -196]]), 'light') + flat(box(-390, -116, 780, 14), [s.fill, -26])],
    house: [() => poly([[-300, -330], [0, -620], [300, -330], [300, 0], [-300, 0]], 22), s => flat(box(-60, -210, 120, 210, [12, 12, 0, 0]), [s.fill, -36]) + flat(box(-220, -260, 110, 110, 10), 'light') + flat(box(110, -260, 110, 110, 10), 'light')],
    heart: [() => 'M0 0C-60 -60 -310 -190 -310 -400C-310 -500 -190 -560 -128 -560C-66 -560 -22 -512 0 -448C22 -512 66 -560 128 -560C190 -560 310 -500 310 -400C310 -190 60 -60 0 0Z', () => flat(oval(-170, -430, 50, 36), 'light', { opacity: 0.4 })],
    coin: [() => oval(0, -280, 280), s => flat(oval(0, -280, 222), [s.fill, 16]) + words(0, -180, 280, '$', [s.fill, -34], { weight: 800 })],
    book: [() => box(-230, -620, 460, 620, [10, 30, 30, 10]), s => flat(box(-230, -620, 56, 620), [s.fill, -20]) + flat(box(-110, -500, 260, 34, 17), 'light') + flat(box(-110, -440, 170, 24, 12), 'light', { opacity: 0.7 })],
    door: [() => box(-210, -820, 420, 820, [12, 12, 0, 0]), s => form(box(-150, -760, 300, 330, 12), [s.fill, -12], { edge: -8 }) + form(box(-150, -370, 300, 300, 12), [s.fill, -12], { edge: -8 }) + form(oval(160, -400, 19), 'light')],
    cloud: [() => blob([[-330, -60], [-380, -170], [-290, -270], [-180, -270], [-120, -390], [40, -410], [150, -310], [260, -310], [370, -190], [350, -70], [240, -30], [0, -24]]), () => ''],
    drop: [() => blob([[0, -640], [-60, -500], [-190, -330], [-210, -180], [-120, -40], [0, -10], [120, -40], [210, -180], [190, -330], [60, -500]]), () => flat(oval(-96, -210, 30, 62), 'light', { opacity: 0.5 })],
    bulb: [() => blob([[-90, -10], [-96, -170], [-160, -270], [-220, -400], [-170, -560], [0, -640], [170, -560], [220, -400], [160, -270], [96, -170], [90, -10]], { tension: 0.9 }), s => flat(box(-90, -160, 180, 170, 20), ['metal', 0]) + line([[-90, -110], [90, -100]], 10, ['metal', -26]) + line([[-90, -60], [90, -50]], 10, ['metal', -26]) + line([[-40, -160], [-54, -330], [0, -300], [54, -330], [40, -160]], 11, [s.fill, -40])],
    star: [() => poly(Array.from({ length: 10 }, (_, k) => [sin((k * PI) / 5) * (k % 2 ? 150 : 330), -310 - cos((k * PI) / 5) * (k % 2 ? 150 : 330)]), 34), () => ''],
    mountain: [() => blob([[-440, 0], [-300, -200], [-190, -340], [-110, -500], [-10, -660], [90, -470], [180, -400], [300, -200], [440, 0]], { tension: 0.5 }), () => flat(blob([[-96, -520], [-10, -660], [76, -490], [40, -510], [6, -450], [-40, -500]], { tension: 0.5 }), 'light')],
    speech: [() => blob([[-360, -400], [-330, -560], [-150, -640], [120, -640], [320, -560], [360, -400], [310, -240], [120, -170], [-80, -170], [-190, -20], [-210, -190], [-320, -250]], { tension: 0.9 }), () => many(3, k => flat(oval(-130 + k * 130, -405, 34), 'light'))],
    brain: [() => blob([[-330, -280], [-310, -430], [-200, -540], [-60, -590], [100, -580], [240, -510], [330, -390], [330, -260], [240, -170], [120, -150], [60, -60], [-20, -110], [-180, -120], [-290, -170]]), s => [[[-260, -380], [-170, -410], [-140, -330], [-60, -340]], [[-150, -500], [-70, -460], [0, -520], [70, -480]], [[-240, -250], [-140, -250], [-90, -190], [0, -210]], [[0, -400], [80, -380], [100, -300], [190, -320]], [[150, -500], [190, -430], [270, -400]]].map(f => line(f, 20, [s.fill, -22])).join('')],
    cup: [() => poly([[-190, -420], [190, -420], [160, -60], [120, 0], [-120, 0], [-160, -60]], 40), s => flat(oval(0, -392, 160, 24), '#5b3a29')],
    battery: [() => poly([[-80, -700], [80, -700], [90, -640], [200, -640], [200, 0], [-200, 0], [-200, -640], [-90, -640]], 26), s => flat(box(-160, -300, 320, 262, 22), [s.fill, 30])],
    flame: [() => blob([[0, -660], [-40, -520], [-170, -380], [-220, -220], [-150, -60], [0, 0], [150, -60], [220, -220], [170, -350], [110, -430], [70, -540]]), () => flat(blob([[0, -340], [-80, -200], [-60, -70], [0, -30], [70, -80], [80, -190]]), '#ffe08a')],
    pencil: [() => poly([[-60, -700], [60, -700], [60, -130], [0, 0], [-60, -130]], 10), s => flat(box(-60, -700, 120, 70), 'accent') + flat(poly([[-60, -130], [60, -130], [0, 0]]), '#f0d3a8') + flat(poly([[-18, -40], [18, -40], [0, 0]]), 'dark')],
  }
  const N = 168
  const ringed = new Map()
  /** The outline as evenly spaced points, always clockwise and starting at the top, so two shapes match up. */
  function ring(d) {
    if (ringed.has(d)) return ringed.get(d)
    let p = walkPath(d, N, true)
    let area = 0
    p.forEach((q, k) => (area += q[0] * p[(k + 1) % N][1] - p[(k + 1) % N][0] * q[1]))
    if (area < 0) p = [...p].reverse()
    const b = bounds(d)
    let best = 0
    p.forEach((q, k) => { if (abs(q[0] - b.x - b.w / 2) * 0.6 + (q[1] - b.y) < abs(p[best][0] - b.x - b.w / 2) * 0.6 + (p[best][1] - b.y)) best = k })
    p = [...p.slice(best), ...p.slice(0, best)]
    ringed.set(d, p)
    return p
  }
  const outline = v => (typeof v === 'object' && v ? null : SHAPES[v] ? SHAPES[v][0]() : /^[Mm]/.test(v) ? v : SHAPES.circle[0]())
  const ringOf = v => { if (typeof v !== 'object') return ring(outline(v)); const [a, b] = [ringOf(v.from), ringOf(v.to)]; return a.map((q, k) => [lerp(q[0], b[k][0], v.t), lerp(q[1], b[k][1], v.t)]) }
  /** One solid thing that can become another: Kit.go(tl, id, { shape: 'clock' }). shape: a name, or your own path text. */
  Kit.thing = Kit.part('thing', { shape: 'circle', fill: 'accent', screen: null, w: 1 }, s => {
    const moving = typeof s.shape === 'object'
    const d = moving ? `M${ringOf(s.shape).map(q => q.map(n1).join(' ')).join('L')}Z` : outline(s.shape)
    const detail = (name, p) => (SHAPES[name] && p > 0.01 ? `<g opacity="${n1(clamp(p) * 100) / 100}">${SHAPES[name][1](s)}</g>` : '')
    const inside = moving ? detail(s.shape.from, 1 - s.shape.t * 3.2) + detail(s.shape.to, (s.shape.t - 0.68) * 3.2) : detail(s.shape, 1)
    return { art: form(d, s.fill, { inside, edge: 30 }), shadow: { w: bounds(d).w } }
  })
  Kit.shapes = Object.keys(SHAPES)
  Kit._.screens = Object.keys(SCREENS)
})()

// Places: they fill the whole frame, in quiet steps of the ground colour, so the subject stands out. Everything
// stands on y 1180. Layers further away carry data-depth, so the camera moves them less.
;(function () {
  const Kit = window.Kit
  const { c, form, field, flat, line, words, box, oval, blob, poly, ray, wall } = Kit
  const { lerp, clamp, n1, many, isDark, blend } = Kit._
  const { sin, cos, PI, abs, max, min, floor } = Math
  const land = n => blend(Kit.land(n), c('second'), clamp(abs(n) / (isDark() ? 90 : 75), 0, 0.3))
  const far = (depth, body) => `<g data-depth="${depth}">${body}</g>`
  const quiet = (k, body) => `<g opacity="${k}">${body}</g>`
  /** The ground with a little of a stronger colour in it. */
  const tint = (name, k, step = 0) => blend(wall(step), c(name), k * (isDark() ? 1.25 : 1))
  const all = fill => flat('M-1200 -1200H2280V3200H-1200Z', fill)

  /** Sun through a window, lying on the wall: four panes, leaning. */
  const panes = (x, y, s, k) => many(4, i => { const [a, b] = [i % 2, floor(i / 2)]; const at = (u, v) => [x + (u * 210 + v * 0.42 * 260) * s, y + (v * 260 + u * 30) * s]; const [u0, v0, u1, v1] = [a * 1.06, b * 1.05, a * 1.06 + 1, b * 1.05 + 1]; return ray(poly([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]), k, isDark() ? '#cdd8ee' : '#fff6de') })
  /** A wall, a skirting board and a wooden floor. */
  const room = (s, floorTone = -10, wood = tint('wood', 0.3, floorTone)) =>
    all(wall(0)) + field(box(-1200, -1200, 3480, 2290), wall(0), { shade: 0.55 }) + (s.light ? panes(120, 250, 1.35, (isDark() ? 0.16 : 0.75) * s.light) : '') +
    field(box(-1200, 1084, 3480, 2000), wood, { shade: 0.9 }) + many(13, k => line([[540 + (k - 6) * 150, 1090], [540 + (k - 6) * 420, 1920]], 5, c(wood, isDark() ? 9 : -7), { straight: true })) +
    form(box(-1200, 1046, 3480, 42, 4), wall(6), { edge: 5, spray: 0 }) + flat(box(-1200, 1088, 3480, 16), '#0e1022', { opacity: 0.1 })
  /** A worktop that things stand on, seen from the front, with drawers under it. */
  const top = (tone, front, knobs, s) =>
    s.floor
      ? form(box(-1200, 700, 3480, 390), front, { edge: 0, rim: 0, spray: 0.3 }) + (knobs ? [-60, 180, 420, 660, 900, 1140].map(x => form(box(x, 768, 224, 300, 12), front, { edge: 6, spray: 0.3 })).join('') : many(16, k => flat(box(-60 + k * 80, 740, 5, 350), '#0e1022', { opacity: 0.1 }))) + flat(box(-1200, 742, 3480, 14), '#0e1022', { opacity: 0.14 }) + form(box(-1200, 690, 3480, 52, 6), tone, { edge: 10, spray: 0.4 }) + field(box(-1200, 1084, 3480, 2000), tint('wood', 0.3, -10), { shade: 0.9 }) + many(5, k => line([[-300, 1150 + k * k * 34 + k * 60], [1400, 1150 + k * k * 34 + k * 60]], 5, '#0e1022', { straight: true, opacity: 0.08 })) + flat(box(-1200, 1084, 3480, 16), '#0e1022', { opacity: 0.1 })
      : bench(tone, front, knobs)
  const bench = (tone, front, knobs) =>
    field(box(-1200, 1206, 3480, 1900), front, { shade: 0.7 }) + (knobs ? [-560, -120, 320, 760, 1200].map(x => form(box(x, 1270, 400, 620, 16), front, { edge: 8, spray: 0.4 }) + flat(box(x + 150, 1318, 100, 14, 7), 'metal', { opacity: 0.8 })).join('') : '') +
    flat(box(-1200, 1206, 3480, 26), '#0e1022', { opacity: 0.14 }) + form(box(-1200, 1132, 3480, 78, 6), tone, { edge: 14, spray: 0.7 })
  const shelf = (x, y, w, items) => form(box(x, y, w, 20, 6), wall(-20), { spray: 0.3 }) + flat(box(x + 10, y + 20, w - 20, 12), '#0e1022', { opacity: 0.1 }) + items
  const books = (x, y, n, seed) => { const r = Kit.random(seed); let at = x; return many(n, () => { const w = 22 + r() * 20; const h = 92 + r() * 52; const col = [wall(-14), wall(-26), wall(-34), blend(wall(-20), c('second'), 0.4), blend(wall(-14), c('accent'), 0.3)][floor(r() * 5)]; const out = form(box(at, y - h, w, h, 4), col, { spray: 0.4, edge: 4 }); at += w + 3; return out }) }
  const frame = (x, y, w, h) => form(box(x, y, w, h, 6), wall(-22), { edge: 5, spray: 0.3 }) + flat(box(x + 16, y + 16, w - 32, h - 32), wall(10)) + flat(blob([[x + 16, y + h * 0.7], [x + w * 0.35, y + h * 0.45], [x + w * 0.7, y + h * 0.66], [x + w - 16, y + h * 0.5], [x + w - 16, y + h - 16], [x + 16, y + h - 16]], { tension: 0.5 }), wall(-10))
  const winAt = (s, x, y, k) => (s.window === 'none' ? '' : quiet(isDark() ? 0.85 : 0.72, Kit.window({ x: s.window === 'left' ? 1080 - x : x, y, scale: k, day: s.day, rain: s.rain, fall: s.fall, fill: wall(12), curtains: s.curtains === false ? '' : tint('second', 0.62, -10) })))
  const house = (x, y, w, h, tone, seed, lit) => { const r = Kit.random(seed); const cols = max(1, floor(w / 62)); const rows = max(1, floor((h - 50) / 88)); return form(box(x, y - h, w, h + 6, 6), tone, { edge: 14, spray: 0.7 }) + many(cols * rows, k => { const on = r() < lit; return flat(box(x + 22 + (k % cols) * ((w - 28) / cols), y - h + 34 + floor(k / cols) * 88, 32, 46, 4), on ? blend(tone, '#ffd98a', 0.75) : blend(tone, c('ink'), 0.12)) }) }
  const skyline = s => {
    const lit = s.day < 0.4 ? 0.5 : 0.08
    return far(0.35, [[-260, 420, 240], [-10, 560, 200], [200, 460, 230], [440, 640, 190], [640, 500, 240], [890, 600, 210], [1110, 440, 260]].map(([x, h, w], k) => house(x, 1060, w, h, land(-7), 31 + k, lit * 0.6)).join('')) + far(0.6, [[-330, 300, 330], [40, 380, 250], [300, 270, 280], [600, 400, 260], [870, 310, 300], [1180, 380, 300]].map(([x, h, w], k) => house(x, 1072, w, h, land(-15), 51 + k, lit)).join(''))
  }
  const puff = k => (isDark() ? blend(land(6), c('light'), k) : blend(c('ground'), '#ffffff', 0.55 + k))
  const heavens = s => { if (s.day > 0.4) return ''; const r = Kit.random(77); return many(34, k => flat(oval(r() * 1160 - 40, 40 + r() * 640, 2 + r() * 3.4), 'light', { opacity: n1(5 + r() * 4) / 10 })) }
  const drops = s => (s.rain ? Kit.rain({ n: 70 * s.rain, fall: s.fall, opacity: 0.55, color: isDark() ? '#b9cbe0' : blend(c('ground'), c('ink'), 0.45) }) : '')
  const disc = s => quiet(0.95, Kit.sun({ x: s.sunX, y: s.day < 0.3 ? 400 : lerp(900, 360, clamp((s.day - 0.3) * 2)), r: 140, moon: s.day < 0.3 ? 1 : 0, fill: isDark() ? '#f2e3b8' : blend(c('ground', 60), '#ffcf6b', 0.6) }))

  const PLACES = {
    plain: s => all(wall(0)) + field(box(-1200, -1200, 3480, 2290), wall(0), { shade: 0.55 }) + (s.shape === 'none' ? '' : field(s.shape === 'circle' ? oval(540, 640, 420) : s.shape === 'half' ? box(-1200, -1200, 1740, 2300) : box(150, 190, 780, 1000, [390, 390, 0, 0]), s.fill ? c(s.fill) : tint('second', 0.24), { shade: 0.6 })) + field(box(-1200, 1084, 3480, 2000), wall(-9), { shade: 0.7 }) + flat(box(-1200, 1084, 3480, 5), wall(-16)),
    room: s => room(s) + winAt(s, 800, 760, 0.72) + frame(s.window === 'left' ? 740 : 130, 330, 210, 260),
    bedroom: s => room(s) + winAt(s, 790, 780, 0.8) + (s.window === 'left' ? frame(650, 360, 170, 210) + frame(840, 420, 130, 150) : frame(110, 360, 170, 210) + frame(300, 420, 130, 150)) + flat(oval(540, 1300, 560, 130), tint('accent', 0.42)) + flat(oval(540, 1300, 500, 108), tint('accent', 0.28)) + flat(oval(540, 1300, 400, 82), tint('accent', 0.36)),
    kitchen: s => all(wall(0)) + field(box(-1200, -1200, 3480, 2400), wall(0), { shade: 0.6 }) + many(s.floor ? 0 : 6, r => many(10, k => flat(box(-60 + k * 124 - (r % 2) * 62, 700 + r * 74, 116, 66, 6), wall((k * 7 + r * 3) % 5 === 0 ? -6 : 5)))) + winAt(s, 790, 620, 0.62) + shelf(70, 540, 400, form(box(100, 440, 70, 100, [10, 10, 16, 16]), wall(-14)) + form(box(186, 462, 62, 78, [8, 8, 14, 14]), blend(wall(-12), c('second'), 0.4)) + form(box(268, 430, 54, 110, [20, 20, 8, 8]), wall(-24)) + quiet(0.8, Kit.mug({ x: 392, y: 540, scale: 0.3, fill: wall(-20) }))) + (s.light ? panes(-20, 560, 1.1, (isDark() ? 0.12 : 0.5) * s.light) : '') + top(tint('wood', 0.62, -18), tint('second', 0.3, -8), true, s),
    office: s => all(wall(0)) + field(box(-1200, -1200, 3480, 2400), wall(0), { shade: 0.6 }) + winAt({ ...s, curtains: false }, 800, 700, 0.75) + shelf(60, 420, 420, books(90, 420, 11, 5)) + (s.floor ? '' : shelf(60, 680, 420, books(200, 680, 7, 9) + form(box(90, 610, 80, 70, 10), wall(-18)))) + (s.light ? panes(60, 500, 1.2, (isDark() ? 0.12 : 0.45) * s.light) : '') + top(tint('wood', 0.7, -18), tint('second', 0.18, -10), true, s),
    cafe: s => all(wall(0)) + field(box(-1200, -1200, 3480, 2400), wall(-4), { shade: 0.6 }) + form(box(90, 300, 380, 300, 12), wall(-34), { edge: 8 }) + many(5, k => flat(box(130, 350 + k * 46, [220, 170, 250, 140, 200][k], 12, 6), wall(14), { opacity: 0.6 }) + flat(box(400, 350 + k * 46, 36, 12, 6), wall(14), { opacity: 0.6 })) + shelf(560, 460, 420, many(6, k => form(box(590 + k * 64, 460 - [110, 90, 120, 84, 116, 96][k], 40, [110, 90, 120, 84, 116, 96][k], [14, 14, 6, 6]), blend(wall(-16 - (k % 3) * 8), c(k % 2 ? 'second' : 'accent'), 0.28)))) + (s.floor ? '' : shelf(560, 660, 420, many(7, k => quiet(0.9, Kit.mug({ x: 606 + k * 56, y: 660, scale: 0.17, fill: wall(-22) }))))) + [250, 830].map(x => line([[x, -400], [x, 150]], 6, wall(-34), { straight: true }) + form(poly([[x - 34, 140], [x + 34, 140], [x + 84, 230], [x - 84, 230]], 12), wall(-30)) + ray(poly([[x - 78, 230], [x + 78, 230], [x + 260, 1132], [x - 260, 1132]]), isDark() ? 0.14 : 0.3)).join('') + top(tint('wood', 0.75, -24), tint('accent', 0.22, -10), false, s) + (s.floor ? '' : many(24, k => flat(box(-560 + k * 90, 1240, 6, 700), '#0e1022', { opacity: 0.1 }))),
    table: s => all(wall(0)) + field(box(-1200, -1200, 3480, 2400), wall(0), { shade: 0.6 }) + (s.light ? panes(170, 260, 1.4, (isDark() ? 0.16 : 0.75) * s.light) : '') + form(box(-1200, 1090, 3480, 2000), tint('wood', 0.6, -12), { edge: 0, rim: 8, shade: 0.8 }) + [1210, 1330, 1480, 1660, 1840].map((y, k) => line([[-300, y], [300, y + 12 - k * 5], [800, y - 8], [1400, y + 6]], 5, '#0e1022', { opacity: 0.12 })).join(''),
    gym: s => all(wall(0)) + field(box(-1200, -1200, 3480, 2290), wall(-3), { shade: 0.6 }) + [-80, 330, 740].map(x => form(box(x, 240, 390, 680, 8), wall(8), { edge: 6, spray: 0.35 }) + flat(poly([[x + 30, 240], [x + 170, 240], [x + 20, 700], [x, 700], [x, 330]]), '#ffffff', { opacity: isDark() ? 0.05 : 0.3 })).join('') + field(box(-1200, 1084, 3480, 2000), wall(-14), { shade: 0.7 }) + ((r = Kit.random(5)) => many(46, () => flat(oval(r() * 1080, 1110 + r() * 800, 3 + r() * 4), wall(-8))))() + quiet(isDark() ? 0.8 : 0.7, form(box(40, 1010, 1000, 26, 6), wall(-36)) + form(box(40, 890, 1000, 22, 6), wall(-36)) + form(box(56, 850, 24, 250, 4), wall(-40)) + form(box(1000, 850, 24, 250, 4), wall(-40)) + many(8, k => Kit.dumbbell({ x: 150 + k * 112, y: 1014, scale: 0.17, fill: wall(-46) }) + Kit.dumbbell({ x: 150 + k * 112, y: 894, scale: 0.13, fill: k === 2 ? c('second') : wall(-46) }))),
    street: s => all(land(4)) + heavens(s) + far(0.15, disc(s)) + skyline(s) + field(box(-1200, 1066, 3480, 226), land(-8), { rim: 5, shade: 0.4 }) + many(9, k => line([[-220 + k * 190, 1072], [-300 + k * 210, 1290]], 4, land(-13), { straight: true })) + form(box(-1200, 1286, 3480, 34, 4), land(2), { edge: 8, spray: 0 }) + field(box(-1200, 1320, 3480, 1900), land(-20), { shade: 0.7 }) + many(8, k => flat(box(-300 + k * 260, 1590, 150, 18, 6), land(4))) + drops(s),
    hills: s => all(land(5)) + heavens(s) + far(0.12, disc(s)) + far(0.3, field(blob([[-700, 900], [-200, 700], [140, 800], [480, 620], [860, 780], [1200, 660], [1800, 860], [1800, 2400], [-700, 2400]]), land(-5), { rim: 5 })) + far(0.55, field(blob([[-700, 1000], [-160, 930], [220, 840], [620, 960], [1000, 850], [1800, 1000], [1800, 2400], [-700, 2400]]), land(-11), { rim: 5 }) + many(7, k => Kit.tree({ x: 60 + k * 170, y: 960 + (k % 3) * 14, scale: 0.13 + (k % 3) * 0.03, fill: blend(land(-22), c('second'), 0.35) }))) + field(blob([[-900, 1140], [-100, 1090], [540, 1120], [1100, 1080], [1900, 1140], [1900, 2600], [-900, 2600]]), land(-17), { rim: 6 }) + flat(blob([[470, 1116], [560, 1120], [650, 1300], [900, 1600], [1300, 2000], [200, 2000], [330, 1560], [430, 1300]]), land(-9)) + drops(s),
    sea: s => all(land(6)) + heavens(s) + far(0.12, disc(s)) + far(0.4, field(box(-1200, 800, 3480, 2400), blend(land(-10), c('second'), 0.3), { rim: 5, shade: 0.6 }) + many(7, k => flat(box(s.sunX - 120 + (k % 3) * 24, 826 + k * 34, 240 - (k % 3) * 70, 9, 4), land(16), { opacity: 0.7 }))) + many(4, k => { const y = [960, 1080, 1240, 1480][k]; const pts = Array.from({ length: 12 }, (_, i) => [-420 + i * 180, y + sin(i * 1.25 + k * 1.9 + s.wave * (1.4 - k * 0.12)) * (12 + k * 7)]); return field(`${blob(pts, { open: true })}L1700 2600L-500 2600Z`, blend(land(-13 - k * 4), c('second'), 0.34), { rim: 6, shade: 0.6 }) }) + drops(s),
    road: s => all(land(5)) + heavens(s) + far(0.12, disc(s)) + far(0.4, field(blob([[-700, 830], [-100, 700], [260, 790], [620, 690], [1000, 800], [1800, 720], [1800, 2400], [-700, 2400]]), land(-7), { rim: 5 })) + field(box(-1200, 850, 3480, 2300), land(-13), { rim: 5, shade: 0.7 }) + field(poly([[505, 850], [575, 850], [1700, 2100], [-620, 2100]]), land(-24)) + line([[505, 850], [-620, 2100]], 10, land(8), { straight: true }) + line([[575, 850], [1700, 2100]], 10, land(8), { straight: true }) + many(9, k => { const z = (k + (s.move % 1)) / 9; const y = 850 + 1250 * z ** 2.4; const y2 = 850 + 1250 * min(1, z + 0.055) ** 2.4; const w = 4 + 46 * z ** 2.2; return flat(poly([[540 - w / 2, y], [540 + w / 2, y], [540 + w * 0.7, y2], [540 - w * 0.7, y2]]), land(12)) }) + many(8, k => { const z = (k + (s.move % 1)) / 8; const e = z ** 2.4; return z < 0.06 ? '' : [-1, 1].map(d => Kit.tree({ x: 540 + d * lerp(90, 1500, e), y: 852 + 1000 * e, scale: 0.05 + e * 1.1, fill: blend(land(-26), c('second'), 0.35) })).join('') }) + drops(s),
    sky: s => all(land(3)) + field(box(-1200, -1200, 3480, 4400), land(3), { shade: 0.6 }) + heavens(s) + far(0.12, disc(s)) + far(0.4, [[180, 520, 0.7], [900, 760, 0.55], [480, 1120, 0.9]].map(([x, y, k]) => Kit.cloud({ x: x + s.move * 40, y, scale: k, fill: puff(0.16) })).join('')) + far(0.8, [[60, 1500, 1.5], [960, 1640, 1.7], [520, 1860, 1.9]].map(([x, y, k]) => Kit.cloud({ x: x + s.move * 90, y, scale: k, fill: puff(0.26) })).join('')),
    // From the driver's seat. view: another place seen through the glass, e.g. 'street'. wiper: 0 to 1 and back.
    car: s => {
      const id = Kit._.uid()
      const glass = blob([[-140, 960], [40, 330], [150, 262], [540, 236], [930, 262], [1040, 330], [1220, 960], [540, 1010]], { tension: 0.55 })
      const inside = isDark() ? c('ground', -30) : tint('second', 0.25, -22)
      const dash = isDark() ? wall(-46) : c('ink', 10)
      const arm = (x, a) => `<g transform="translate(${x} 985) rotate(${n1(a)})">${line([[0, 0], [0, -560]], 13, wall(-60), { straight: true })}</g>`
      return (
        all(inside) + `<clipPath id="${id}"><path d="${glass}"/></clipPath><g clip-path="url(#${id})">${PLACES[s.view && PLACES[s.view] && s.view !== 'car' ? s.view : 'street']({ ...s, rain: 0 })}${s.scene || ''}${drops(s)}${s.rain ? many(30, k => flat(oval(60 + ((k * 331) % 960), 280 + ((k * 197) % 640), 7 + (k % 4) * 3, 9 + (k % 4) * 4), '#ffffff', { opacity: 0.32 })) : ''}${s.wiper === null ? '' : arm(250, lerp(74, -22, s.wiper)) + arm(690, lerp(74, -22, s.wiper))}${flat(poly([[60, 230], [330, 230], [40, 960], [-160, 960]]), '#ffffff', { opacity: 0.08 })}</g>` +
        `<path d="${glass}" fill="none" stroke="${c(inside, -30)}" stroke-width="26"/>` + field(box(-1200, -1200, 3480, 1420), inside, { shade: 1 }) + form(box(500, 200, 80, 90, 10), c(inside, -26)) + form(box(370, 262, 340, 118, 44), c(inside, -32), { edge: 6 }) + form(box(388, 278, 304, 86, 32), wall(6), { edge: -6, spray: 0.6, inside: s.mirror ? `<g transform="translate(520 511) scale(2.1)">${Kit._.head({ ...Kit._.WHO, ...s.who, mood: s.mirror }, true)}</g>` : '' }) +
        form(blob([[-300, 1010], [60, 950], [540, 936], [1020, 950], [1380, 1010], [1400, 2600], [-320, 2600]], { tension: 0.8 }), isDark() ? wall(-8) : wall(-16), { edge: 0, rim: 8, spray: 0.3 }) + form(box(640, 1040, 330, 170, 30), c(inside, -22), { edge: 8 }) + words(805, 1150, 84, s.clock || '', 'accent') +
        `<g transform="translate(330 1290) scale(1 0.94) rotate(${n1(s.steer * 40)})">${flat(oval(0, 0, 300) + oval(0, 0, 238), dash, { 'fill-rule': 'evenodd' })}${line([[-244, -8], [244, -8]], 54, dash, { straight: true })}${line([[0, 0], [0, 240]], 60, dash, { straight: true })}${form(oval(0, 0, 92, 80), c(dash, 10))}</g>`
      )
    },
  }
  /** kind: plain, room, bedroom, kitchen, office, cafe, table, gym, street, hills, sea, road, sky, car. */
  Kit.place = Kit.part('place', { x: 0, y: 0, kind: 'plain', day: null, rain: 0, fall: 0, move: 0, wave: 0, light: 1, window: 'right', curtains: true, sunX: 760, shape: 'arch', fill: null, view: 'street', scene: '', floor: false, mirror: '', who: null, wiper: null, steer: 0, clock: '' }, s => (PLACES[s.kind] || PLACES.plain)({ ...s, day: s.day ?? (isDark() ? 0.08 : 0.8) }))
  Kit.places = Object.keys(PLACES)
})()
