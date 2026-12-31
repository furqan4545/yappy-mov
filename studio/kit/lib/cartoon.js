// Everything the cartoon style is drawn with: ink, colour, a person who can act, things, places and a stage.
// Every part is a pure function of its settings and of timeline time, so any frame can be drawn in any order.
(function () {
  const Kit = (window.Kit = window.Kit || {})
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
  const lerp = (a, b, t) => a + (b - a) * t
  const n = v => Math.round(v * 10) / 10
  const RAD = Math.PI / 180

  // ------------------------------------------------------------------ colour

  const toLab = hex => {
    const [r, g, b] = [1, 3, 5].map(k => {
      const c = parseInt(hex.slice(k, k + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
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
        .map(c => {
          const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055
          return Math.round(clamp(v) * 255).toString(16).padStart(2, '0')
        })
        .join('')
    )
  }

  let look = null
  /** The four colours of this video, read once, plus the one ink colour everything is outlined with. */
  const colours = () => {
    if (look) return look
    const css = getComputedStyle(document.documentElement)
    const get = (k, d) => {
      const v = css.getPropertyValue(k).trim()
      return /^#[0-9a-f]{6}$/i.test(v) ? v : d
    }
    look = { ground: get('--ground', '#ffd9a8'), ink: get('--ink', '#1d1a2b'), accent: get('--accent', '#ff5a4f'), second: get('--second', '#3a7ca5') }
    const g = toLab(look.ground)
    look.light = g[0] > 0.737
    // Outlines are always the darkest colour, also when the words of this video are white.
    const from = toLab(toLab(look.ink)[0] < 0.4 ? look.ink : look.ground)
    const c = Math.hypot(from[1], from[2]) || 1
    look.line = toHex([0.215, (from[1] / c) * Math.min(c, 0.05), (from[2] / c) * Math.min(c, 0.05)])
    return look
  }
  const NAMED = { white: '#ffffff', black: '#16131f' }
  const hex = c => {
    if (typeof c !== 'string') return '#888888'
    const k = c.replace(/^var\(--|\)$/g, '')
    if (NAMED[k]) return NAMED[k]
    if (/^(ground|ink|accent|second|line)$/.test(k)) return colours()[k]
    if (/^#[0-9a-f]{3}$/i.test(k)) return '#' + [...k.slice(1)].map(x => x + x).join('')
    return /^#[0-9a-f]{6}/i.test(k) ? k.slice(0, 7) : '#888888'
  }
  const memo = new Map()
  const mix = (a, b, t = 0.5) => {
    const key = a + b + t
    if (memo.has(key)) return memo.get(key)
    const A = toLab(hex(a))
    const B = toLab(hex(b))
    const v = toHex([0, 1, 2].map(k => lerp(A[k], B[k], t)))
    memo.set(key, v)
    return v
  }
  /** The one shadow tone of a colour: a little darker and cooler, never grey. */
  const shade = c => {
    const q = toLab(hex(c))
    return mix(c, mix('#3b1d63', '#96321c', clamp(q[2] / 0.15)), q[0] > 0.45 ? 0.2 : 0.3)
  }
  const lightness = c => toLab(hex(c))[0]
  /** Lighter or darker in the same family of colour, a little richer on the way down. */
  const step = (c, dl, chroma = 1, turn = 0) => {
    const q = toLab(hex(c))
    const C = Math.hypot(q[1], q[2]) * chroma
    const h = Math.atan2(q[2], q[1]) + turn
    return toHex([clamp(q[0] + dl, 0.08, 0.99), Math.cos(h) * C, Math.sin(h) * C])
  }
  Kit.mix = mix
  Kit.shade = shade
  Kit.lighter = (c, t = 0.25) => mix(c, '#ffffff', t)
  Kit.darker = (c, t = 0.25) => mix(c, '#1a1030', t)
  Kit.colour = hex

  // ------------------------------------------------------------------ ink

  let uid = 0
  // Thinner ink on big drawings and thicker ink on small ones, so that one scene has one pen.
  let pen = 1
  const path = (d, fill, more = '') => `<path d="${d}" fill="${fill}"${more}/>`
  const LINE = 9

  /** A closed shape: ink around it (heavier underneath), one flat colour, one shadow tone along the bottom right. */
  const solid = (d, fill, o = {}) => {
    const f = hex(fill)
    const lw = (o.line ?? LINE) * pen
    const s = o.shade ?? 13
    const ink = o.ink ? hex(o.ink) : colours().line
    const rule = o.rule ? ' fill-rule="evenodd"' : ''
    let out = lw ? path(d, ink, `${rule} stroke="${ink}" stroke-width="${n(lw * 2)}" stroke-linejoin="round" transform="translate(${n(lw * 0.12)} ${n(lw * 0.3)})"`) : ''
    if (!s && !o.inside) return out + path(d, f, rule)
    const id = o.key || `tc${++uid}`
    out += `<clipPath id="${id}"><path d="${d}"${o.rule ? ' clip-rule="evenodd"' : ''}/></clipPath><g clip-path="url(#${id})">`
    out += s ? path(d, o.tone ? hex(o.tone) : shade(f), rule) + path(d, f, `${rule} transform="translate(${n(-s)} ${n(-s * 0.8)})"`) : path(d, f, rule)
    return `${out}${o.inside || ''}</g>`
  }
  /** One ink line, round at both ends. */
  const line = (d, o = {}) => `<path d="${d}" fill="none" stroke="${o.color ? hex(o.color) : colours().line}" stroke-width="${n((o.w ?? 7) * pen)}" stroke-linecap="round" stroke-linejoin="round"${o.more ? ' ' + o.more : ''}/>`
  /** Several strokes that read as one body: all the ink first, then all the colour. */
  const merge = (list, fill, o = {}) => {
    const f = hex(fill)
    const lw = (o.line ?? LINE) * pen
    const c = colours().line
    const el = (s, w, col) => (s.d ? `<path d="${s.d}" fill="${s.w ? 'none' : col}" stroke="${col}" stroke-width="${n((s.w || 0) + w)}" stroke-linecap="round" stroke-linejoin="round"/>` : `<ellipse cx="${n(s.x)}" cy="${n(s.y)}" rx="${n(s.rx + w / 2)}" ry="${n((s.ry ?? s.rx) + w / 2)}" fill="${col}"/>`)
    return `<g transform="translate(${n(lw * 0.12)} ${n(lw * 0.3)})">${list.map(s => el(s, lw * 2, c)).join('')}</g>${list.map(s => el(s, 0, f)).join('')}`
  }

  const put = (o, art, dy = 0) => {
    const s = (o.scale ?? 1) * (o.size ? o.size / (o.base || 1) : 1)
    return `<g${o.id ? ` id="${o.id}"` : ''}><g transform="translate(${n(o.x ?? 540)} ${n((o.y ?? 1660) + dy)})${o.rot ? ` rotate(${n(o.rot)})` : ''} scale(${o.flip ? -s : s} ${s})">${art}</g></g>`
  }

  /** Your own shape in the same ink. d is an SVG path; x, y, scale, rot place it. */
  Kit.ink = (d, o = {}) => {
    const art = o.fill === 'none' ? line(d, { w: o.line ?? 8, color: o.color }) : solid(d, o.fill || 'accent', { line: o.line, shade: o.shade, inside: o.inside })
    return put({ ...o, x: o.x ?? 0, y: o.y ?? 0 }, art)
  }
  Kit.line = (d, o = {}) => `<g${o.id ? ` id="${o.id}"` : ''}>${line(d, { w: o.w ?? 8, color: o.color })}</g>`

  const hash = (a, b) => {
    let t = (Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b)) | 0
    t = Math.imul(t ^ (t >>> 15), t | 1)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const textSeed = s => [...String(s)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7)

  // ------------------------------------------------------------------ faces

  // Every face is the same set of numbers, so any face can ease into any other.
  // eo eyes open · sq lower lid up · la lid angle (+ angry, - sad) · ps pupil size · by brows up · ba brow angle (+ angry, - sad)
  // bx one brow up · mw mouth half width · mc corners up · mo mouth open · mr round · mt top teeth · mg clenched teeth
  // mz wobble · mx to one side · tn tongue · bl blush · cl closed eyes: +1 happy arcs, -1 heavy arcs · bags
  const REST = { eo: 1, sq: 0, la: 0, ps: 1, by: 0, ba: 0, bx: 0, mw: 27, mc: 5, mo: 0, mr: 0, mt: 1, mg: 0, mz: 0, mx: 0, tn: 1, bl: 0, cl: -1, bags: 0, wink: 0, shiver: 0, laugh: 0, sob: 0 }
  const FACES = {
    neutral: {},
    smile: { by: 8, mw: 40, mc: 19, bl: 0.4, cl: 1 },
    happy: { by: 13, mw: 46, mc: 22, mo: 26, bl: 0.5, cl: 1 },
    excited: { eo: 1.22, ps: 1.22, by: 22, mw: 52, mc: 26, mo: 50, bl: 0.6, cl: 1 },
    laugh: { eo: 0, cl: 1, by: 18, mw: 62, mc: 30, mo: 66, bl: 0.7, laugh: 1 },
    proud: { eo: 0, cl: 1, by: 14, mw: 44, mc: 24, bl: 0.5 },
    relief: { eo: 0, cl: -1, by: 8, ba: -8, mw: 30, mc: 14, mo: 8, bl: 0.4 },
    love: { eo: 1.1, ps: 1.35, by: 14, ba: -8, mw: 40, mc: 20, mo: 12, bl: 1, cl: 1 },
    smug: { eo: 0.52, sq: 0.2, by: 2, bx: 18, mw: 30, mc: 15, mx: 16, cl: 1 },
    determined: { eo: 0.86, la: 9, ba: 17, by: -9, mw: 30, mc: -3 },
    think: { eo: 0.95, by: 6, bx: 18, mw: 19, mc: -3, mx: -15 },
    confused: { eo: 1.08, ps: 0.9, by: 6, bx: 24, ba: -5, mw: 25, mc: -4, mz: 0.7, mx: 8 },
    worried: { eo: 1.08, ps: 0.82, by: 14, ba: -17, mw: 24, mc: -9, mz: 0.35 },
    nervous: { eo: 1.12, ps: 0.72, by: 16, ba: -15, mw: 46, mc: 6, mo: 27, mg: 1 },
    scared: { eo: 1.32, ps: 0.5, by: 26, ba: -19, mw: 48, mc: -8, mo: 42, mg: 1, shiver: 1 },
    gasp: { eo: 1.4, ps: 0.5, by: 38, ba: -5, mw: 25, mc: 0, mo: 62, mr: 1, mt: 0, tn: 0.6 },
    embarrassed: { eo: 0.95, ps: 0.8, by: 14, ba: -18, mw: 33, mc: 3, mz: 1, bl: 1.6 },
    cringe: { eo: 0, cl: -1, sq: 0.2, by: 6, ba: 6, mw: 56, mc: 2, mo: 32, mg: 1, bl: 1.3 },
    sad: { eo: 0.78, la: -13, by: 8, ba: -21, mw: 25, mc: -15, ps: 1.08 },
    cry: { eo: 0, cl: -1, by: 12, ba: -27, mw: 50, mc: -24, mo: 56, mt: 1, bl: 0.7, sob: 1 },
    tired: { eo: 0.45, la: -5, by: -3, ba: -8, mw: 22, mc: -5, bags: 1 },
    sleep: { eo: 0, cl: -1, by: 2, mw: 12, mc: 0, mo: 13, mr: 1, mt: 0, tn: 0 },
    angry: { eo: 0.8, la: 17, ba: 26, by: -15, mw: 34, mc: -17, ps: 0.9 },
    furious: { eo: 0.95, la: 20, ba: 32, by: -19, mw: 52, mc: -8, mo: 40, mg: 1, ps: 0.7, bl: 0.8, shiver: 0.7 },
    disgust: { eo: 0.62, sq: 0.35, ba: 9, bx: 14, by: -2, mw: 38, mc: -20, mo: 38, tn: 1.5, mt: 0 },
    dead: { eo: 0, cl: 2, by: -2, ba: -10, mw: 30, mc: -4, mz: 0.8, tn: 1 },
  }

  const FACE_WORDS = { smirk: 'smug', grin: 'happy', shocked: 'gasp', shock: 'gasp', surprised: 'gasp', surprise: 'gasp', calm: 'smile', content: 'smile', peaceful: 'relief', relieved: 'relief', crying: 'cry', blush: 'embarrassed', shy: 'embarrassed', panic: 'scared', afraid: 'scared', annoyed: 'angry', mad: 'angry', bored: 'tired', exhausted: 'tired', sleepy: 'tired', asleep: 'sleep', laughing: 'laugh', joy: 'excited', focused: 'determined', effort: 'cringe', strain: 'cringe', curious: 'think', thinking: 'think', awkward: 'nervous', anxious: 'worried', disappointed: 'sad', hopeful: 'smile' }
  const faceOf = name => (typeof name === 'object' && name ? { ...(FACES[name.from] || {}), ...name, from: undefined } : FACES[name] || FACES[FACE_WORDS[name]] || {})
  /** Moves a point of the front of the head with the turn of the head, as if the head were round. */
  const frontX = (x, turn) => {
    const a = Math.asin(clamp(x / 170, -1, 1)) + turn
    return 170 * Math.sin(clamp(a, -Math.PI / 2, Math.PI / 2))
  }
  const squeeze = (x, turn) => Math.max(0.12, Math.cos(clamp(Math.asin(clamp(x / 170, -1, 1)) + turn, -1.5, 1.5)))

  const JAW = { round: [152, 98, 163], long: [142, 84, 176], square: [150, 120, 160], heart: [150, 72, 166], full: [168, 120, 162] }

  function headPath(p, turn, puff = 0) {
    const [cw, jw, ch] = JAW[p.face] || JAW.round
    const s = Math.sin(turn)
    const chin = s * 26
    const top = -s * 12
    const l = -cw - puff + Math.max(0, -s) * 4 + Math.max(0, s) * 6
    const r = cw + puff + Math.max(0, s) * 4 - Math.max(0, -s) * 6
    return `M${n(top)} -166 C${n(top + 92)} -166 ${n(r - 2)} -112 ${n(r)} -26 C${n(r + 2)} 26 ${n(r + 8)} 50 ${n(r - 4)} 86 C${n(r - 18)} 128 ${n(chin + jw * 0.72)} ${ch} ${n(chin)} ${ch} C${n(chin - jw * 0.72)} ${ch} ${n(l + 18)} 128 ${n(l + 4)} 86 C${n(l - 8)} 50 ${n(l - 2)} 26 ${n(l)} -26 C${n(l + 2)} -112 ${n(top - 92)} -166 ${n(top)} -166Z`
  }

  /** A stroke that swells in the middle, for brows and lashes. */
  const swell = (x0, y0, cx, cy, x1, y1, w0, w1, w2) => {
    const a = Math.atan2(y1 - y0, x1 - x0) + Math.PI / 2
    const dx = Math.cos(a)
    const dy = Math.sin(a)
    return `M${n(x0 + dx * w0)} ${n(y0 + dy * w0)} Q${n(cx + dx * w1)} ${n(cy + dy * w1)} ${n(x1 + dx * w2)} ${n(y1 + dy * w2)} A${n(w2)} ${n(w2)} 0 0 0 ${n(x1 - dx * w2)} ${n(y1 - dy * w2)} Q${n(cx - dx * w1)} ${n(cy - dy * w1)} ${n(x0 - dx * w0)} ${n(y0 - dy * w0)} A${n(w0)} ${n(w0)} 0 0 0 ${n(x0 + dx * w0)} ${n(y0 + dy * w0)}Z`
  }

  function eye(c, side, f, g, turn, nod, key) {
    const { skin, ink, iris } = c
    const x0 = side * 62
    // The far eye stays inside the outline of the head.
    const x = frontX(x0, turn) * (1 - 0.15 * Math.abs(Math.sin(turn)))
    const k = Math.sqrt(squeeze(x0, turn) / squeeze(x0, 0))
    const y = 12 + nod * 26
    const wide = clamp(f.eo, 0, 1.5)
    const rx = (37 + Math.max(0, wide - 1) * 12) * k
    const ry = 49 + Math.max(0, wide - 1) * 24
    const shut = side === 1 ? Math.max(1 - Math.min(1, wide), f.wink) : 1 - Math.min(1, wide)
    if (shut > 0.86) {
      if (f.cl > 1.5) return line(`M${n(x - 22 * k)} ${n(y - 18)} L${n(x + 22 * k)} ${n(y + 24)} M${n(x + 22 * k)} ${n(y - 18)} L${n(x - 22 * k)} ${n(y + 24)}`, { w: 12, color: ink })
      const up = f.cl > 0
      const b = up ? -30 : 20
      const yy = y + (up ? 16 : 8)
      return path(swell(x - 36 * k, yy, x, yy + b * 1.5, x + 36 * k, yy + (f.cl < 0 ? -f.ba * 0.12 * side : 0), 4.5, 7.5, 4.5), ink)
    }
    const px = x + clamp(g.x, -1.1, 1.1) * (rx - 15) * 0.78 + Math.sin(turn) * 5
    const py = y + clamp(g.y, -1.1, 1.1) * 25 + 2
    const pr = 24 * f.ps
    // The lid comes down from the top; an angle on it makes the eye angry or sad.
    const lidY = y - ry - 6 + shut * (ry * 2 + 4)
    const tilt = f.la * side * -1
    const lidIn = lidY + (shut > 0.02 || f.la ? 1 : 0) * (f.la > 0 ? 8 : 4)
    const yl = lidIn - tilt
    const yr = lidIn + tilt
    const low = y + ry + 6 - f.sq * ry * 1.1
    const e = `M${n(x - rx)} ${n(y)} C${n(x - rx)} ${n(y - ry * 0.72)} ${n(x - rx * 0.62)} ${n(y - ry)} ${n(x)} ${n(y - ry)} C${n(x + rx * 0.62)} ${n(y - ry)} ${n(x + rx)} ${n(y - ry * 0.72)} ${n(x + rx)} ${n(y)} C${n(x + rx)} ${n(y + ry * 0.72)} ${n(x + rx * 0.62)} ${n(y + ry)} ${n(x)} ${n(y + ry)} C${n(x - rx * 0.62)} ${n(y + ry)} ${n(x - rx)} ${n(y + ry * 0.72)} ${n(x - rx)} ${n(y)}Z`
    const lid = shut > 0.02 || Math.abs(f.la) > 2
    const inside =
      path(e, '#ffffff') +
      `<path d="M${n(x - rx - 9)} ${n(y - ry - 9)} H${n(x + rx + 9)} V${n((lid ? Math.max(yl, yr) : y - ry) + 15)} Q${n(x)} ${n((lid ? lidIn : y - ry) + 20)} ${n(x - rx - 9)} ${n((lid ? Math.max(yl, yr) : y - ry) + 15)}Z" fill="${mix('#ffffff', '#6a5aa8', 0.3)}"/>` +
      (iris ? `<ellipse cx="${n(px)}" cy="${n(py)}" rx="${n(pr * 1.18 * k)}" ry="${n(pr * 1.36)}" fill="${iris}"/><ellipse cx="${n(px)}" cy="${n(py)}" rx="${n(pr * 0.78 * k)}" ry="${n(pr * 0.92)}" fill="${ink}"/>` : `<ellipse cx="${n(px)}" cy="${n(py)}" rx="${n(pr * k)}" ry="${n(pr * 1.18)}" fill="${ink}"/>`) +
      `<ellipse cx="${n(px - 7 * k * f.ps)}" cy="${n(py - 10 * f.ps)}" rx="${n(7 * k * f.ps)}" ry="${n(8 * f.ps)}" fill="#fff"/>` +
      (lid ? path(`M${n(x - rx - 12)} ${n(y - ry - 14)} H${n(x + rx + 12)} V${n(yr)} Q${n(x)} ${n(lidIn - 7)} ${n(x - rx - 12)} ${n(yl)}Z`, shade(skin)) + line(`M${n(x - rx - 12)} ${n(yl)} Q${n(x)} ${n(lidIn - 7)} ${n(x + rx + 12)} ${n(yr)}`, { w: 11, color: ink }) : '') +
      (f.sq > 0.24 ? path(`M${n(x - rx - 12)} ${n(y + ry + 14)} H${n(x + rx + 12)} V${n(low + 5)} Q${n(x)} ${n(low - 9)} ${n(x - rx - 12)} ${n(low + 5)}Z`, skin) + line(`M${n(x - rx - 12)} ${n(low + 5)} Q${n(x)} ${n(low - 9)} ${n(x + rx + 12)} ${n(low + 5)}`, { w: 6, color: ink }) : '')
    // Ink round the eye: thin below, heavy on top.
    const lashes = c.lashes ? line(side < 0 ? `M${n(x - rx * 0.86)} ${n(y - ry * 0.56 + shut * 34)} l-17 -13 M${n(x - rx)} ${n(y - ry * 0.2 + shut * 26)} l-19 -5` : `M${n(x + rx * 0.86)} ${n(y - ry * 0.56 + shut * 34)} l17 -13 M${n(x + rx)} ${n(y - ry * 0.2 + shut * 26)} l19 -5`, { w: 7, color: ink }) : ''
    const bag = f.bags > 0.2 ? line(`M${n(x - 20 * k)} ${n(y + ry + 13)} Q${n(x)} ${n(y + ry + 22)} ${n(x + 20 * k)} ${n(y + ry + 11)}`, { w: 5, color: mix(skin, ink, 0.45) }) : ''
    return `<clipPath id="${key}"><path d="${e}"/></clipPath>${path(e, ink, ` stroke="${ink}" stroke-width="${n(9 * pen)}"`)}${lid ? '' : path(e, ink, ` stroke="${ink}" stroke-width="${n(8 * pen)}" transform="translate(0 -5)"`)}<g clip-path="url(#${key})">${inside}</g>${lashes}${bag}`
  }

  function brow(c, side, f, turn, nod) {
    const x0 = side * 64
    const x = frontX(x0, turn) * (1 - 0.13 * Math.abs(Math.sin(turn)))
    const k = Math.sqrt(squeeze(x0, turn) / squeeze(x0, 0))
    const lift = f.by + (side === 1 ? f.bx : -f.bx * 0.25) + Math.max(0, f.eo - 1) * 26
    const y = -56 - lift + nod * 24
    const a = f.ba * side
    const w = c.browW || 1
    return path(swell(x - 32 * k, y + a * 0.62, x, y - 15 + Math.abs(f.ba) * 0.3, x + 32 * k, y - a * 0.62, side < 0 ? 4.5 * w : 8 * w, 9 * w, side < 0 ? 8 * w : 4.5 * w), c.brow)
  }

  function mouth(c, f, turn, nod, key) {
    const { ink } = c
    const x = frontX(f.mx * 0.9, turn * 0.94)
    const k = Math.sqrt(Math.max(0.3, Math.cos(turn)))
    const y = 98 + nod * 22
    const w = f.mw * k * (1 - f.mr * 0.12)
    const c1 = f.mc
    const o = f.mo
    if (o < 5) {
      if (f.mz > 0.25) {
        const step = (w * 2) / 4
        const h = 9 * f.mz
        const x0 = x - w
        return line(`M${n(x0)} ${n(y - c1 * 0.4)} q${n(step / 2)} ${n(-h)} ${n(step)} 0 t${n(step)} 0 t${n(step)} 0 t${n(step)} 0`, { w: 9, color: ink })
      }
      const cy = y + c1 * 0.95
      const corner = c1 > 11 ? line(`M${n(x - w - 6)} ${n(y - c1 * 0.5 + 7)} q-1 -9 8 -11 M${n(x + w + 6)} ${n(y - c1 * 0.5 + 7)} q1 -9 -8 -11`, { w: 6, color: ink }) : ''
      return path(swell(x - w, y - c1 * 0.5 + f.mx * 0.25, x, cy + c1 * 0.4, x + w, y - c1 * 0.5 - f.mx * 0.25, 4, 6, 4), ink) + corner
    }
    const top = y - Math.max(0, c1) * 0.55 - (f.mr > 0.5 ? o * 0.42 : o * 0.12) - Math.max(0, -c1) * 0.5
    const bottom = y + o * 0.78 + Math.max(0, c1) * 0.35 - Math.max(0, -c1) * 0.3
    // A smile hangs from its corners, a sad mouth stands on them.
    const low = clamp(-c1 / 20)
    const yc = f.mg > 0.5 ? lerp(top, bottom, 0.4 + c1 * -0.012) : lerp(top, bottom - (bottom - top) * 0.1, low)
    const topMid = top + (c1 > 0 ? c1 * 0.2 : 0) - (f.mr > 0.5 ? o * 0.08 : 0)
    const yt = (topMid - 0.25 * yc) / 0.75
    const yb = (bottom - low * (bottom - top) * 0.12 - 0.25 * yc) / 0.75
    const kx = f.mg > 0.5 ? 1.12 : lerp(0.86, 1.1, f.mr)
    const d = `M${n(x - w)} ${n(yc)} C${n(x - w * (f.mr > 0.5 || f.mg > 0.5 ? 1.05 : 0.62))} ${n(yt)} ${n(x + w * (f.mr > 0.5 || f.mg > 0.5 ? 1.05 : 0.62))} ${n(yt)} ${n(x + w)} ${n(yc)} C${n(x + w * kx)} ${n(yb)} ${n(x - w * kx)} ${n(yb)} ${n(x - w)} ${n(yc)}Z`
    const h = bottom - top
    const upper = 0
    let inside = ''
    if (f.mg > 0.5) {
      const mid = top + h * 0.52
      inside = path(d, '#ffffff') + line(`M${n(x - w * 1.2)} ${n(mid)} H${n(x + w * 1.2)} ${[-0.5, 0, 0.5].map(q => `M${n(x + q * w)} ${n(top - 12)} V${n(bottom + 8)}`).join(' ')}`, { w: 4, color: mix(ink, '#ffffff', 0.45) })
    } else {
      inside = path(d, mix('#7a1f33', ink, 0.25))
      if (f.tn > 0.1) inside += `<ellipse cx="${n(x + 3)}" cy="${n(bottom + 7 - (f.tn - 1) * 8)}" rx="${n(w * 0.66)}" ry="${n(Math.max(8, h * 0.44 * f.tn))}" fill="#f0708a"/>`
      if (f.mt > 0.1 && o > 9) inside += path(`M${n(x - w * 1.3)} ${n(top - 26)} H${n(x + w * 1.3)} V${n(top + Math.min(17, h * 0.26))} Q${n(x)} ${n(top + upper + Math.min(17, h * 0.26))} ${n(x - w * 1.3)} ${n(top + Math.min(17, h * 0.26))}Z`, '#ffffff')
    }
    return `<clipPath id="${key}"><path d="${d}"/></clipPath><g clip-path="url(#${key})">${inside}</g>${line(d, { w: 8, color: ink })}`
  }

  // ------------------------------------------------------------------ hair
  // Each cut gives { back, front }: what is drawn behind the body and head, and on top of the face.
  // h.f(x) turns a point of the hairline with the head, h.sw is how far loose hair is swinging.

  const circles = list => list.map(([x, y, r]) => ({ x, y, rx: r }))
  const HAIR = {
    none: () => ({}),
    buzz: h => {
      const f = h.f
      return { front: [solid(`M${n(f(-152))} 8 C-166 -46 -160 -120 -112 -156 C-60 -190 60 -190 112 -156 C160 -120 166 -46 ${n(f(152))} 8 L${n(f(138))} -20 C${n(f(130))} -84 ${n(f(96))} -104 ${n(f(56))} -106 Q${n(f(0))} -98 ${n(f(-56))} -106 C${n(f(-96))} -104 ${n(f(-130))} -84 ${n(f(-138))} -20Z`, h.c, { shade: 10, key: h.k() })] }
    },
    short: h => {
      const f = h.f
      const w = h.sw * 0.25
      return {
        front: [
          solid(
            `M${n(f(-150))} 26 C-178 -20 -186 -100 -146 -150 C-150 -168 -138 -186 -118 -184 C-96 -222 -30 -236 ${n(12 + w)} -212 C${n(44 + w)} -238 ${n(112 + w)} -226 ${n(128 + w)} -190 C166 -172 184 -92 ${n(f(150))} 26 C${n(f(146))} -6 ${n(f(142))} -34 ${n(f(128))} -62 C${n(f(112))} -58 ${n(f(92))} -74 ${n(f(84))} -92 C${n(f(60))} -66 ${n(f(18))} -62 ${n(f(-6))} -84 C${n(f(-32))} -62 ${n(f(-78))} -60 ${n(f(-100))} -78 C${n(f(-112))} -58 ${n(f(-136))} -50 ${n(f(-140))} -20 C${n(f(-146))} -4 ${n(f(-150))} 10 ${n(f(-150))} 26Z`,
            h.c, { key: h.k(), shade: 15 }),
          line(`M${n(f(-6) - 4)} -88 C${n(f(-20))} -116 ${n(f(-14))} -146 ${n(18 + w)} -168 M${n(f(84))} -96 C${n(f(80))} -120 ${n(f(92))} -140 ${n(108 + w)} -150`, { w: 6, color: h.dark }),
        ],
      }
    },
    swoop: h => {
      const f = h.f
      const w = h.sw * 0.3
      return {
        front: [
          solid(
            `M${n(f(-148))} 34 C-176 -10 -184 -96 -140 -148 C-104 -206 -20 -222 38 -204 C116 -214 178 -150 172 -70 C172 -30 162 6 ${n(f(150))} 32 C${n(f(150))} -2 ${n(f(146))} -28 ${n(f(134))} -58 C${n(f(104) + w)} -40 ${n(f(10) + w)} -44 ${n(f(-52))} -116 C${n(f(-66))} -76 ${n(f(-122))} -60 ${n(f(-138))} -26 C${n(f(-146))} -6 ${n(f(-148))} 12 ${n(f(-148))} 34Z`,
            h.c, { key: h.k(), shade: 15 }),
          line(`M${n(f(-50))} -120 C${n(f(-20))} -150 ${n(f(34))} -166 ${n(f(84))} -152 M${n(f(-20))} -94 C${n(f(24))} -112 ${n(f(74))} -112 ${n(f(116))} -92`, { w: 6, color: h.dark }),
        ],
      }
    },
    curly: h => {
      const f = h.f
      const s = h.sw * 0.15
      return {
        front: [
          merge(circles([[-60, -146, 60], [0, -146, 60], [60, -146, 60], [-146, -40, 34], [-158, -92, 40], [-128, -146, 46], [-74 + s, -182, 48], [-8 + s, -196, 50], [60 + s, -188, 48], [120, -152, 46], [158, -96, 40], [148, -42, 33], [f(-104), -104, 38], [f(-48), -118, 40], [f(12), -114, 38], [f(66), -118, 38], [f(112), -96, 36]]), h.c),
          h.blobShade(circles([[150, -70, 26], [128, -122, 26], [f(108), -84, 20], [f(60), -100, 18], [f(-46), -100, 20], [f(10), -96, 18], [f(-102), -86, 18]])),
          line(`M${n(-150)} -112 q16 -22 40 -14 M${n(-78 + s)} -196 q26 -18 48 2 M${n(48 + s)} -196 q26 -12 44 8 M${n(f(-56))} -130 q20 -16 38 -2 M${n(f(52))} -130 q20 -14 36 0 M${n(f(0) - 10)} -146 q18 -12 30 2`, { w: 6, color: h.dark }),
        ],
      }
    },
    afro: h => {
      const f = h.f
      const s = h.sw * 0.2
      return {
        back: [merge(circles([[-160, 10, 62], [-186, -70, 72], [-168, -156, 78], [-104 + s, -222, 80], [-14 + s, -250, 84], [80 + s, -232, 80], [156 + s, -168, 78], [186, -80, 72], [162, 4, 60]]), h.c), h.blobShade(circles([[176, -60, 52], [160, -140, 44], [150, 14, 44], [100, -190, 36]])), line(`M-196 -120 q10 -34 44 -36 M${n(-60 + s)} -278 q34 -20 62 0 M${n(110 + s)} -244 q32 4 42 34 M-206 -40 q-6 28 14 44`, { w: 6, color: h.dark })],
        front: [path(`M${n(f(-150))} 14 C-172 -60 -150 -160 0 -168 C150 -160 172 -60 ${n(f(150))} 14 C${n(f(148))} -40 ${n(f(132))} -78 ${n(f(108))} -90 Q${n(f(60))} -112 ${n(f(0))} -108 Q${n(f(-60))} -112 ${n(f(-108))} -90 C${n(f(-132))} -78 ${n(f(-148))} -40 ${n(f(-150))} 14Z`, h.c)],
      }
    },
    bob: h => {
      const f = h.f
      const w = h.sw * 0.55
      return {
        back: [solid(`M-150 -90 C-196 -20 ${n(-198 + w)} 90 ${n(-176 + w)} 156 C${n(-120 + w)} 184 ${n(120 + w)} 184 ${n(176 + w)} 156 C${n(198 + w)} 90 196 -20 150 -90Z`, shade(h.c), { shade: 0 })],
        front: [
          solid(
            `M${n(-176 + w)} 150 C${n(-212 + w * 0.6)} 40 -196 -110 -130 -166 C-70 -218 70 -218 130 -166 C196 -110 ${n(212 + w * 0.6)} 40 ${n(176 + w)} 150 C${n(160 + w)} 160 ${n(136 + w)} 154 ${n(f(134) + w * 0.6)} 128 C${n(f(150))} 70 ${n(f(146))} 0 ${n(f(132))} -62 C${n(f(84))} -58 ${n(f(28))} -80 ${n(f(-6))} -128 C${n(f(-34))} -78 ${n(f(-90))} -58 ${n(f(-132))} -62 C${n(f(-146))} 0 ${n(f(-150))} 70 ${n(f(-134) + w * 0.6)} 128 C${n(-136 + w)} 154 ${n(-160 + w)} 160 ${n(-176 + w)} 150Z`,
            h.c, { key: h.k(), shade: 15 }),
          line(`M${n(f(-6))} -128 C${n(f(-10))} -146 ${n(f(2))} -164 ${n(12)} -178 M${n(-172 + w * 0.6)} 60 C-178 10 -172 -40 -158 -78 M${n(170 + w * 0.6)} 60 C176 10 170 -40 156 -78`, { w: 6, color: h.dark }),
        ],
      }
    },
    long: h => {
      const f = h.f
      const w = h.sw
      return {
        back: [solid(`M-140 -110 C-206 -20 ${n(-190 + w * 0.5)} 120 ${n(-206 + w)} 262 C${n(-206 + w)} 316 ${n(-150 + w)} 330 ${n(-110 + w)} 306 C${n(-60 + w)} 330 ${n(60 + w)} 330 ${n(110 + w)} 306 C${n(150 + w)} 330 ${n(206 + w)} 316 ${n(206 + w)} 262 C${n(190 + w * 0.5)} 120 206 -20 140 -110Z`, h.c, { key: h.k(), shade: 26, inside: line(`M${n(-150 + w * 0.6)} 120 C${n(-146 + w * 0.8)} 190 ${n(-158 + w)} 250 ${n(-148 + w)} 300 M${n(156 + w * 0.6)} 120 C${n(150 + w * 0.8)} 190 ${n(160 + w)} 250 ${n(150 + w)} 300`, { w: 6, color: h.dark }) })],
        front: [
          solid(
            `M${n(-168 + w * 0.2)} 96 C-196 20 -186 -112 -124 -166 C-66 -214 66 -214 124 -166 C186 -112 196 20 ${n(168 + w * 0.2)} 96 C${n(156)} 60 ${n(f(150))} 10 ${n(f(140))} -26 C${n(f(118))} -78 ${n(f(64))} -92 ${n(f(26))} -140 C${n(f(4))} -92 ${n(f(-86))} -84 ${n(f(-136))} -22 C${n(f(-150))} 10 -156 60 ${n(-168 + w * 0.2)} 96Z`,
            h.c, { key: h.k(), shade: 15 }),
          line(`M${n(f(26))} -140 C${n(f(24))} -160 ${n(f(26))} -178 ${n(26)} -190 M${n(f(-24))} -118 C${n(f(-70))} -118 ${n(f(-120))} -90 ${n(f(-142))} -50`, { w: 6, color: h.dark }),
        ],
      }
    },
    bun: h => {
      const f = h.f
      const w = h.sw * 0.4
      return {
        back: [solid(`M${n(-66 + w)} -196 C${n(-92 + w)} -262 ${n(-44 + w)} -304 ${n(4 + w)} -302 C${n(58 + w)} -304 ${n(94 + w)} -258 ${n(66 + w)} -196Z`, h.c, { key: h.k(), shade: 14, inside: line(`M${n(-44 + w)} -236 C${n(-20 + w)} -278 ${n(30 + w)} -282 ${n(48 + w)} -246 M${n(-22 + w)} -222 C${n(-4 + w)} -246 ${n(22 + w)} -246 ${n(32 + w)} -224`, { w: 6, color: h.dark }) })],
        front: [
          solid(
            `M${n(f(-150))} 40 C-176 -14 -178 -104 -128 -154 C-74 -204 74 -204 128 -154 C178 -104 176 -14 ${n(f(150))} 40 C${n(f(150))} 6 ${n(f(146))} -24 ${n(f(132))} -56 C${n(f(108))} -98 ${n(f(50))} -112 ${n(f(0))} -112 C${n(f(-50))} -112 ${n(f(-108))} -98 ${n(f(-132))} -56 C${n(f(-146))} -24 ${n(f(-150))} 6 ${n(f(-150))} 40Z`,
            h.c, { key: h.k(), shade: 13 }),
          line(`M${n(f(-70))} -110 C${n(f(-60))} -140 -40 -164 -22 -178 M${n(f(66))} -110 C${n(f(58))} -140 40 -164 24 -178 M${n(f(-124))} -72 C${n(f(-122))} -110 -100 -138 -78 -156`, { w: 6, color: h.dark }),
        ],
      }
    },
    ponytail: h => {
      const f = h.f
      const w = h.sw * 1.3
      const s = h.turn > 0.05 ? -1 : 1
      return {
        back: [
          solid(`M${n(s * 96)} -168 C${n(s * 190)} -210 ${n(s * 250 + w * 0.3)} -130 ${n(s * 236 + w * 0.6)} -40 C${n(s * 232 + w * 0.8)} 40 ${n(s * 262 + w)} 96 ${n(s * 214 + w)} 150 C${n(s * 200 + w * 0.8)} 96 ${n(s * 160 + w * 0.6)} 40 ${n(s * 162 + w * 0.4)} -30 C${n(s * 160)} -80 ${n(s * 140)} -110 ${n(s * 96)} -120Z`, h.c, { key: h.k(), shade: 15, inside: line(`M${n(s * 150)} -150 C${n(s * 206 + w * 0.3)} -120 ${n(s * 200 + w * 0.6)} -20 ${n(s * 214 + w)} 70`, { w: 6, color: h.dark }) }),
        ],
        front: [
          solid(
            `M${n(f(-150))} 36 C-176 -14 -178 -104 -128 -156 C-74 -204 74 -204 128 -156 C178 -104 176 -14 ${n(f(150))} 36 C${n(f(150))} 6 ${n(f(146))} -20 ${n(f(132))} -50 C${n(f(96))} -44 ${n(f(56))} -66 ${n(f(34))} -104 C${n(f(6))} -62 ${n(f(-66))} -42 ${n(f(-132))} -50 C${n(f(-146))} -20 ${n(f(-150))} 6 ${n(f(-150))} 36Z`,
            h.c, { key: h.k(), shade: 14 }),
          line(`M${n(f(34))} -106 C${n(f(34))} -134 40 -158 54 -172 M${n(f(-20))} -80 C${n(f(-14))} -120 0 -150 22 -172`, { w: 6, color: h.dark }),
          merge([{ x: s * 118, y: -146, rx: 17, ry: 24 }], h.tie, { line: 7 }),
        ],
      }
    },
    pigtails: h => {
      const f = h.f
      const w = h.sw
      const tail = s => solid(`M${n(s * 150)} -30 C${n(s * 226 + w * 0.3)} -50 ${n(s * 252 + w * 0.6)} 40 ${n(s * 222 + w)} 142 C${n(s * 206 + w)} 168 ${n(s * 176 + w)} 160 ${n(s * 172 + w * 0.8)} 134 C${n(s * 176 + w * 0.5)} 90 ${n(s * 166)} 50 ${n(s * 138)} 30Z`, h.c, { key: h.k(), shade: 14 })
      return {
        back: [tail(-1), tail(1), merge([{ x: -166, y: -6, rx: 15, ry: 22 }, { x: 166, y: -6, rx: 15, ry: 22 }], h.tie, { line: 7 })],
        front: [
          solid(
            `M${n(f(-152))} 30 C-180 -20 -180 -106 -128 -158 C-74 -206 74 -206 128 -158 C180 -106 180 -20 ${n(f(152))} 30 C${n(f(150))} -4 ${n(f(146))} -24 ${n(f(134))} -40 C${n(f(104))} -34 ${n(f(94))} -52 ${n(f(88))} -64 C${n(f(70))} -40 ${n(f(26))} -40 ${n(f(6))} -62 C${n(f(-14))} -40 ${n(f(-62))} -40 ${n(f(-82))} -62 C${n(f(-94))} -46 ${n(f(-110))} -36 ${n(f(-134))} -40 C${n(f(-146))} -24 ${n(f(-150))} -4 ${n(f(-152))} 30Z`,
            h.c, { key: h.k(), shade: 14 }),
          line(`M0 -192 C-4 -164 ${n(f(-4))} -140 ${n(f(-2))} -116`, { w: 6, color: h.dark }),
        ],
      }
    },
    scarf: h => {
      // A headscarf that frames the face and falls over the shoulders.
      const f = h.f
      const w = h.sw * 0.4
      return {
        back: [solid(`M-150 40 C-190 130 ${n(-196 + w)} 210 ${n(-168 + w)} 262 C-70 300 70 300 ${n(168 + w)} 262 C${n(196 + w)} 210 190 130 150 40Z`, h.c, { key: h.k(), shade: 18 })],
        front: [
          solid(
            `M0 -200 C104 -200 178 -120 178 -10 C182 90 164 160 ${n(118 + w)} 214 C70 250 -70 250 ${n(-118 + w)} 214 C-164 160 -182 90 -178 -10 C-178 -120 -104 -200 0 -200Z M${n(f(0))} -122 C${n(f(-72))} -122 ${n(f(-124))} -70 ${n(f(-128))} 14 C${n(f(-126))} 90 ${n(f(-74))} 152 ${n(f(0))} 152 C${n(f(74))} 152 ${n(f(126))} 90 ${n(f(128))} 14 C${n(f(124))} -70 ${n(f(72))} -122 ${n(f(0))} -122Z`,
            h.c, { key: h.k(), shade: 14, rule: true }),
          line(`M${n(f(-134))} 90 C-120 160 -60 196 10 204 M${n(f(120))} 110 C110 170 60 200 -10 214 M${n(f(-90))} -112 C-60 -140 30 -150 90 -130`, { w: 6, color: h.dark }),
        ],
      }
    },
  }

  const HATS = {
    cap: (h, c) => {
      const s = Math.sin(h.turn)
      const x = s * 60
      return [
        solid(`M-164 -64 C-172 -168 -92 -226 0 -226 C92 -226 172 -168 164 -64 C100 -92 -100 -92 -164 -64Z`, c, { key: h.k(), shade: 16, inside: line(`M${n(x * 0.6)} -226 C${n(x + 16)} -180 ${n(x + 12)} -120 ${n(x)} -80 M-90 -200 C-110 -160 -112 -110 -100 -78 M90 -200 C110 -160 112 -110 100 -78`, { w: 5, color: shade(c) }) }),
        merge([{ x: 0, y: -226, rx: 13, ry: 9 }], c, { line: 7 }),
        solid(`M${n(-126 + x)} -74 C${n(-70 + x)} -108 ${n(70 + x)} -108 ${n(126 + x)} -74 C${n(150 + x * 1.7)} -46 ${n(120 + x * 1.9)} -28 ${n(80 + x * 1.9)} -36 C${n(30 + x * 1.8)} -46 ${n(-30 + x * 1.8)} -46 ${n(-80 + x * 1.9)} -36 C${n(-120 + x * 1.9)} -28 ${n(-150 + x * 1.7)} -46 ${n(-126 + x)} -74Z`, Kit.darker(c, 0.18), { key: h.k(), shade: 8 }),
      ]
    },
    beanie: (h, c) => [
      solid(`M-164 -70 C-176 -170 -96 -236 0 -238 C96 -236 176 -170 164 -70Z`, c, { key: h.k(), shade: 18, inside: line('M-104 -210 C-122 -170 -122 -130 -114 -100 M-40 -232 C-50 -190 -50 -140 -44 -100 M32 -232 C40 -190 40 -140 38 -100 M100 -210 C116 -170 116 -130 110 -100', { w: 6, color: shade(c) }) }),
      solid(`M-176 -100 C-120 -122 120 -122 176 -100 C186 -80 186 -58 174 -40 C120 -64 -120 -64 -174 -40 C-186 -58 -186 -80 -176 -100Z`, Kit.lighter(c, 0.14), { key: h.k(), shade: 9 }),
    ],
    headband: (h, c) => [solid(`M-160 -92 C-100 -128 100 -128 160 -92 C168 -76 168 -62 164 -50 C100 -86 -100 -86 -164 -50 C-168 -62 -168 -76 -160 -92Z`, c, { key: h.k(), shade: 8 })],
    chef: (h, c) => [merge(circles([[-92, -236, 58], [-26, -266, 64], [52, -262, 62], [104, -228, 54]]), c), solid('M-122 -228 L122 -228 L132 -96 C80 -116 -80 -116 -132 -96Z', c, { key: h.k(), shade: 14 })],
  }

  // ------------------------------------------------------------------ poses
  // Drawn for a person 1000 units tall standing on 0. L and R are the sides you see on the screen.
  // Arms: h = where the hand is, or a = angle from hanging (90 is straight out), r = how far it reaches. b pushes the elbow.
  // Feet: x, lift, turn. hip = height of the hips.

  const ARM = 236
  const LEG = 130
  const SH = [84, 290]
  const POSES = {
    stand: { L: { a: 11, r: 0.985 }, R: { a: 11, r: 0.985 } },
    relaxed: { hx: 12, hip: 296, lean: -2, tilt: 4, L: { a: 9, r: 0.985 }, R: { a: 19, r: 0.95 }, fL: [-46], fR: [70] },
    hips: { hx: 8, tilt: -3, L: { h: [-112, -398], b: 1.25, s: 'fist' }, R: { h: [112, -398], b: 1.25, s: 'fist' }, fL: [-62], fR: [62] },
    crossed: { lean: -2, tilt: 3, L: { h: [48, -462], b: 1.1, s: 'fist', up: 262 }, R: { h: [-48, -440], b: 1.1, s: 'fist', up: 262 }, fL: [-58], fR: [58] },
    shrug: { shrug: 1, tilt: 9, L: { h: [-196, -500], s: 'open!', up: 108, b: 1.2 }, R: { h: [196, -500], s: 'open!', up: 108, b: 1.2 } },
    wave: { lean: -3, tilt: 6, L: { a: 11, r: 0.98 }, R: { h: [226, -680], s: 'open', up: 168, wag: 1 } },
    point: { lean: 3, L: { a: 10, r: 0.95 }, R: { a: 88, r: 1.02, s: 'point' } },
    pointup: { tilt: -4, L: { h: [-112, -398], b: 1.25, s: 'fist' }, R: { h: [216, -650], s: 'point', up: 176 } },
    present: { lean: -3, tilt: 4, L: { a: 11, r: 0.98 }, R: { h: [232, -500], s: 'open!', up: 84 } },
    stop: { lean: -5, L: { a: 14, r: 0.97 }, R: { h: [196, -610], s: 'flat', up: 178 } },
    think: { lean: 2, tilt: 7, L: { h: [30, -452], b: 1.1, s: 'fist', up: 262 }, R: { h: [70, -590], b: 1.2, s: 'point', up: 196 } },
    facepalm: { bend: 0.5, nod: 0.55, tilt: 8, L: { a: 9, r: 0.98 }, R: { h: [66, -668], s: 'flat', up: 200, over: 1, b: 1.15 } },
    cheeks: { bend: 0.15, nod: 0.1, shrug: 0.6, L: { h: [-140, -636], s: 'flat', up: 176, over: 1, b: 1.25 }, R: { h: [140, -636], s: 'flat', up: 176, over: 1, b: 1.25 }, fL: [-40], fR: [40] },
    headgrab: { bend: 0.3, nod: 0.2, shrug: 0.7, L: { h: [-160, -800], s: 'open', up: 218, over: 1, b: 1.2 }, R: { h: [160, -800], s: 'open', up: 218, over: 1, b: 1.2 } },
    hide: { bend: 0.7, nod: 0.4, shrug: 1, L: { h: [-66, -660], s: 'flat', up: 184, over: 1, b: 1.3 }, R: { h: [66, -660], s: 'flat', up: 186, over: 1, b: 1.3 }, fL: [-36], fR: [36] },
    cheer: { hip: 304, nod: -0.4, L: { a: 140, r: 1.22, s: 'fist' }, R: { a: 140, r: 1.22, s: 'fist' }, fL: [-72], fR: [72] },
    armsout: { nod: -0.2, L: { a: 100, r: 1, s: 'open' }, R: { a: 100, r: 1, s: 'open' }, fL: [-66], fR: [66] },
    yes: { hip: 284, lean: 4, tilt: -6, L: { h: [-120, -440], s: 'fist', up: 200 }, R: { h: [216, -660], s: 'fist', up: 178 }, fL: [-70], fR: [70] },
    thumbsup: { lean: -2, tilt: 5, L: { a: 11, r: 0.98 }, R: { h: [178, -520], s: 'thumb!', up: 100 } },
    slump: { hip: 288, bend: 1, nod: 0.85, shrug: -1, L: { a: 1, r: 0.97 }, R: { a: 1, r: 0.97 }, fL: [-40], fR: [40] },
    hug: { bend: 0.5, nod: 0.3, shrug: 0.6, L: { h: [60, -500], b: 1.05, s: 'flat', up: 255 }, R: { h: [-60, -480], b: 1.05, s: 'flat', up: 255 }, fL: [-36], fR: [36] },
    heart: { tilt: 5, L: { a: 11, r: 0.98 }, R: { h: [18, -480], b: 1.1, s: 'flat', up: 238 } },
    beg: { hip: 280, bend: 0.3, nod: -0.4, L: { h: [-20, -530], b: 1.2, s: 'flat', up: 184 }, R: { h: [20, -530], b: 1.2, s: 'flat', up: 184 } },
    carry: { lean: -3, L: { h: [-104, -452], s: 'fist' }, R: { h: [104, -452], s: 'fist' } },
    offer: { lean: 5, L: { h: [70, -480], s: 'open!', up: 268 }, R: { h: [226, -520], s: 'open!', up: 92 } },
    drink: { nod: -0.45, tilt: -4, L: { a: 11, r: 0.98 }, R: { h: [92, -580], b: 1.25, s: 'fist', up: 205, over: 1 } },
    hold: { tilt: 3, L: { a: 11, r: 0.98 }, R: { h: [112, -470], b: 1.15, s: 'fist', up: 196 } },
    phone: { nod: 0.55, tilt: 5, L: { a: 11, r: 0.98 }, R: { h: [128, -470], b: 1.1, s: 'fist', up: 192 } },
    call: { tilt: 9, L: { h: [-112, -398], b: 1.25, s: 'fist' }, R: { h: [158, -660], b: 1.25, s: 'fist', up: 188, over: 1 } },
    push: { lean: 15, turn: 0.75, L: { h: [196, -560], s: 'flat', up: 185 }, R: { h: [286, -580], s: 'flat', up: 175 }, fL: [-118, 0, 14], fR: [36] },
    pull: { lean: -14, turn: 0.6, L: { h: [90, -520], s: 'fist' }, R: { h: [170, -520], s: 'fist' }, fL: [-20], fR: [96] },
    reach: { lean: 7, turn: 0.6, L: { a: -12, r: 0.94 }, R: { a: 84, r: 1.05, s: 'open' }, fL: [-70], fR: [52] },
    crouch: { hip: 168, bend: 0.3, L: { h: [-104, -300] }, R: { h: [104, -300] }, fL: [-74], fR: [74] },
    lift: { hip: 292, L: { a: 152, r: 1.5, s: 'fist' }, R: { a: 152, r: 1.5, s: 'fist' }, fL: [-92], fR: [92] },
    liftlow: { hip: 206, bend: 0.4, nod: -0.2, L: { a: 10, r: 0.98, s: 'fist' }, R: { a: 10, r: 0.98, s: 'fist' }, fL: [-92], fR: [92] },
    curl: { lean: -3, L: { a: 11, r: 0.98, s: 'fist' }, R: { h: [172, -540], b: 1.2, s: 'fist', up: 186 } },
    sit: { hip: 172, turn: 0.4, L: { h: [34, -240], b: 0.9 }, R: { h: [142, -240], b: 0.9 }, fL: [96], fR: [150], knee: 1 },
    sitslump: { hip: 166, turn: 0.4, lean: 13, bend: 0.8, nod: 0.75, L: { h: [104, -250] }, R: { h: [160, -250] }, fL: [96], fR: [150], knee: 1 },
    sitfront: { hip: 172, L: { h: [-70, -262] }, R: { h: [70, -262] }, fL: [-60], fR: [60], knee: 0, kb: 0.2 },
    drive: { hip: 172, L: { h: [-140, -380], s: 'fist', up: 196 }, R: { h: [140, -380], s: 'fist', up: 196 }, fL: [-56], fR: [56], knee: 0, kb: 0.2 },
    desk: { hip: 172, lean: 1, nod: 0.15, L: { h: [-112, -350], s: 'flat', up: 250 }, R: { h: [112, -350], s: 'flat', up: 250 }, fL: [-56], fR: [56], knee: 0, kb: 0.2 },
    chin: { hip: 172, lean: 5, bend: 0.4, tilt: 8, L: { h: [-60, -345], s: 'flat', up: 262 }, R: { h: [138, -470], b: 1.1, s: 'fist', up: 196, over: 1 }, fL: [-56], fR: [56], knee: 0, kb: 0.2 },
    floor: { hip: 58, turn: 0.4, bend: 0.5, L: { h: [110, -170], s: 'flat' }, R: { h: [160, -176], s: 'flat' }, fL: [118], fR: [160], knee: 1 },
    jump: { hip: 330, nod: -0.4, L: { a: 140, r: 1.1, s: 'open' }, R: { a: 140, r: 1.1, s: 'open' }, fL: [-70, 66, 20], fR: [70, 84, -20] },
    lie: { L: { a: 6, r: 0.96 }, R: { a: 6, r: 0.96 }, fL: [-30], fR: [30] },
    tada: { nod: -0.2, lean: -4, L: { a: 118, r: 1.05, s: 'open' }, R: { a: 70, r: 1.05, s: 'open' }, fL: [-70], fR: [60] },
    kick: { lean: -10, L: { a: 60, r: 0.95 }, R: { a: 80, r: 0.95 }, fL: [-14], fR: [150, 130, -40] },
    dance: { hip: 280, hx: 16, lean: -6, tilt: 8, L: { a: 120, r: 0.8, s: 'fist' }, R: { a: 50, r: 0.8, s: 'fist' }, fL: [-60], fR: [70, 16] },
    faint: { lean: -8, nod: -0.8, tilt: -14, L: { a: 40, r: 0.95 }, R: { h: [96, -770], s: 'flat', over: 1, up: 250 } },
  }

  const NUM = ['hip', 'hx', 'lean', 'bend', 'tilt', 'nod', 'shrug', 'turn', 'knee', 'kb', 'La', 'Lr', 'Lb', 'Lw', 'Lwag', 'Ra', 'Rr', 'Rb', 'Rw', 'Rwag', 'Lx', 'Ll', 'Lt', 'Rx', 'Rl', 'Rt']
  const armAt = (side, sx, sy, x, y) => ({ a: Math.atan2((x - sx) * side, y - sy) / RAD, r: Math.hypot(x - sx, y - sy) / ARM })
  const known = new Map()
  /** A pose as plain numbers. Hands given as points become an angle and a reach, so they travel in arcs. */
  const POSE_WORDS = { idle: 'relaxed', standing: 'stand', walk: 'relaxed', run: 'relaxed', sitting: 'sitfront', seated: 'sitfront', armsup: 'cheer', celebrate: 'cheer', victory: 'cheer', fistpump: 'yes', slouch: 'slump', defeated: 'slump', scared: 'cheeks', coffee: 'drink', eat: 'drink', text: 'phone', texting: 'phone', bow: 'slump', kneel: 'crouch', squat: 'crouch', deadlift: 'liftlow', overhead: 'lift', open: 'armsout', explain: 'present', talk: 'present', salute: 'faint', type: 'desk', lean: 'chin', sleep: 'lie', phonecall: 'call' }
  function readPose(name, flip) {
    if (typeof name === 'string' && !POSES[name] && POSE_WORDS[name]) name = POSE_WORDS[name]
    const own = typeof name === 'object'
    const key = `${name}${flip ? '-' : ''}`
    if (!own && known.has(key)) return known.get(key)
    let p = own ? name : POSES[name]
    if (!p) p = POSES.stand
    const base = own && p.from ? POSES[p.from] || {} : {}
    p = { ...base, ...p }
    if (flip) {
      const m = q => q && { ...q, ...(q.h ? { h: [-q.h[0], q.h[1]] } : {}) }
      const foot = q => q && [-q[0], q[1] || 0, -(q[2] || 0)]
      p = { ...p, L: m(p.R), R: m(p.L), fL: foot(p.fR || [48]), fR: foot(p.fL || [-48]), lean: -(p.lean || 0), tilt: -(p.tilt || 0), hx: -(p.hx || 0), turn: -(p.turn || 0), knee: -(p.knee || 0) }
    }
    const v = { hip: p.hip ?? 300, hx: p.hx || 0, lean: p.lean || 0, bend: p.bend || 0, tilt: p.tilt || 0, nod: p.nod || 0, shrug: p.shrug || 0, turn: p.turn || 0, knee: p.knee || 0, kb: p.kb ?? 1 }
    const b = body(v, 1)
    for (const k of ['L', 'R']) {
      const side = k === 'L' ? -1 : 1
      const q = p[k] || { a: 9, r: 0.96 }
      const s = b.shoulder(side)
      const at = q.h ? armAt(side, s[0], s[1], q.h[0], q.h[1]) : { a: q.a ?? 9, r: q.r ?? 0.96 }
      v[k + 'a'] = at.a
      v[k + 'r'] = at.r
      // The elbow falls outward and down, whatever the hand does.
      v[k + 'b'] = (q.b ?? 1) * (at.a < 0 ? 1 : at.a < 40 ? 1 : at.a > 74 ? -1 : lerp(1, -1, (at.a - 40) / 34))
      // up: which way the fingers point on the screen. 0 down, 90 outward, 180 up. Kept as a bend of the wrist.
      if (q.up !== undefined) {
        const H = [s[0] + side * Math.sin(at.a * RAD) * at.r * ARM, s[1] + Math.cos(at.a * RAD) * at.r * ARM]
        const pre = bez(...bent(s, H, ARM / 2 + 0.5, v[k + 'b'] * -side).pts, 0.8)
        const dir = Math.atan2(H[1] - pre[1], H[0] - pre[0]) / RAD - 90
        v[k + 'w'] = (((-side * q.up - dir) % 360) + 540) % 360 - 180
        v[k + 'w'] *= side
      } else v[k + 'w'] = q.w || 0
      v[k + 'wag'] = q.wag || 0
      v[k + 's'] = q.s || 'relax'
      v[k + 'o'] = q.over ? 1 : 0
      const f = p['f' + k] || [side * 48]
      v[k + 'x'] = f[0]
      v[k + 'l'] = f[1] || 0
      v[k + 't'] = f[2] || 0
    }
    if (!own) known.set(key, v)
    return v
  }

  /** Where the hips, the spine and the shoulders are for a pose. */
  function body(v, w) {
    const lean = v.lean * RAD
    // From the front a slouch sinks; from the side it bends forward.
    const T = SH[1] - v.bend * 26
    const H = [v.hx, -v.hip]
    const bend = v.bend * 0.24 * clamp((v.turn || 0) * 2.5, -1, 1) + lean
    const S = [H[0] + Math.sin(lean) * T * 0.5 + Math.sin(bend) * T * 0.5, H[1] - Math.cos(lean) * T * 0.5 - Math.cos(bend) * T * 0.5]
    const M = [H[0] + Math.sin(lean) * T * 0.52, H[1] - Math.cos(lean) * T * 0.52]
    const C = [2 * M[0] - (S[0] + H[0]) / 2, 2 * M[1] - (S[1] + H[1]) / 2]
    const turn = clamp(v.turn, -1, 1)
    const at = u => [(1 - u) * (1 - u) * S[0] + 2 * u * (1 - u) * C[0] + u * u * H[0], (1 - u) * (1 - u) * S[1] + 2 * u * (1 - u) * C[1] + u * u * H[1]]
    const pt = (u, x) => {
      const k = clamp(u, 0, 1)
      const p = at(k)
      const dx = 2 * (1 - k) * (C[0] - S[0]) + 2 * k * (H[0] - C[0])
      const dy = 2 * (1 - k) * (C[1] - S[1]) + 2 * k * (H[1] - C[1])
      const l = Math.hypot(dx, dy) || 1
      const over = u - k
      return [p[0] + (dy / l) * x + (dx / l) * over * T, p[1] - (dx / l) * x + (dy / l) * over * T]
    }
    const narrow = 1 - Math.abs(turn) * 0.16
    const shoulder = side => {
      const p = pt(0.055, side * SH[0] * w * narrow + turn * 6)
      return [p[0], p[1] - v.shrug * 20 + Math.max(0, v.bend) * 6]
    }
    return { S, H, pt, shoulder, narrow, turn, bend }
  }

  // ------------------------------------------------------------------ hands

  // Wrist at 0,0, fingers towards +y. m = the side the thumb is on.
  const HANDS = {
    relax: m => ({ s: [{ x: m * -1, y: 25, rx: 23, ry: 26 }, { d: `M${m * -13} 34 L${m * -13} 55`, w: 19 }, { d: 'M0 36 L0 60', w: 19 }, { d: `M${m * 13} 34 L${m * 12} 55`, w: 18 }, { d: `M${m * 17} 16 Q${m * 32} 26 ${m * 25} 42`, w: 17 }], l: `M${m * -6.5} 44 V60 M${m * 6.5} 44 V60` }),
    open: m => ({ s: [{ x: 0, y: 25, rx: 25, ry: 25 }, { d: `M${m * -13} 34 L${m * -30} 66`, w: 18 }, { d: `M${m * -2} 38 L${m * -5} 78`, w: 18 }, { d: `M${m * 11} 34 L${m * 19} 70`, w: 18 }, { d: `M${m * 17} 18 L${m * 46} 32`, w: 18 }], l: '' }),
    flat: m => ({ s: [{ x: 0, y: 25, rx: 25, ry: 26 }, { d: `M${m * -14} 34 L${m * -15} 66`, w: 18 }, { d: `M0 36 L0 74`, w: 18 }, { d: `M${m * 14} 34 L${m * 14} 67`, w: 18 }, { d: `M${m * 18} 18 L${m * 34} 40`, w: 17 }], l: `M${m * -7} 46 V72 M${m * 7} 46 V72` }),
    fist: m => ({ s: [{ d: `M${m * -8} 18 L${m * -8} 36 M${m * 8} 18 L${m * 8} 36`, w: 40 }, { d: `M${m * 20} 22 L${m * 2} 40`, w: 17 }], l: `M${m * 27} 26 Q${m * 18} 46 ${m * 1} 49 M${m * -10} 57 V46 M${m * -23} 50 V41 M${m * 4} 30 Q${m * -6} 34 ${m * -6} 42` }),
    point: m => ({ s: [{ d: `M${m * -7} 18 L${m * -7} 34 M${m * 7} 18 L${m * 7} 34`, w: 38 }, { d: `M${m * 13} 36 L${m * 15} 82`, w: 18 }, { d: `M${m * 20} 18 L${m * 2} 34`, w: 16 }], l: `M${m * -8} 53 V42 M${m * -21} 46 V38 M${m * 26} 24 Q${m * 16} 42 ${m * -2} 43` }),
    thumb: m => ({ s: [{ d: `M${m * -8} 18 L${m * -8} 36 M${m * 8} 18 L${m * 8} 36`, w: 40 }, { d: `M${m * 18} 24 Q${m * 30} 18 ${m * 54} 20`, w: 20 }], l: `M${m * 24} 36 H${m * -2} M${m * 22} 46 H${m * -2}` }),
    peace: m => ({ s: [{ d: `M${m * -7} 18 L${m * -7} 32 M${m * 7} 18 L${m * 7} 32`, w: 38 }, { d: `M${m * -2} 36 L${m * -12} 80`, w: 18 }, { d: `M${m * 12} 36 L${m * 26} 78`, w: 18 }, { d: `M${m * 20} 16 L${m * -4} 28`, w: 16 }], l: `M${m * 24} 24 Q${m * 12} 38 ${m * -8} 36` }),
  }

  const bez = (a, b, c, d, t) => {
    const u = 1 - t
    return [u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0], u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]]
  }
  /** One arm or leg: a bent tube with ink round it and a shadow along its lower right side. */
  const tube = (pts, from, to, w, fill, o = {}) => {
    const N = 7
    const q = Array.from({ length: N + 1 }, (_, k) => bez(...pts, lerp(from, to, k / N)))
    const d = (dx, dy) => q.map((p, k) => `${k ? 'L' : 'M'}${n(p[0] + dx)} ${n(p[1] + dy)}`).join(' ')
    const cap = o.cap || 'round'
    const st = (dd, col, ww) => `<path d="${dd}" fill="none" stroke="${col}" stroke-width="${n(ww)}" stroke-linecap="${cap}" stroke-linejoin="round"/>`
    const lw = (o.line ?? LINE) * pen
    return { ink: st(d(lw * 0.12, lw * 0.3), colours().line, w + lw * 2), fill: st(d(0, 0), shade(fill), w) + st(d(-w * 0.1, -w * 0.08), fill, w * 0.74) }
  }
  const bent = (A, B, len, side) => {
    const dx = B[0] - A[0]
    const dy = B[1] - A[1]
    const D = Math.hypot(dx, dy) || 1
    const l = Math.max(len, D / 2)
    const h = Math.sqrt(Math.max(0, l * l - (D * D) / 4)) * side
    const E = [(A[0] + B[0]) / 2 + (-dy / D) * h, (A[1] + B[1]) / 2 + (dx / D) * h]
    return { E, pts: [A, [lerp(A[0], E[0], 0.92), lerp(A[1], E[1], 0.92)], [lerp(B[0], E[0], 0.92), lerp(B[1], E[1], 0.92)], B] }
  }

  // ------------------------------------------------------------------ drawing one person

  const LOOK = { skin: '#f2b58c', hair: '#3b2430', cut: 'short', top: 'tee', topColour: 'accent', legs: 'pants', legsColour: '#35406b', shoes: '#f5f1ea', build: 1, face: 'round' }
  const SLEEVE = { tee: 0.4, shirt: 1, hoodie: 1, sweater: 1, jacket: 1, tank: 0, dress: 0.34, coat: 1, turtleneck: 1 }

  /**
   * s: everything about this moment (pose numbers, face numbers, gaze, turn of the head). p: who it is.
   * Returns { back, front }: the drawing, and where the head and hands are.
   */
  function drawPerson(p, s, id) {
    let kn = 0
    const key = () => `${id}k${++kn}`
    const L = colours()
    const fade = c => (p.fade ? mix(c, L.ground, p.fade) : hex(c))
    const skin = fade(p.skin)
    const hair = fade(p.hair)
    const topC = fade(p.topColour)
    const legC = fade(p.legsColour)
    const shoeC = fade(p.shoes)
    const trim = fade(p.trim || '#ffffff')
    const v = s.pose
    const w = p.build || 1
    const wide = 1 + (w - 1) * 0.75
    const B = body(v, wide)
    const pt = B.pt
    const P = (u, x) => { const q = pt(u, x); return `${n(q[0])} ${n(q[1])}` }
    const turn = B.turn
    const dress = p.top === 'dress'
    const out = []

    // Shadow on the ground
    if (s.ground !== false) {
      const up = s.lift || 0
      const k = Math.max(0.35, 1 - up / 500)
      out.push(`<ellipse cx="${n(v.hx * 0.6 + (v.Lx + v.Rx) / 2)}" cy="${n(6 + up)}" rx="${n((118 + Math.abs(v.Rx - v.Lx) * 0.42) * k * wide)}" ry="${n(19 * k)}" fill="${L.line}" opacity="0.2"/>`)
    }

    // Head: where it sits. It follows the shoulders a little late.
    const S = B.S
    const ha = B.bend * 0.55 + (s.tilt || 0) * RAD
    const hc = [S[0] + Math.sin(B.bend * 0.8) * 180 + turn * 10 + (s.hx || 0), S[1] - Math.cos(B.bend * 0.8) * 176 + v.bend * 30 + Math.max(0, v.nod) * 12 + (s.hy || 0)]
    const yaw = clamp(s.yaw, -0.74, 0.74)
    const head = `translate(${n(hc[0])} ${n(hc[1])}) rotate(${n(ha / RAD)})`
    const hb = { f: x => frontX(x, yaw), turn: yaw, sw: clamp(s.swing || 0, -46, 46), c: hair, dark: mix(shade(hair), L.line, 0.35), tie: fade(p.tie || 'accent'), k: key, blobShade: list => list.map(c => `<ellipse cx="${n(c.x)}" cy="${n(c.y)}" rx="${n(c.rx)}" ry="${n(c.rx)}" fill="${shade(hair)}"/>`).join('') }
    const cut = p.hat && (p.cut === 'afro' || p.cut === 'bun') ? 'short' : p.cut
    const H = (HAIR[cut] || HAIR.short)(hb)

    if (H.back && !s.back) out.push(`<g transform="${head}">${H.back.join('')}</g>`)

    // Arms
    const shirtKey = `${id}shirt`
    const sleeve = SLEEVE[p.top] ?? 1
    const arm = k => {
      const side = k === 'L' ? -1 : 1
      const A = B.shoulder(side)
      let hand
      let side2 = v[k + 'b']
      const grab = s.grab && s.grab[k]
      let ang = v[k + 'a']
      let rr = v[k + 'r']
      if (grab && grab.w > 0) {
        const g = armAt(side, A[0], A[1], grab.x, grab.y)
        const e = g.a < 40 ? 1 : g.a > 74 ? -1 : lerp(1, -1, (g.a - 40) / 34)
        ang = lerp(ang, g.a, grab.w)
        rr = lerp(rr, g.r, grab.w)
        side2 = lerp(side2, e, grab.w)
      }
      hand = [A[0] + side * Math.sin(ang * RAD) * rr * ARM, A[1] + Math.cos(ang * RAD) * rr * ARM]
      // A hand on the face follows it when the head turns, so it never covers the far eye.
      if (v[k + 'o'] && side * s.yaw > 0.1) hand[0] += side * Math.sin(Math.min(0.74, Math.abs(s.yaw))) * 46
      const { E, pts } = bent(A, hand, ARM / 2 + 0.5, side2 * -side)
      const pre = bez(...pts, 0.8)
      const dir = Math.atan2(hand[1] - pre[1], hand[0] - pre[0]) / RAD - 90
      const wag = v[k + 'wag'] ? Math.sin(s.t * Math.PI * 2 * 1.9) * 20 * v[k + 'wag'] : 0
      const rot = dir + v[k + 'w'] * side + wag * side
      const shape = v[k + 's'] || 'relax'
      const flipThumb = /!$/.test(shape)
      const m = -side * (flipThumb ? -1 : 1)
      const h = (HANDS[shape.replace('!', '')] || HANDS.relax)(m)
      const sw = 60 * lerp(1, wide, 0.5)
      const bare = tube(pts, sleeve >= 1 ? 0.8 : Math.max(0, sleeve - 0.08), 1, 43, skin)
      const cloth = sleeve > 0 ? tube(pts, 0, sleeve >= 1 ? 0.9 : sleeve, sw, topC, { cap: sleeve >= 1 ? 'round' : 'butt' }) : null
      const cuffAt = sleeve >= 1 && p.top !== 'jacket' && p.top !== 'coat'
      let art = bare.ink
      const handArt = `<g transform="translate(${n(hand[0])} ${n(hand[1])}) rotate(${n(rot)}) scale(1.02)">${merge(h.s, skin)}${h.l ? line(h.l, { w: 5, color: mix(skin, L.line, 0.8) }) : ''}</g>`
      const held = s.held && s.held[k]
      art += bare.fill
      const heldArt = held ? `<g transform="translate(${n(hand[0] - Math.sin(rot * RAD) * 28)} ${n(hand[1] + Math.cos(rot * RAD) * 28)}) rotate(${n(held.free ? rot : held.rot || 0)}) scale(${n(held.scale * 100) / 100})">${held.art}</g>` : ''
      if (!cloth) art += heldArt + handArt
      if (cloth) {
        const ball = (r, c, d = 0) => `<circle cx="${n(A[0] + d * 0.12)}" cy="${n(A[1] + d * 0.3)}" r="${n(r)}" fill="${c}"/>`
        art += (sleeve < 1 ? ball(sw / 2 + LINE * pen, L.line, LINE * pen) : '') + cloth.ink + (sleeve < 1 ? ball(sw / 2, topC) : '') + cloth.fill
        // The shoulder melts into the shirt: its round ink end is painted over, inside the shirt only.
        const close = v[k + 'o'] || (Math.hypot(hand[0] - hc[0], hand[1] - hc[1]) < 172 && hand[1] > hc[1] - 90)
        if (!(close && ['scarf', 'long', 'bob', 'pigtails'].includes(cut))) art += `<g clip-path="url(#${shirtKey})"><circle cx="${n(A[0])}" cy="${n(A[1])}" r="${n(sw / 2 + LINE * pen + 3)}" fill="${topC}"/></g>`
        art += heldArt + handArt
        if (cuffAt) {
          const a = bez(...pts, 0.83)
          const b2 = bez(...pts, 0.93)
          const cc = tube([a, a, b2, b2], 0, 1, sw * 0.86, p.top === 'hoodie' || p.top === 'sweater' || p.top === 'turtleneck' ? shade(topC) : trim)
          art += cc.ink + cc.fill
        }
        if (sleeve < 1) {
          const q = bez(...pts, sleeve)
          const q0 = bez(...pts, sleeve - 0.06)
          const l = Math.hypot(q[0] - q0[0], q[1] - q0[1]) || 1
          const nx = -(q[1] - q0[1]) / l
          const ny = (q[0] - q0[0]) / l
          art += line(`M${n(q[0] + (nx * sw) / 2)} ${n(q[1] + (ny * sw) / 2)} L${n(q[0] - (nx * sw) / 2)} ${n(q[1] - (ny * sw) / 2)}`, { w: 9 })
        }
      }
      return { art, hand, A, E, rot }
    }
    const arms = { L: arm('L'), R: arm('R') }
    const near = k => {
      const h = arms[k].hand
      const d = Math.hypot(h[0] - hc[0], h[1] - hc[1])
      return v[k + 'o'] || (d < 172 && h[1] > hc[1] - 90)
    }
    // Which arm is on the far side of the body
    const far = Math.abs(turn) > 0.3 ? (turn > 0 ? 'R' : 'L') : null
    const behind = k => (far === k && !near(k)) || (s.back && v[k + 'a'] < 60)

    for (const k of ['L', 'R']) if (behind(k)) out.push(arms[k].art)

    // Legs
    const legs = []
    const shorts = p.legs === 'shorts' || p.legs === 'skirt' || dress
    const legCol = shorts ? skin : legC
    for (const k of turn > 0 ? ['R', 'L'] : ['L', 'R']) {
      const side = k === 'L' ? -1 : 1
      const hip = pt(0.98, side * 45 * wide * B.narrow)
      const foot = [v[k + 'x'] * lerp(1, wide, 0.6) + v.hx * 0, -42 - v[k + 'l']]
      const knee = clamp(v.knee || turn * 1.6, -1, 1)
      const dirn = Math.abs(knee) > 0.3 ? -Math.sign(knee) : -side
      const leg = bent([hip[0], hip[1] + 8], foot, LEG, dirn * v.kb * (Math.abs(knee) > 0.3 ? Math.min(1, Math.abs(knee) * 1.4) : 1))
      const wd = (shorts ? 50 : 76) * lerp(1, wide, 0.7)
      // Shoe: a chunky one, turned out a little when we see the person from the front
      const d = clamp(side * 0.42 + turn * 1.6 + (v.knee || 0) * 0.5, -1, 1)
      const xl = -36 - 48 * Math.max(0, -d)
      const xr = 36 + 48 * Math.max(0, d)
      const an = d > 0 ? xl : xr
      const sd = d > 0 ? 1 : -1
      const toe = d > 0 ? xr : xl
      const top = p.boots ? -46 : -20
      const shoe = `M${n(an + sd * 3)} 42 L${n(toe - sd * 10)} 42 Q${n(toe + sd * 6)} 41 ${n(toe + sd * 2)} 20 Q${n(toe - sd * 8)} -8 ${n(sd * 28)} -14 L${n(sd * 26)} ${top} L${n(an + sd * 7)} ${top} Q${n(an - sd * 6)} 12 ${n(an + sd * 3)} 42Z`
      const shoeArt = p.shoes === 'none' ? merge([{ d: `M${n(an + sd * 24)} 22 L${n(toe - sd * 20)} 26`, w: 32 }, { d: 'M0 -20 V16', w: 42 }], skin) : solid(shoe, shoeC, { key: key(), shade: 10, inside: path('M-110 27 H110 V60 H-110Z', lightness(shoeC) > 0.8 ? mix(shoeC, L.line, 0.2) : '#fbf6ec') + line('M-110 26 H110', { w: 5 }) + (p.boots ? '' : line(`M${n(sd * 30)} -8 l${n(sd * 12)} 9 M${n(sd * 44)} -4 l${n(sd * 11)} 9`, { w: 5, color: mix(shoeC, L.line, 0.65) })) })
      const shoeG = `<g transform="translate(${n(foot[0])} ${n(foot[1])}) rotate(${n(v[k + 't'])})">${shoeArt}</g>`
      const across = (u, ww, w0 = 9, colour) => { const q = bez(...leg.pts, u); const q0 = bez(...leg.pts, u - 0.05); const l = Math.hypot(q[0] - q0[0], q[1] - q0[1]) || 1; const ax = (-(q[1] - q0[1]) / l) * (ww / 2); const ay = ((q[0] - q0[0]) / l) * (ww / 2); return line(`M${n(q[0] + ax)} ${n(q[1] + ay)} L${n(q[0] - ax)} ${n(q[1] - ay)}`, { w: w0, color: colour }) }
      let g
      if (shorts) {
        const t1 = tube(leg.pts, 0, 1, wd, legCol, { cap: 'butt' })
        const sock = p.shoes !== 'none' && !p.boots ? tube(leg.pts, 0.86, 1, wd + 1, '#ffffff', { cap: 'butt' }) : null
        g = t1.ink + t1.fill + (sock ? sock.fill + across(0.86, wd, 6) : '') + shoeG
        if (p.legs === 'shorts' && !dress) {
          const sh = tube(leg.pts, 0, 0.48, 84 * lerp(1, wide, 0.7), legC, { cap: 'butt' })
          g += sh.ink + sh.fill + across(0.48, 84 * lerp(1, wide, 0.7) + 8)
        }
      } else {
        const t1 = tube(leg.pts, 0, 0.97, wd, legC, { cap: 'butt' })
        const cuff = p.legs === 'joggers' ? tube(leg.pts, 0.85, 0.97, wd * 0.96, shade(legC), { cap: 'butt' }).fill + across(0.85, wd, 6) : p.legs === 'jeans' ? tube(leg.pts, 0.86, 0.97, wd, Kit.lighter(legC, 0.22), { cap: 'butt' }).fill + across(0.86, wd, 6) : ''
        g = shoeG + t1.ink + t1.fill + cuff + across(0.975, wd + 8)
      }
      legs.push(g)
    }
    out.push(...legs)

    // Hips, so that both legs and the shirt read as one body
    const hw = 88 * wide * B.narrow
    if (!dress && p.legs !== 'skirt') {
      const hp = `M${P(0.86, -hw)} L${P(0.86, hw)} L${P(1.1, hw + 1)} Q${P(1.2, 0)} ${P(1.1, -hw - 1)}Z`
      out.push(path(hp, legC))
    }
    if (p.legs === 'skirt' || dress) {
      const c = dress ? topC : legC
      const d = `M${P(0.8, -hw * 0.94)} C${P(1.1, -hw * 1.2)} ${P(1.3, -hw * 1.5)} ${P(1.62, -hw * 1.66)} Q${P(1.76, 0)} ${P(1.62, hw * 1.66)} C${P(1.3, hw * 1.5)} ${P(1.1, hw * 1.2)} ${P(0.8, hw * 0.94)}Z`
      out.push(solid(d, c, { key: key(), shade: 18, inside: line(`M${P(1.15, -hw * 0.4)} L${P(1.62, -hw * 0.75)} M${P(1.15, hw * 0.4)} L${P(1.62, hw * 0.72)}`, { w: 6, color: shade(c) }) }))
    }

    // Neck
    const neckTop = [hc[0] + Math.sin(ha) * -100, hc[1] + 110]
    const neckPts = [[S[0] + turn * 5, S[1] + 26], [S[0] + turn * 5, S[1] + 10], neckTop, neckTop]
    const collarHigh = p.top === 'turtleneck'
    const nk = tube(neckPts, 0, 1, collarHigh ? 82 : 60, collarHigh ? topC : skin, { cap: 'butt' })

    // Shirt
    const sw = 101 * wide * B.narrow
    const bl = w > 1.12 ? (w - 1) * 95 : 0
    const drop = p.top === 'coat' ? 1.5 : 1.06
    const sL = arms.L.A
    const sR = arms.R.A
    const u0 = v.shrug * -20
    const nx = 40
    const tp = (u, x, dy = 0) => { const q = pt(u, x); return `${n(q[0])} ${n(q[1] + dy)}` }
    const shirt = `M${tp(-0.035, -nx + turn * 5)} C${tp(-0.02, -sw * 0.66, u0 * 0.6)} ${tp(0.0, -sw * 0.96, u0)} ${tp(0.12, -sw * 1.02, u0 * 0.8)} C${tp(0.3, -sw * 0.98)} ${tp(0.42, -sw * 0.9 - bl)} ${tp(0.62, -sw * 0.88 - bl + Math.min(0, turn) * bl * 0.3)} C${tp(0.8, -sw * 0.88 - bl)} ${tp(0.9, -sw * 0.92 - bl * 0.7)} ${tp(drop, -sw * 0.95 - bl * 0.3)} Q${tp(drop + 0.07, 0)} ${tp(drop, sw * 0.95 + bl * 0.3)} C${tp(0.9, sw * 0.92 + bl * 0.7)} ${tp(0.8, sw * 0.88 + bl)} ${tp(0.62, sw * 0.88 + bl + Math.max(0, turn) * bl * 0.3)} C${tp(0.42, sw * 0.9 + bl)} ${tp(0.3, sw * 0.98)} ${tp(0.12, sw * 1.02, u0 * 0.8)} C${tp(0, sw * 0.96, u0)} ${tp(-0.02, sw * 0.66, u0 * 0.6)} ${tp(-0.035, nx + turn * 5)} Q${tp(0.05, turn * 12)} ${tp(-0.035, -nx + turn * 5)}Z`
    let on = ''
    const cx = turn * 34
    const dark = shade(topC)
    if (p.pattern === 'stripes') for (const u of [0.2, 0.42, 0.64, 0.86]) on += `<path d="M${P(u, -170)} Q${P(u + 0.07, cx)} ${P(u, 170)}" fill="none" stroke="${trim}" stroke-width="25"/>`
    if (p.pattern === 'band') on += `<path d="M${P(0.42, -170)} Q${P(0.5, cx)} ${P(0.42, 170)}" fill="none" stroke="${trim}" stroke-width="52"/>`
    if (p.pattern === 'dots') for (const [u, x] of [[0.22, -60], [0.22, 10], [0.22, 78], [0.42, -26], [0.42, 46], [0.62, -62], [0.62, 10], [0.62, 78], [0.82, -26], [0.82, 46]]) { const q = pt(u, x + cx * 0.6); on += `<circle cx="${n(q[0])}" cy="${n(q[1])}" r="10" fill="${trim}"/>` }
    if (p.top === 'hoodie') on += line(`M${P(0.6, cx - 58)} C${P(0.66, cx - 62)} ${P(0.8, cx - 80)} ${P(0.9, cx - 82)} L${P(0.9, cx + 82)} C${P(0.8, cx + 80)} ${P(0.66, cx + 62)} ${P(0.6, cx + 58)} Z`, { w: 6, color: mix(dark, L.line, 0.55) }) + path(`M${P(0.985, -170)} Q${P(1.05, 0)} ${P(0.985, 170)} L${P(1.2, 170)} L${P(1.2, -170)}Z`, dark)
    if (p.top === 'sweater' || p.top === 'turtleneck') on += path(`M${P(0.965, -170)} Q${P(1.03, 0)} ${P(0.965, 170)} L${P(1.2, 170)} L${P(1.2, -170)}Z`, dark) + line(`M${P(0.965, -170)} Q${P(1.03, 0)} ${P(0.965, 170)}`, { w: 6 })
    if (p.top === 'shirt') on += line(`M${P(0.04, cx)} L${P(1.12, cx * 0.9)}`, { w: 6, color: mix(dark, L.line, 0.5) }) + [0.26, 0.48, 0.7, 0.92].map(u => { const q = pt(u, cx + 13); return `<circle cx="${n(q[0])}" cy="${n(q[1])}" r="5.5" fill="${L.line}"/>` }).join('')
    if (p.top === 'jacket' || p.top === 'coat') on += path(`M${P(-0.1, cx * 0.4 - 38)} L${P(-0.1, cx * 0.4 + 38)} L${P(1.7, cx + 24)} L${P(1.7, cx - 24)}Z`, fade(p.under || '#f5f1ea')) + line(`M${P(-0.1, cx * 0.4 - 38)} L${P(1.7, cx - 24)} M${P(-0.1, cx * 0.4 + 38)} L${P(1.7, cx + 24)}`, { w: 8 }) + line(`M${P(0.7, cx - 78)} L${P(0.68, cx - 44)} M${P(0.7, cx + 78)} L${P(0.68, cx + 44)}`, { w: 6, color: mix(dark, L.line, 0.5) })
    if (p.badge) { const q = pt(0.3, cx + 34); on += `<circle cx="${n(q[0])}" cy="${n(q[1])}" r="15" fill="${trim}"/>` }
    if (!s.back) out.push(nk.ink, nk.fill, collarHigh ? '' : tube(neckPts, 0.3, 1, 60, shade(skin), { cap: 'butt' }).fill)
    out.push(solid(shirt, topC, { key: shirtKey, shade: 17, inside: on }))
    // Neckline
    const collar = []
    if (!s.back) {
      if (p.top === 'hoodie') {
        collar.push(merge([{ d: `M${tp(-0.06, -52 + turn * 5)} Q${tp(0.03, -44 + turn * 8)} ${tp(0.125, cx * 0.7 - 6)}`, w: 26 }, { d: `M${tp(-0.06, 52 + turn * 5)} Q${tp(0.03, 44 + turn * 8)} ${tp(0.125, cx * 0.7 + 6)}`, w: 26 }], topC))
        collar.push(line(`M${P(0.15, cx * 0.7 - 17)} L${P(0.33, cx * 0.7 - 22)} M${P(0.15, cx * 0.7 + 17)} L${P(0.3, cx * 0.7 + 24)}`, { w: 7, color: trim }))
      } else if (p.top === 'shirt') {
        out.push(solid(`M${tp(-0.07, -44 + turn * 5)} L${tp(0.05, cx * 0.7)} L${tp(0.13, cx * 0.7 - 36)} L${tp(0.0, -62 + turn * 5)}Z`, Kit.lighter(topC, 0.2), { shade: 0, line: 7 }), solid(`M${tp(-0.07, 44 + turn * 5)} L${tp(0.05, cx * 0.7)} L${tp(0.13, cx * 0.7 + 36)} L${tp(0.0, 62 + turn * 5)}Z`, Kit.lighter(topC, 0.2), { shade: 0, line: 7 }))
        if (p.tie_) out.push(solid(`M${P(0.05, cx * 0.7 - 13)} L${P(0.05, cx * 0.7 + 13)} L${P(0.12, cx * 0.7 + 8)} L${P(0.55, cx + 20)} L${P(0.64, cx)} L${P(0.55, cx - 20)} L${P(0.12, cx * 0.7 - 8)}Z`, fade(p.tie_), { key: key(), shade: 7, line: 7 }))
      } else if (p.top !== 'turtleneck' && p.top !== 'jacket' && p.top !== 'coat') {
        const deep = p.top === 'tank' ? 0.16 : p.top === 'dress' ? 0.1 : 0.055
        out.push(path(`M${tp(-0.05, -nx + 5 + turn * 5)} Q${tp(deep + 0.02, turn * 12)} ${tp(-0.05, nx - 5 + turn * 5)}Z`, shade(skin)))
        out.push(line(`M${tp(-0.045, -nx + turn * 5)} Q${tp(deep + 0.03, turn * 12)} ${tp(-0.045, nx + turn * 5)}`, { w: 14 }), line(`M${tp(-0.045, -nx + turn * 5)} Q${tp(deep + 0.03, turn * 12)} ${tp(-0.045, nx + turn * 5)}`, { w: 5, color: p.pattern ? trim : dark }))
      }
    }
    if (p.apron && !s.back) {
      const a = fade(p.apron)
      out.push(line(`M${P(0.2, cx - 46)} L${P(-0.05, -34 + turn * 5)} M${P(0.2, cx + 46)} L${P(-0.05, 34 + turn * 5)}`, { w: 13 }), solid(`M${P(0.18, cx - 54)} L${P(0.18, cx + 54)} L${P(0.5, cx * 0.8 + 62)} L${P(0.56, sw * 0.86)} C${P(0.9, sw * 0.98)} ${P(1.2, sw * 0.96)} ${P(1.46, sw * 0.86)} Q${P(1.52, 0)} ${P(1.46, -sw * 0.86)} C${P(1.2, -sw * 0.96)} ${P(0.9, -sw * 0.98)} ${P(0.56, -sw * 0.86)} L${P(0.5, cx * 0.8 - 62)}Z`, a, { key: key(), shade: 14, inside: line(`M${P(0.78, cx * 0.8 - 46)} L${P(0.8, cx * 0.8 + 46)} L${P(1.04, cx * 0.8 + 42)} L${P(1.03, cx * 0.8 - 42)}Z`, { w: 6, color: mix(shade(a), L.line, 0.4) }) }))
    }

    // Arms in front of the body
    const front = []
    for (const k of ['L', 'R'])
      if (!behind(k)) {
        const a = arms[k]
        ;(near(k) ? front : out).push(a.art)
      }

    out.push(...collar)

    // Two hands on one thing
    if (s.held && s.held.both) {
      const a = arms.L.hand
      const b = arms.R.hand
      const h = s.held.both
      const la = arms.L.rot * RAD
      const ra = arms.R.rot * RAD
      const p1 = [a[0] - Math.sin(la) * 28, a[1] + Math.cos(la) * 28]
      const p2 = [b[0] - Math.sin(ra) * 28, b[1] + Math.cos(ra) * 28]
      const g = `<g transform="translate(${n((p1[0] + p2[0]) / 2)} ${n((p1[1] + p2[1]) / 2)}) rotate(${n(Math.atan2(p2[1] - p1[1], p2[0] - p1[0]) / RAD + (h.rot || 0))}) scale(${h.scale})">${h.art}</g>`
      h.behind ? out.splice(1, 0, g) : out.push(g)
      if (!h.behind && h.grip) for (const k of ['L', 'R']) out.push(`<g transform="translate(${n(arms[k].hand[0])} ${n(arms[k].hand[1])}) rotate(${n(arms[k].rot)})">${merge(HANDS.fist(k === 'L' ? 1 : -1).s, skin)}${line(HANDS.fist(k === 'L' ? 1 : -1).l, { w: 5, color: mix(skin, L.line, 0.8) })}</g>`)
    }

    // The head
    const f = s.face
    const ink = L.line
    const hp = headPath(p, yaw, 0)
    const c = { skin, ink, iris: p.eyes ? fade(p.eyes) : null, lashes: p.lashes, brow: p.brow ? fade(p.brow) : cut === 'scarf' ? fade('#33222b') : lightness(hair) > 0.66 ? mix(hair, L.line, 0.4) : mix(hair, L.line, 0.55), browW: p.browW }
    const ear = side => {
      const z = -side * Math.sin(yaw)
      const x = side * 152 * Math.cos(yaw) - Math.sin(yaw) * 8
      const earSkin = s.flush > 0.5 ? mix(skin, '#e8344a', 0.5) : skin
      const e = solid(`M${n(x - 24)} 14 C${n(x - 26)} -22 ${n(x + 26)} -22 ${n(x + 24)} 14 C${n(x + 22)} 46 ${n(x - 22)} 46 ${n(x - 24)} 14Z`, earSkin, { key: key(), shade: 6 }) + line(`M${n(x - 9)} 4 q10 -12 16 2 q0 12 -10 16`, { w: 5, color: mix(skin, ink, 0.55) })
      return { e, z }
    }
    const hasEars = !['bob', 'long', 'scarf', 'afro'].includes(cut)
    const ears = hasEars ? [ear(-1), ear(1)] : []
    let art = ears.filter(e => e.z <= 0.3).map(e => e.e).join('')
    const nod = s.nod
    if (s.back) {
      art += solid(hp, skin, { key: key(), shade: 14 })
      const cover = cut === 'none' ? '' : solid('M0 -200 C110 -204 180 -130 172 -30 C170 60 140 110 96 122 C40 134 -40 134 -96 122 C-140 110 -170 60 -172 -30 C-180 -130 -110 -204 0 -200Z', hair, { key: key(), shade: 18, inside: line('M-60 -60 C-50 -10 -56 50 -44 100 M10 -70 C14 -10 4 50 10 106 M76 -56 C70 -10 76 40 60 98', { w: 6, color: hb.dark }) })
      art += cover + (H.back && ['long', 'bun', 'ponytail', 'pigtails', 'scarf', 'afro'].includes(cut) ? H.back.join('') : '')
    } else {
      // Blush, nose, the shadow that the hair throws on the forehead: all inside the head
      const bl = clamp(f.bl, 0, 2)
      const bx = side => frontX(side * 98, yaw)
      const bk = side => squeeze(side * 98, yaw) / squeeze(98, 0)
      const pink = mix(skin, lightness(skin) < 0.5 ? '#d9483f' : '#ff5d5d', 0.42)
      let inHead = ''
      if (s.flush > 0.01) {
        const top = lerp(176, -190, clamp(s.flush))
        inHead += `<path d="M-200 ${n(top + 10)} Q-100 ${n(top - 14)} 0 ${n(top + 6)} T200 ${n(top)} V220 H-200Z" fill="${mix(skin, '#e8344a', 0.5)}"/>`
      }
      const hairShadow = (H.front || []).join('').match(/d="([^"]+)"/)
      if (hairShadow && cut !== 'curly') inHead += path(hairShadow[1], shade(skin), ' transform="translate(5 19)"')
      if (cut === 'curly') inHead += `<path d="M-170 -90 C-90 -50 90 -50 170 -90 V-170 H-170Z" fill="${shade(skin)}"/>`
      if (p.beard === 'stubble' || p.beard === 'full') {
        const bc = p.beard === 'full' ? hair : mix(skin, hair, 0.3)
        const fx = x => frontX(x, yaw)
        inHead += path(`M-190 -30 L${n(fx(-146))} -30 C${n(fx(-142))} 34 ${n(fx(-116))} 74 ${n(fx(-66))} 72 C${n(fx(-30))} 64 ${n(fx(30))} 64 ${n(fx(66))} 72 C${n(fx(116))} 74 ${n(fx(142))} 34 ${n(fx(146))} -30 L190 -30 V200 H-190Z`, bc)
      }
      if (bl > 0.05) for (const sd of [-1, 1]) if (bk(sd) > 0.22) {
        inHead += `<ellipse cx="${n(bx(sd))}" cy="${n(66 + nod * 24)}" rx="${n(30 * Math.sqrt(bk(sd)) * Math.min(1.25, 0.7 + bl * 0.4))}" ry="${n(18 * Math.min(1.2, 0.75 + bl * 0.3))}" fill="${pink}" opacity="${n(Math.min(1, bl) * 10) / 10}"/>`
        if (bl > 0.95) inHead += line(`M${n(bx(sd) - 13)} ${n(72 + nod * 24)} l7 -14 M${n(bx(sd) + 2)} ${n(73 + nod * 24)} l7 -14`, { w: 5, color: mix(pink, '#b3203a', 0.55) })
      }
      if (p.freckles) for (const [x, y] of [[-104, 50], [-86, 60], [-98, 72], [104, 50], [86, 60], [98, 72]]) inHead += `<circle cx="${n(frontX(x, yaw))}" cy="${n(y + nod * 24)}" r="4.2" fill="${mix(skin, '#7a3320', 0.5)}"/>`
      art += solid(hp, skin, { key: key(), shade: 15, inside: inHead })
      art += ears.filter(e => e.z > 0.3).map(e => e.e).join('')
      // Nose
      const nz = frontX(0, yaw * 1.18)
      const ny = 50 + nod * 30
      const ns = yaw < -0.08 ? -1 : 1
      const nose = { button: [13, 10], long: [15, 20], wide: [19, 11] }[p.nose || 'button']
      art += mouth(c, f, yaw, nod, key())
      if (p.beard === 'moustache' || p.beard === 'full') {
        const mx = frontX(0, yaw)
        art += path(`M${n(mx)} ${n(70 + nod * 24)} C${n(mx + 20)} ${n(60 + nod * 24)} ${n(mx + 48)} ${n(66 + nod * 24)} ${n(mx + 60)} ${n(88 + nod * 24)} C${n(mx + 38)} ${n(90 + nod * 24)} ${n(mx + 16)} ${n(90 + nod * 24)} ${n(mx)} ${n(80 + nod * 24)} C${n(mx - 16)} ${n(90 + nod * 24)} ${n(mx - 38)} ${n(90 + nod * 24)} ${n(mx - 60)} ${n(88 + nod * 24)} C${n(mx - 48)} ${n(66 + nod * 24)} ${n(mx - 20)} ${n(60 + nod * 24)} ${n(mx)} ${n(70 + nod * 24)}Z`, hair)
      }
      art += eye(c, -1, f, s.gaze, yaw, nod, key()) + eye(c, 1, f, s.gaze, yaw, nod, key())
      art += path(`M${n(nz - nose[0])} ${n(ny)} C${n(nz - nose[0])} ${n(ny - nose[1] * 1.5)} ${n(nz + nose[0])} ${n(ny - nose[1] * 1.5)} ${n(nz + nose[0])} ${n(ny)} C${n(nz + nose[0] * 0.8)} ${n(ny + nose[1])} ${n(nz - nose[0] * 0.8)} ${n(ny + nose[1])} ${n(nz - nose[0])} ${n(ny)}Z`, mix(shade(skin), pink, 0.35)) + line(`M${n(nz - nose[0] * ns)} ${n(ny + nose[1] * 0.2)} Q${n(nz)} ${n(ny + nose[1] * 1.3)} ${n(nz + nose[0] * ns)} ${n(ny - nose[1] * 0.1)}`, { w: 6, color: mix(skin, ink, 0.78) })
      // Under a hat only the lower part of the hair shows
      const hk = key()
      const under = p.hat && p.hat !== 'headband' && cut !== 'scarf'
      art += under ? `<clipPath id="${hk}"><rect x="-300" y="-84" width="600" height="600"/></clipPath><g clip-path="url(#${hk})">${(H.front || []).join('')}</g>` : (H.front || []).join('')
      art += brow(c, -1, f, yaw, nod) + brow(c, 1, f, yaw, nod)
      if (p.glasses) {
        const e = side => ({ x: frontX(side * 63, yaw), k: Math.sqrt(squeeze(side * 63, yaw) / squeeze(63, 0)) })
        const a = e(-1)
        const b = e(1)
        const gy = 13 + nod * 26
        const lens = (q, sd) => (p.glasses === 'square' ? `M${n(q.x - 50 * q.k)} ${n(gy - 42)} H${n(q.x + 50 * q.k)} Q${n(q.x + 56 * q.k)} ${n(gy + 50)} ${n(q.x + 28 * q.k)} ${n(gy + 52)} H${n(q.x - 28 * q.k)} Q${n(q.x - 56 * q.k)} ${n(gy + 50)} ${n(q.x - 50 * q.k)} ${n(gy - 42)}Z` : `M${n(q.x - 53 * q.k)} ${n(gy)} a${n(53 * q.k)} 56 0 1 0 ${n(106 * q.k)} 0 a${n(53 * q.k)} 56 0 1 0 ${n(-106 * q.k)} 0Z`)
        const gc = fade(p.glassesColour || 'line')
        art += line(`${lens(a)} ${lens(b)} M${n(a.x + 52 * a.k)} ${n(gy - 6)} Q${n((a.x + b.x) / 2)} ${n(gy - 18)} ${n(b.x - 52 * b.k)} ${n(gy - 6)} M${n(a.x - 53 * a.k)} ${n(gy - 8)} L${n(-150)} ${n(gy - 14)} M${n(b.x + 53 * b.k)} ${n(gy - 8)} L150 ${n(gy - 14)}`, { w: 10, color: gc })
      }
      if (p.earrings && hasEars) for (const e of [-1, 1]) if (-e * Math.sin(yaw) > -0.2) art += `<circle cx="${n(e * 152 * Math.cos(yaw) - Math.sin(yaw) * 8)}" cy="52" r="9" fill="${fade(p.earrings)}" stroke="${ink}" stroke-width="5"/>`
      if (p.hat && HATS[p.hat]) art += HATS[p.hat](hb, fade(p.hatColour || 'accent')).join('')
      if (s.onFace) art += s.onFace({ f: x => frontX(x, yaw), nod })
    }
    const headG = `<g transform="${head}">${art}${s.onHead || ''}</g>`
    out.push(headG, ...front)
    if (s.back) out.push(nk.fill && '')
    return { art: out.join(''), head: hc, headTurn: ha / RAD, hands: { L: arms.L.hand, R: arms.R.hand } }
  }

  // ------------------------------------------------------------------ acting

  const EASE = {
    // A small wind-up, a quick move past the mark, a settle.
    snappy: x => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.16 ? -0.055 * Math.sin((Math.PI * x) / 0.16) : 1 - Math.exp(-6.6 * ((x - 0.16) / 0.84)) * Math.cos(8.4 * ((x - 0.16) / 0.84))),
    soft: x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x) + Math.sin(Math.PI * x) * Math.sin(Math.PI * x) * 0.02),
    heavy: x => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2),
    linear: x => clamp(x),
    quick: x => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - (1 - x) ** 3),
  }
  const FEEL = { snappy: { ease: 'snappy', take: 0.55, squash: 1 }, soft: { ease: 'soft', take: 0.8, squash: 0.35 }, heavy: { ease: 'heavy', take: 1.3, squash: 0.12 } }

  /** Values over time: each key eases from wherever the value was when it began. */
  function track(first, mixer) {
    const keys = []
    const at = (t, upto = keys.length) => {
      let i = upto - 1
      while (i >= 0 && keys[i].at > t) i--
      if (i < 0) return first
      const k = keys[i]
      if (k.from === undefined) k.from = at(k.at, i)
      return mixer(k.from, k.to, k.dur > 0 ? EASE[k.ease]((t - k.at) / k.dur) : 1, clamp((t - k.at) / (k.dur || 1)))
    }
    return {
      keys,
      at,
      add(k) {
        keys.push(k)
        keys.sort((a, b) => a.at - b.at)
        for (const q of keys) q.from = undefined
      },
      set first(v) { first = v; for (const q of keys) q.from = undefined },
      get first() { return first },
    }
  }
  const numbers = (a, b, t) => {
    const out = {}
    for (const k in b) out[k] = typeof b[k] === 'number' ? lerp(a[k] ?? b[k], b[k], t) : t > 0.4 ? b[k] : a[k]
    return out
  }

  const GAZE = { camera: [0, 0], front: [0, 0], left: [-1, 0], right: [1, 0], up: [0, -0.9], down: [0, 0.9], upleft: [-0.8, -0.8], upright: [0.8, -0.8], downleft: [-0.85, 0.75], downright: [0.85, 0.75], away: [1, 0.35] }

  const VOWEL = { a: [40, 1.02, 0.1], e: [20, 1.14, 0], i: [15, 1.18, 0], y: [13, 1.12, 0], o: [34, 0.66, 0.9], u: [20, 0.52, 1] }
  /** Mouth shapes for a word, one per vowel sound, spread over the time it takes to say it. */
  const mouthFor = words =>
    words.flatMap(w => {
      const groups = w.s.toLowerCase().match(/[aeiouy]+/g) || ['e']
      const g = groups.length > 1 && /[^aeiouy]e$/.test(w.s.toLowerCase().replace(/[^a-z]/g, '')) ? groups.slice(0, -1) : groups
      const d = Math.max(0.1, Math.min(w.e - w.t, 0.2 + g.length * 0.17))
      return g.map((v, k) => ({ a: w.t + (d * k) / g.length, b: w.t + (d * (k + 1)) / g.length, v: VOWEL[v[0]] || VOWEL.e }))
    })

  Kit.actor = function (tl, slot, who, o = {}) {
    const id = String(slot).replace(/^#/, '')
    const el = document.getElementById(id)
    if (!el) throw new Error(`There is no <g id="${id}"> in the drawing for this person.`)
    const p = { ...LOOK, ...who }
    const scene = id.split('-')[0]
    const said = Kit.said(scene)
    const feel = FEEL[o.feel] || FEEL.snappy
    const step = 1 / (o.fps || Kit.drawingsPerSecond || 15)
    const seed = textSeed(id)

    const pose = track(readPose(o.pose || 'stand', o.flip), numbers)
    const face = track({ ...REST, ...faceOf(o.face || 'neutral') }, numbers)
    const place = track({ x: o.x ?? 540, y: o.y ?? 1660, size: o.size ?? 1300, rot: o.rot || 0 }, numbers)
    const g0 = (o.look && GAZE[o.look]) || [0, 0]
    const eyes = track({ x: g0[0], y: g0[1] }, numbers)
    const neck = track({ x: g0[0], y: g0[1] }, numbers)
    const chest = track({ x: g0[0], y: g0[1] }, numbers)
    const turned = track({ v: o.turn || 0 }, numbers)
    const red = track({ v: o.flush || 0 }, numbers)
    const backs = [{ at: -1, v: !!o.back }]
    const seen = [{ at: -1, v: o.hidden ? 0 : 1 }]
    const walks = []
    const takes = []
    const hops = []
    const shakes = []
    const talks = []
    const holds = []
    const grabs = { L: [], R: [] }
    const emotes = []
    let spoken = null
    const SIDE = { left: 'L', right: 'R', L: 'L', R: 'R' }

    const r = Kit.random(id + 'blink')
    const blinks = []
    for (let t = 0.9 + r() * 1.4; t < said.length + 3; t += 1.7 + r() * 2.6) blinks.push(t)

    const walkAt = t => walks.find(w => t >= w.at - 0.001 && t <= w.until + 0.22)
    const placeAt = t => {
      const v = { ...place.at(t) }
      for (const w of walks) {
        if (t < w.at || t > w.until) continue
        // Even steps, with a soft start and stop.
        const u = clamp((t - w.at) / (w.until - w.at))
        const r = 0.14
        const m = u < r ? (u * u) / (2 * r * (1 - r)) : u > 1 - r ? 1 - ((1 - u) * (1 - u)) / (2 * r * (1 - r)) : (u - r / 2) / (1 - r)
        if (!w.inPlace) {
          for (const c of ['x', 'y', 'size']) if (w.to[c] !== undefined) v[c] = lerp(w.from[c], w.to[c], m)
        }
      }
      return v
    }
    const headAt = t => {
      const q = placeAt(t)
      return [q.x, q.y - q.size * 0.77]
    }

    function draw(time) {
      const t = Math.max(0, Math.floor(time / step + 1e-4) * step)
      const visible = seen.reduce((a, b) => (b.at <= t + 1e-6 ? b : a)).v
      if (!visible) return (el.innerHTML = '')
      const low = pose.at(t)
      const mid = pose.at(t - 0.035)
      const late = pose.at(t - 0.07)
      const v = { ...low }
      for (const k of ['La', 'Lr', 'Lb', 'Lw', 'Lwag', 'Ls', 'Lo', 'Ra', 'Rr', 'Rb', 'Rw', 'Rwag', 'Rs', 'Ro']) v[k] = mid[k]
      v.nod = late.nod
      const q = placeAt(t)
      const f = { ...face.at(t) }
      const back = backs.reduce((a, b) => (b.at <= t + 1e-6 ? b : a)).v

      // Eyes first, then the head, then the body
      const ge = eyes.at(t)
      const gn = neck.at(t - 0.06)
      const gc = chest.at(t - 0.13)
      const tn = turned.at(t).v
      v.turn = clamp(v.turn + tn + gc.x * 0.22, -1, 1)
      let yaw = v.turn * 0.5 + gn.x * 0.34
      const gaze = { x: clamp(ge.x * 1.05 - gn.x * 0.35), y: clamp(ge.y * 1.05 - gn.y * 0.3) }
      if (ge.x < 0) gaze.x = Math.max(-1, ge.x * 1.05 - gn.x * 0.35)
      if (ge.y < 0) gaze.y = Math.max(-1, ge.y * 1.05 - gn.y * 0.3)
      let nod = v.nod + gn.y * 0.42

      let sy = 1 + Math.sin((t * Math.PI * 2) / 3.4 + (seed % 7)) * 0.0045
      let lift = 0
      let dx = 0
      let hy = Math.sin((t * Math.PI * 2) / 3.4 + (seed % 7) - 0.5) * 2.2
      let tilt = lerp(low.tilt, late.tilt, 1)
      let shut = 0

      // Every change of pose squeezes the body a little on the way in and stretches it on the way out.
      for (const k of pose.keys) {
        const u = (t - k.at) / k.dur
        if (u > 0 && u < 1.4 && k.squash) sy -= 0.055 * k.squash * Math.sin(Math.PI * 2 * u * 1.05) * Math.exp(-2.6 * u)
      }
      for (const a of takes) {
        const u = t - a.at
        if (u < 0 || u > 1.1) continue
        if (u < 0.135) { sy -= 0.17 * a.force * Math.sin((Math.PI / 2) * (u / 0.135)); shut = 1; f.mo *= 0.2; f.mc = -6; f.by = -12 }
        else { sy += 0.17 * a.force * Math.exp(-5.2 * (u - 0.135)) * Math.cos(15 * (u - 0.135)); lift += Math.max(0, 46 * a.force * Math.sin(Math.min(1, (u - 0.135) / 0.24) * Math.PI)) }
      }
      for (const a of hops) {
        const u = t - a.at
        const pre = 0.13
        if (u < 0) continue
        if (u < pre) sy -= 0.12 * Math.sin((Math.PI / 2) * (u / pre))
        else if (u < pre + a.dur) { const w = (u - pre) / a.dur; lift += a.height * 4 * w * (1 - w); sy += 0.07 * Math.abs(1 - 2 * w); v.Ll += 26 * Math.sin(Math.PI * w); v.Rl += 34 * Math.sin(Math.PI * w); v.La += 26 * Math.sin(Math.PI * w); v.Ra += 26 * Math.sin(Math.PI * w) }
        else if (u < pre + a.dur + 0.6) { const w = u - pre - a.dur; sy -= 0.13 * Math.exp(-7 * w) * Math.cos(17 * w) }
      }
      for (const a of shakes) if (t >= a.at && t < a.at + a.dur) dx += (Math.round(t / step) % 2 ? 1 : -1) * a.amp * (1 - (t - a.at) / a.dur)
      if (f.shiver > 0.3) dx += (Math.round(t / step) % 2 ? 1 : -1) * 2.6 * f.shiver
      if (f.laugh > 0.3) { const b = Math.abs(Math.sin(t * Math.PI * 4.4)); sy += (0.018 - 0.036 * b) * f.laugh; hy += b * 9 * f.laugh; nod -= 0.35 * f.laugh; v.shrug += b * 0.5 * f.laugh }
      if (f.sob > 0.3) { const b = Math.max(0, Math.sin(t * Math.PI * 5.2)); hy += b * 7 * f.sob; v.shrug += b * 0.6 * f.sob }

      // Walking
      const w = walkAt(t)
      if (w) {
        const amount = clamp(Math.min((t - w.at) / 0.16, (w.until + 0.2 - t) / 0.2))
        const front = w.view !== 'side'
        const S = w.run ? 112 : w.tiptoe ? 58 : 74
        const cycle = front ? 0.92 : ((4 * S) / 1000) * q.size
        const here = placeAt(Math.min(t, w.until))
        const ph = front || w.inPlace ? (t - w.at) / (w.pace || (w.run ? 0.5 : 0.92)) : Math.abs(here.x - w.from.x) / cycle
        const dir = front ? 0 : w.dir
        for (const [k, off] of [['L', 0.25], ['R', 0.75]]) {
          const side = k === 'L' ? -1 : 1
          const c = (ph + off) % 1
          const st = c < 0.5
          const u = st ? c * 2 : (c - 0.5) * 2
          const x = st ? lerp(S, -S, u) : lerp(-S, S, u * u * (3 - 2 * u))
          const up = st ? 0 : Math.sin(Math.PI * u) * (w.run ? 96 : w.tiptoe ? 104 : 44)
          v[k + 'x'] = lerp(v[k + 'x'], front ? side * 40 : x * dir + side * 6, amount)
          v[k + 'l'] = lerp(v[k + 'l'], up, amount)
          v[k + 't'] = lerp(v[k + 't'], front ? 0 : dir * (st ? lerp(-13, 0, Math.min(1, u * 4)) : lerp(26, -14, u)), amount)
          const sw = Math.cos((ph + off) * Math.PI * 2) * (w.run ? 52 : 27)
          const freeArm = !holds.some(h => (h.hand === k || h.hand === 'both') && t >= h.at && t < h.until) && !grabs[k].some(g => t >= g.at && t < g.until)
          if (freeArm && v[k + 'a'] < 60) {
            v[k + 'a'] = lerp(v[k + 'a'], front ? 9 + Math.abs(sw) * 0.2 : 5 - side * dir * sw, amount)
            v[k + 'r'] = lerp(v[k + 'r'], w.run ? 0.66 : 0.93, amount)
            v[k + 'b'] = lerp(v[k + 'b'], front ? 1 : side * dir * -1, amount * 0.9)
          }
        }
        const bob = Math.abs(Math.cos(ph * Math.PI * 2 + Math.PI / 2))
        v.hip = lerp(v.hip, w.run ? 268 + bob * 34 : 280 + bob * 15, amount)
        v.lean = lerp(v.lean, dir * (w.run ? 13 : 4) + v.lean * 0.5, amount)
        v.knee = lerp(v.knee, dir, amount)
        v.turn = lerp(v.turn, dir * 0.8, amount)
        if (w.tiptoe) {
          // Hunched, paws up, high knees
          v.bend = lerp(v.bend, 0.7, amount)
          v.hip = lerp(v.hip, 262 + bob * 30, amount)
          v.shrug = lerp(v.shrug, 1, amount)
          for (const k of ['L', 'R']) if (v[k + 'a'] < 60) { const up = readPose({ hip: 280, L: { h: [-30, -470], up: 20 }, R: { h: [70, -470], up: 20 } }, dir < 0); for (const c of ['a', 'r', 'b', 'w']) v[k + c] = lerp(v[k + c], up[k + c], amount) }
        }
        yaw = lerp(yaw, dir * 0.55 + gn.x * 0.2, amount)
        tilt += Math.sin(ph * Math.PI * 4) * 1.6 * amount
      }

      for (const b of blinks) { const u = t - b; if (f.eo < 1.15 && u >= 0 && u < step * 3) shut = Math.max(shut, u < step ? 0.7 : u < step * 2 ? 1 : 0.5) }
      // A face changes through a blink, and so does a big turn of the head.
      for (const k of face.keys) { const u = t - k.at; if (k.blink && u >= 0 && u < 0.12) shut = Math.max(shut, 1) }
      if (f.eo > 0.12) f.eo *= 1 - shut

      // Talking: the mouth follows the vowels of the words that are really said.
      const speaking = talks.find(a => t >= a.at && t < a.until)
      if (speaking) {
        spoken = spoken || mouthFor(said.words)
        const m = spoken.find(x => t >= x.a - 0.02 && t < x.b)
        const amp = speaking.force
        if (m) {
          const e = Math.sin(Math.PI * clamp((t - m.a + 0.03) / (m.b - m.a + 0.03), 0.12, 0.92))
          const base = Math.min(f.mo, 22)
          f.mo = Math.max(base * 0.4, 7 + m.v[0] * e * amp * (f.mo > 40 ? 1.35 : 1))
          f.mw = f.mw * lerp(1, m.v[1], e) + 3
          f.mr = f.mg > 0.5 ? 0 : lerp(f.mr * 0.3, m.v[2], e)
          if (f.mg > 0.5) { f.mo = Math.min(f.mo, 34); f.mw = Math.max(f.mw, 40) }
          f.mz = 0
          f.mx *= 0.4
          if (f.mc > 24) f.mc = 24
          nod += 0.1 * e
          hy += 3 * e
        } else { f.mo = Math.min(f.mo, 8) }
      }

      const swing = clamp(((yaw - (neck.at(t - 0.2).x * 0.34 + v.turn * 0.5)) * -70 || 0) + (pose.at(t - 0.18).lean - low.lean) * 2.2 + (pose.at(t - 0.18).tilt - low.tilt) * 2.4 + (w && !w.inPlace ? -w.dir * 13 : 0) + (w ? Math.sin(t * 13) * 7 : 0) + Math.sin(t * 1.7 + seed) * 2, -44, 44)
      const grab = {}
      for (const k of ['L', 'R']) for (const g of grabs[k]) {
        if (t < g.at) continue
        const a = EASE[feel.ease](clamp((t - g.at) / g.take))
        const b = g.until < 1e8 ? 1 - EASE.soft(clamp((t - g.until) / 0.35)) : 1
        if (b <= 0) continue
        const x = lerp(g.x, g.tx ?? g.x, clamp((t - g.at - g.take) / (g.move || 1)))
        const y = lerp(g.y, g.ty ?? g.y, clamp((t - g.at - g.take) / (g.move || 1)))
        const s = q.size / 1000
        grab[k] = { x: (x - q.x) / s, y: (y - q.y) / s, w: a * b }
        if (g.shape) v[k + 's'] = g.shape
      }
      const held = {}
      for (const h of holds) if (t >= h.at && t < h.until) {
        const a = clamp((t - h.at) / 0.16)
        held[h.hand] = { art: h.art, rot: h.rot, free: h.free, scale: h.scale * (h.at > 0.02 ? 0.55 + 0.45 * EASE.quick(a) : 1), grip: h.grip, behind: h.behind }
        if (h.hand === 'both') { if (!/fist/.test(v.Ls)) v.Ls = 'fist'; if (!/fist/.test(v.Rs)) v.Rs = 'fist' } else if (!/fist/.test(v[h.hand + 's'])) v[h.hand + 's'] = 'fist'
      }

      // Both hands come up to the sides of what they carry.
      for (const h of holds) if (t >= h.at && t < h.until && h.hand === 'both' && h.span && v.La < 40 && v.Ra < 40 && v.Lr > 0.8 && v.Rr > 0.8) {
        const x = h.span / 2
        const up = readPose({ hip: v.hip, L: { h: [-x, -v.hip - 160], s: 'fist', up: 200 }, R: { h: [x, -v.hip - 160], s: 'fist', up: 200 } })
        const a = h.at > 0.02 ? EASE.soft(clamp((t - h.at) / 0.35)) : 1
        for (const k of ['L', 'R']) for (const c of ['a', 'r', 'b', 'w']) v[k + c] = lerp(v[k + c], up[k + c], a)
      }
      // A hanging hand comes up when it is given something to hold.
      for (const h of holds) if (t >= h.at && t < h.until && h.hand !== 'both' && !h.low && v[h.hand + 'a'] < 40 && v[h.hand + 'r'] > 0.8 && !grab[h.hand]) {
        const up = readPose('hold')
        const a = h.at > 0.02 ? EASE.soft(clamp((t - h.at) / 0.3)) : 1
        for (const c of ['a', 'r', 'b', 'w']) v[h.hand + c] = lerp(v[h.hand + c], up['R' + c], a)
      }

      const k = q.size / 1000
      pen = Math.pow(1 / k, 0.45)
      const on = emotes.filter(e => t >= e.at && t < e.until + 0.18).map(e => EMOTES[e.name]?.(t - e.at, clamp(Math.min((t - e.at) / 0.16, (e.until + 0.18 - t) / 0.18)), e, p) || '').join('')
      const onHead = on
      const res = drawPerson(p, { t, pose: v, face: f, gaze, yaw, nod, tilt, hy, swing, flush: red.at(t).v, lift: lift / 1, back, grab, held, onHead, ground: o.shadow ?? !(o.rot || q.rot) }, id)
      pen = 1
      const sx = 1 / Math.sqrt(sy)
      // The ground shadow stays down while the body goes up.
      const cutAt = res.art.indexOf('/>') + 2
      const shadow = (o.shadow ?? !(o.rot || q.rot)) ? res.art.slice(0, cutAt) : ''
      const rest = shadow ? res.art.slice(cutAt) : res.art
      el.innerHTML = `<g transform="translate(${n(q.x + dx * k)} ${n(q.y)})${q.rot ? ` rotate(${n(q.rot)})` : ''} scale(${Math.round(k * 1000) / 1000})">${shadow.replace(/cy="[^"]+"/, 'cy="6"')}<g transform="translate(0 ${n(-lift)}) scale(${n(sx * 1000) / 1000} ${n(sy * 1000) / 1000})">${rest}</g></g>`
    }

    let now = 0
    // Calls may come in any order: a walk starts from wherever the person is by then, and a look aims from there.
    const again = () => {
      for (const e of [...walks, ...place.keys.filter(k => k.part)].sort((a, b) => a.at - b.at)) {
        const here = { ...placeAt(e.at - 0.002) }
        if (e.part) e.to = { ...here, ...e.part }
        else {
          e.from = here
          if (e.asked === undefined) e.dir = e.to.x !== undefined && e.to.x < here.x ? -1 : 1
          if (e.key) e.key.to = { ...here, ...e.to }
        }
        for (const k of place.keys) k.from = undefined
      }
      for (const g of [eyes, neck, chest]) for (const k of g.keys) if (k.aim) { const [x, y] = gazeKey(k.aim, k.at); k.to = { x, y } }
      for (const g of [eyes, neck, chest]) for (const k of g.keys) k.from = undefined
      draw(now)
    }
    const driver = { get t() { return now }, set t(v) { now = v; draw(v) } }
    const length = said.length + 0.5
    tl.fromTo(driver, { t: 0 }, { t: length, duration: length, ease: 'none', immediateRender: false }, 0)

    const gazeKey = (to, at) => {
      if (typeof to === 'string') return GAZE[to] || [0, 0]
      if (Array.isArray(to)) to = { x: to[0], y: to[1] }
      if (Math.abs(to.x) <= 1.2 && Math.abs(to.y ?? 0) <= 1.2) return [to.x, to.y ?? 0]
      const h = headAt(at)
      const s = place.at(at).size
      return [clamp((to.x - h[0]) / (s * 0.42), -1, 1), clamp((to.y - h[1]) / (s * 0.5), -1, 1)]
    }

    const me = {
      /** Changes the body. at in seconds; opts: { take: seconds, flip, ease } */
      pose(name, at = 0, opts = {}) {
        const f = FEEL[opts.feel] || feel
        const to = readPose(name, opts.flip)
        if (at <= 0) pose.first = to
        else pose.add({ at, to, dur: opts.take ?? f.take, ease: EASE[opts.ease] ? opts.ease : f.ease, squash: f.squash })
        again()
        return me
      },
      face(name, at = 0, opts = {}) {
        const to = { ...REST, ...faceOf(name) }
        delete to.from
        if (at <= 0) face.first = to
        else face.add({ at, to, dur: opts.take ?? (feel === FEEL.heavy ? 0.5 : 0.2), ease: feel === FEEL.snappy ? 'quick' : 'soft', blink: opts.blink !== false && to.eo > 0.3 && feel !== FEEL.heavy })
        again()
        return me
      },
      /** Where they look: a word ("left", "camera", "down"), or a point of the scene { x, y }. */
      look(to, at = 0, opts = {}) {
        const [x, y] = gazeKey(to, at)
        if (at <= 0) { eyes.first = neck.first = chest.first = { x, y } } else {
          const slow = feel === FEEL.heavy ? 2 : 1
          const aim = to
          eyes.add({ at, aim, to: { x, y }, dur: 0.12 * slow, ease: 'quick' })
          if (!opts.eyesOnly) { neck.add({ at, aim, to: { x, y }, dur: 0.38 * slow, ease: feel === FEEL.snappy ? 'snappy' : 'soft' }); chest.add({ at, aim, to: { x, y }, dur: 0.6 * slow, ease: 'soft' }) }
        }
        again()
        return me
      },
      turn(v, at = 0, seconds = 0.45) {
        if (at <= 0) turned.first = { v }
        else turned.add({ at, to: { v }, dur: seconds, ease: feel.ease })
        again()
        return me
      },
      /** Slides, grows or tips the whole person: { x, y, size, rot } */
      move(to, at = 0, seconds = 0.6, ease = 'soft') {
        const v = { ...place.at(at), ...to }
        if (at <= 0) place.first = v
        else place.add({ at, part: to, to: v, dur: seconds, ease: EASE[ease] ? ease : 'soft' })
        again()
        return me
      },
      /** Walks to x with real steps. opts: { run, inPlace, view: "away" | "toward", pace } */
      walk(to, at, seconds, opts = {}) {
        const goal = typeof to === 'object' ? to : { x: to }
        const front = opts.view === 'away' || opts.view === 'toward'
        const w = { at, until: at + seconds, to: goal, ...opts, view: front ? opts.view : 'side', dir: opts.dir ?? 1, asked: opts.dir, from: { ...placeAt(at) } }
        if (!opts.inPlace) place.add((w.key = { at: w.until, to: { ...w.from, ...goal }, dur: 0, ease: 'linear' }))
        walks.push(w)
        walks.sort((a, b) => a.at - b.at)
        if (opts.view === 'away') me.back(true, at)
        again()
        return me
      },
      back(v = true, at = 0) {
        backs.push({ at: at <= 0 ? -0.5 : at, v })
        backs.sort((a, b) => a.at - b.at)
        again()
        return me
      },
      show(at) { seen[0].v = 0; seen.push({ at, v: 1 }); again(); return me },
      hide(at) { seen.push({ at, v: 0 }); again(); return me },
      /** The comic take: squeeze shut, then shoot up with the new face. */
      take(at, name = 'gasp', opts = {}) {
        takes.push({ at, force: opts.force ?? 1 })
        me.face(name, at + 0.12, { take: 0.06, blink: false })
        if (opts.pose) me.pose(opts.pose, at + 0.1, { take: 0.5 })
        return me
      },
      hop(at, height = 120, seconds = 0.42) { hops.push({ at, height, dur: seconds }); again(); return me },
      shake(at, seconds = 0.4, amp = 10) { shakes.push({ at, dur: seconds, amp }); again(); return me },
      /** The skin goes red from the neck up. */
      flush(at = 0, seconds = 0.8, amount = 1) { red.add({ at, to: { v: amount }, dur: seconds, ease: 'soft' }); again(); return me },
      talk(at = 0, until = 1e9, force = 1) { talks.push({ at, until, force }); again(); return me },
      /** Puts a thing in a hand ("left", "right" or "both"). what: a name from the list of things, or your own SVG with the grip at 0,0. */
      hold(what, opts = {}) {
        const th = typeof what === 'string' && THINGS[what]
        const hand = opts.hand === 'both' || (th && th.both && !opts.hand) ? 'both' : SIDE[opts.hand || 'right']
        const both = hand === 'both'
        const art = th ? `<g transform="translate(${-th.grip[0]} ${-th.grip[1]})">${th.draw({ ...opts, held: true })}</g>` : String(what)
        holds.push({ art, hand, at: opts.at || 0, until: opts.until ?? 1e9, rot: opts.rot ?? (th && th.rot) ?? 0, free: opts.free ?? (th && th.free), scale: opts.scale ?? 1, grip: opts.grip ?? (th ? th.wrap : both), span: both ? (opts.width ?? (th ? th.span : 150)) : 0, behind: opts.behind, low: opts.low ?? (th && th.low) })
        again()
        return me
      },
      /** Puts a hand on a point of the scene and keeps it there. opts: { until, to: { x, y }, move: seconds, shape } */
      reach(hand, x, y, at = 0, opts = {}) {
        grabs[SIDE[hand] || 'R'].push({ x, y, at, until: opts.until ?? 1e9, take: opts.take ?? 0.4, tx: opts.to?.x, ty: opts.to?.y, move: opts.move, shape: opts.shape || 'open' })
        again()
        return me
      },
      emote(name, at = 0, until = at + 1.2, opts = {}) { emotes.push({ name, at, until, ...opts }); again(); return me },
      headAt,
    }
    if (o.talk) me.talk()
    draw(0)
    return me
  }

  /** One still person as SVG text: for the back of a scene, a photo on a wall, a thought. */
  Kit.person = function (who, o = {}) {
    const p = { ...LOOK, ...who, ...(o.fade ? { fade: o.fade } : {}) }
    const v = { ...readPose(o.pose || 'stand', o.flip) }
    const g = (o.look && GAZE[o.look]) || [0, 0]
    v.turn = clamp(v.turn + g[0] * 0.22 + (o.turn || 0), -1, 1)
    const k = (o.size ?? 1300) / 1000
    const id = `${o.id || 'tp'}${++uid}`
    pen = Math.pow(1 / k, 0.45)
    const held = {}
    if (o.hold && THINGS[o.hold]) { const th = THINGS[o.hold]; held[th.both ? 'both' : 'R'] = { art: `<g transform="translate(${-th.grip[0]} ${-th.grip[1]})">${th.draw({ held: true })}</g>`, rot: th.rot || 0, free: th.free, scale: 1, grip: th.wrap } }
    const r = drawPerson(p, { t: 0, pose: v, face: { ...REST, ...faceOf(o.face || 'neutral') }, gaze: { x: g[0], y: g[1] }, yaw: v.turn * 0.5 + g[0] * 0.34, nod: v.nod + g[1] * 0.4, tilt: v.tilt, swing: 0, back: o.back, held, ground: o.flat ? false : o.shadow }, id)
    pen = 1
    // flat: one colour for the whole person, a silhouette
    const flatId = o.flat ? `tf${++uid}` : ''
    const flatDef = o.flat ? `<filter id="${flatId}" x="-20%" y="-20%" width="140%" height="140%"><feFlood flood-color="${hex(o.flat)}"/><feComposite in2="SourceAlpha" operator="in"/></filter>` : ''
    return `<g${o.id ? ` id="${o.id}"` : ''}>${flatDef}<g transform="translate(${n(o.x ?? 540)} ${n(o.y ?? 1660)}) rotate(${o.rot || 0}) scale(${k})"${o.flat ? ` filter="url(#${flatId})"` : ''}>${r.art}</g></g>`
  }

  // ------------------------------------------------------------------ feelings that float round the head
  // Drawn in head units: the middle of the head is 0,0, the top about -190, the sides about 170.

  const pop = a => (a >= 1 ? 1 : a <= 0 ? 0.01 : 1 + 2.2 * (a - 1) ** 3 + 1.2 * (a - 1) ** 2)
  const drop = (x, y, s, c) => `<g transform="translate(${n(x)} ${n(y)}) scale(${n(s * 100) / 100})">${solid('M0 -30 C14 -8 21 4 21 15 A21 21 0 0 1 -21 15 C-21 4 -14 -8 0 -30Z', c, { shade: 6, line: 6 })}</g>`
  const WATER = '#8fd4ff'
  const starPath = (r1, r2, k = 4) => Array.from({ length: k * 2 }, (_, i) => { const a = (Math.PI * i) / k - Math.PI / 2; const r = i % 2 ? r2 : r1; return `${i ? 'L' : 'M'}${n(Math.cos(a) * r)} ${n(Math.sin(a) * r)}` }).join(' ') + 'Z'
  const at = (x, y, s, art, rot = 0) => `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(rot)}) scale(${Math.round(s * 100) / 100})">${art}</g>`
  const EMOTES = {
    sweat: (t, a) => { const u = (t % 1.1) / 1.1; return drop(158 + u * 14, -116 + u * 96, a * (1 - Math.max(0, u - 0.8) * 5), WATER) + (t > 0.4 ? drop(-160 - ((t - 0.4) % 1.1) * 10, -90 + ((t - 0.4) % 1.1) * 84, a * 0.75, WATER) : '') },
    tears: (t, a) => [-1, 1].map(s => [0, 0.36, 0.72].map(o => { const u = (t / 0.95 + o + (s > 0 ? 0.18 : 0)) % 1; return drop(s * (72 + u * 62), 62 + u * u * 150, a * (0.5 + 0.55 * Math.sin(Math.PI * Math.min(1, u * 1.2 + 0.1))), WATER) }).join('')).join(''),
    alarm: (t, a, e, who) => { const k = Math.min(1, t / 0.12); return (who.cut === 'bun' ? [-68, -38, 38, 68] : [-64, -34, 0, 34, 64]).map(d => { const r = d * RAD; const r0 = 236 + 26 * k; const r1 = r0 + 58 * a; return line(`M${n(Math.sin(r) * r0)} ${n(-Math.cos(r) * r0)} L${n(Math.sin(r) * r1)} ${n(-Math.cos(r) * r1)}`, { w: 13 }) }).join('') },
    question: (t, a) => at(e0(t) + 150, -250, pop(a) * 1.05, merge([{ d: 'M-26 -46 C-26 -84 34 -86 34 -46 C34 -16 2 -14 2 14', w: 24 }, { x: 2, y: 48, rx: 14 }], 'accent'), 10 + Math.sin(t * 3) * 5),
    exclaim: (t, a) => at(4, -290, pop(a) * 1.05, merge([{ d: 'M0 -66 L0 4', w: 27 }, { x: 0, y: 44, rx: 15 }], 'accent'), Math.sin(t * 24) * 5 * Math.exp(-t * 4)),
    bulb: (t, a) => at(6, -292, pop(a), solid('M-22 34 C-22 14 -50 2 -50 -32 A50 50 0 0 1 50 -32 C50 2 22 14 22 34Z', '#ffd84d', { shade: 9 }) + solid('M-20 38 H20 V52 Q20 64 0 64 Q-20 64 -20 52Z', '#c9c4d6', { shade: 5 }) + [-70, -35, 0, 35, 70].map(d => line(`M${n(Math.sin(d * RAD) * 80)} ${n(-32 - Math.cos(d * RAD) * 80)} L${n(Math.sin(d * RAD) * 106)} ${n(-32 - Math.cos(d * RAD) * 106)}`, { w: 10 })).join('')),
    hearts: (t, a) => [0, 0.37, 0.7].map((o, k) => { const u = (t / 1.5 + o) % 1; return t / 1.5 + o > 0 && at([-150, 164, 40][k] + Math.sin(u * 6 + k) * 16, -120 - u * 190, a * Math.sin(Math.PI * Math.min(1, u * 1.15)) * [0.9, 1.1, 0.75][k], solid('M0 34 C-62 -6 -44 -52 -14 -44 C-4 -42 0 -32 0 -26 C0 -32 4 -42 14 -44 C44 -52 62 -6 0 34Z', '#ff4f6d', { shade: 7, line: 7 }), [-12, 12, 4][k]) }).join(''),
    anger: (t, a) => at(126, -168, pop(a) * (1 + 0.09 * Math.sin(t * 16)), line('M-10 -34 Q-8 -8 -34 -10 M10 -34 Q8 -8 34 -10 M-10 34 Q-8 8 -34 10 M10 34 Q8 8 34 10', { w: 13, color: '#e5383b' })),
    steam: (t, a) => [-1, 1].map(s => [0, 0.33, 0.66].map(o => { const u = (t / 0.55 + o) % 1; return at(s * (186 + u * 120), 6 - u * 46, a * (0.3 + u), merge([{ x: 0, y: 0, rx: 25 }, { x: 22 * s, y: -10, rx: 18 }], '#ffffff', { line: 6 }), 0).replace('<g ', `<g opacity="${n(1 - u * u)}" `) }).join('')).join(''),
    zzz: (t, a) => [0, 1, 2].map(k => { const u = (t / 2.4 + k / 3) % 1; return at(120 + u * 130, -130 - u * 190, a * (0.4 + u * 0.8) * Math.min(1, (1 - u) * 5), line('M-22 -22 H22 L-22 22 H22', { w: 14 }), 8) }).join(''),
    sparkle: (t, a) => [[-186, -120, 1], [180, -160, 0.8], [204, 10, 0.6]].map(([x, y, s], k) => at(x, y, a * s * (0.55 + 0.45 * Math.abs(Math.sin(t * 3.6 + k * 1.3))), solid(starPath(46, 14), '#fff3b0', { shade: 0, line: 7 }))).join(''),
    stars: (t, a) => [0, 1, 2, 3].map(k => { const r = t * 3.4 + (k * Math.PI) / 2; return at(Math.cos(r) * 190, -196 + Math.sin(r) * 46, a * (0.75 + 0.25 * Math.sin(r)), solid(starPath(34, 15, 5), '#ffd84d', { shade: 0, line: 7 }), t * 90) }).join(''),
    gloom: (t, a) => `<g opacity="${n(a)}">${[-112, -82, -52].map((x, k) => line(`M${x} -128 V${n(-128 + [52, 78, 46][k] * Math.min(1, t / 0.25))}`, { w: 8, color: '#5a5fa8' })).join('')}</g>`,
    ghost: (t, a) => { const u = Math.min(1, t / 1.6); return at(Math.sin(t * 2.4) * 22, 40 - u * 330, a * (0.35 + u * 0.75), `<g opacity="0.94">${solid('M-54 70 C-60 -10 -58 -84 0 -86 C58 -84 60 -10 54 70 C42 54 30 54 20 72 C10 88 -6 88 -14 72 C-24 54 -42 54 -54 70Z', '#f3f1ff', { shade: 10 })}${line('M-26 -36 l14 14 M-12 -36 l-14 14 M12 -36 l14 14 M26 -36 l-14 14 M-10 4 q10 -10 20 0', { w: 7 })}</g>`, Math.sin(t * 2.4) * 8) },
    music: (t, a) => [0, 0.5].map((o, k) => { const u = (t / 1.6 + o) % 1; return at((k ? 1 : -1) * (170 + u * 30), -80 - u * 170, a * Math.min(1, (1 - u) * 4), merge([{ x: -14, y: 26, rx: 15, ry: 12 }, { d: 'M-2 24 V-34 Q14 -22 26 -8', w: 9 }], 'accent', { line: 6 }), Math.sin(t * 5 + k) * 12) }).join(''),
    dots: (t, a) => [0, 1, 2].map(k => (t > k * 0.28 ? at(-52 + k * 52, -250, pop(clamp((t - k * 0.28) / 0.16)) * a, merge([{ x: 0, y: 0, rx: 15 }], 'line', { line: 0 })) : '')).join(''),
  }
  const e0 = () => 0

  // ------------------------------------------------------------------ things
  // Sizes fit a person 1000 tall at scale 1. 0,0 is the middle of the bottom; y goes up as a minus. grip = where a hand holds it.

  const rr = (x, y, w, h, r) => { const q = Math.min(r, w / 2, h / 2); return `M${n(x + q)} ${n(y)} H${n(x + w - q)} Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + q)} V${n(y + h - q)} Q${n(x + w)} ${n(y + h)} ${n(x + w - q)} ${n(y + h)} H${n(x + q)} Q${n(x)} ${n(y + h)} ${n(x)} ${n(y + h - q)} V${n(y + q)} Q${n(x)} ${n(y)} ${n(x + q)} ${n(y)}Z` }
  const oval = (x, y, a, b) => `M${n(x - a)} ${n(y)} a${n(a)} ${n(b)} 0 1 0 ${n(a * 2)} 0 a${n(a)} ${n(b)} 0 1 0 ${n(-a * 2)} 0Z`
  const col = (o, d) => hex(o.colour || o.color || d)
  const soft = (c, k = 0.45) => mix(shade(c), colours().line, k)
  const flatEl = (d, c) => path(d, hex(c))
  const WOOD = '#c98a4b'
  const STEEL = '#b9bfd0'
  const screenArt = (o, x, y, w, h) => (o.screen === false ? flatEl(rr(x, y, w, h, 6), '#2a2d45') : typeof o.screen === 'string' && o.screen.startsWith('<') ? flatEl(rr(x, y, w, h, 6), '#e9f2ff') + o.screen : flatEl(rr(x, y, w, h, 6), typeof o.screen === 'string' ? o.screen : '#bfe3ff'))

  const steam = (o, y) => (o.steam ? `<g${o.id ? ` id="${o.id}-steam"` : ''}>${line(`M-16 ${y} c-18 -18 16 -28 0 -50 M16 ${y - 4} c-18 -18 16 -30 0 -54`, { w: 9, color: '#ffffff' })}</g>` : '')
  const THINGS = {
    phone: { grip: [0, -40], draw: o => o.held ? solid(rr(-42, -150, 84, 150, 16), col(o, '#2c2f45'), { shade: 9, line: 8 }) + flatEl(rr(-26, -136, 24, 24, 9), '#8d93ad') : solid(rr(-36, -132, 72, 132, 14), col(o, '#2c2f45'), { shade: 7, line: 8 }) + screenArt(o, -28, -120, 56, 104) + line('M-9 -8 H9', { w: 4, color: '#8d93ad' }) },
    mug: { grip: [44, -36], draw: o => steam(o, -100) + line('M36 -62 Q78 -62 72 -34 Q66 -12 34 -18', { w: 27 }) + line('M36 -62 Q78 -62 72 -34 Q66 -12 34 -18', { w: 11, color: shade(col(o, 'accent')) }) + solid('M-42 -84 H42 L38 -10 Q36 0 24 0 H-24 Q-36 0 -38 -10Z', col(o, 'accent'), { shade: 13 }) + solid(oval(0, -84, 42, 11), '#6b3a22', { shade: 0, line: 7 }) },
    cup: { grip: [0, -48], draw: o => steam(o, -120) + solid('M-36 -96 H36 L27 -6 Q26 0 18 0 H-18 Q-26 0 -27 -6Z', '#fbf4e8', { shade: 11, inside: flatEl('M-40 -68 H40 L36 -28 H-36Z', col(o, 'accent')) }) + solid(rr(-42, -112, 84, 20, 7), Kit.darker(col(o, 'accent'), 0.3), { shade: 6 }) },
    glass: { grip: [0, -46], draw: o => solid('M-34 -98 H34 L26 -6 Q25 0 18 0 H-18 Q-25 0 -26 -6Z', '#e4f3ff', { shade: 9, inside: flatEl('M-40 -66 H40 V10 H-40Z', col(o, '#7cc6f5')) }) },
    bottle: { grip: [0, -62], draw: o => solid('M-15 -150 H15 V-122 C15 -108 32 -104 32 -84 V-12 Q32 0 20 0 H-20 Q-32 0 -32 -12 V-84 C-32 -104 -15 -108 -15 -122Z', col(o, '#63b7e6'), { shade: 11, inside: flatEl('M-40 -76 H40 V-34 H-40Z', '#fbf4e8') }) + solid(rr(-19, -166, 38, 22, 6), Kit.darker(col(o, '#63b7e6'), 0.35), { shade: 5 }) },
    book: { grip: [0, -20], draw: o => solid(rr(-72, -196, 144, 196, 9), col(o, 'accent'), { shade: 13, inside: flatEl('M-72 -200 H-50 V10 H-72Z', soft(col(o, 'accent'), 0.15)) + flatEl(rr(-26, -160, 74, 36, 5), '#fbf4e8') }) + flatEl('M-46 -14 H68 V-5 H-46Z', '#fbf4e8') },
    openbook: { grip: [0, -34], both: true, span: 200, wrap: true, draw: o => solid('M0 -96 C-40 -122 -110 -122 -146 -104 V0 C-110 -18 -40 -18 0 8 C40 -18 110 -18 146 0 V-104 C110 -122 40 -122 0 -96Z', '#fffaf0', { shade: 10 }) + line('M0 -96 V6 M-122 -84 C-94 -92 -56 -90 -26 -78 M-122 -58 C-94 -66 -56 -64 -26 -52 M122 -84 C94 -92 56 -90 26 -78 M122 -58 C94 -66 56 -64 26 -52', { w: 6 }) + line('M-152 -92 V10 C-110 -8 -40 -8 0 20 C40 -8 110 -8 152 10 V-92', { w: 9, color: col(o, 'accent') }) },
    dumbbell: { grip: [0, 0], low: true, draw: o => solid(rr(-52, -10, 104, 20, 6), STEEL, { shade: 6 }) + [-1, 1].map(s => solid(rr(s * 66 - 18, -46, 36, 92, 11), col(o, '#3d4260'), { shade: 9 }) + solid(rr(s * 94 - 12, -32, 24, 64, 9), Kit.lighter(col(o, '#3d4260'), 0.15), { shade: 7 })).join('') },
    barbell: { grip: [0, 0], both: true, wrap: true, draw: o => { const W = o.width || 640; const c = col(o, 'accent'); return solid(rr(-W / 2 - 60, -10, W + 120, 20, 9), STEEL, { shade: 6 }) + [-1, 1].map(s => (o.empty ? '' : solid(rr(s * (W / 2 - 34) - 21, -112, 42, 224, 15), c, { shade: 11 }) + solid(rr(s * (W / 2 + 10) - 17, -80, 34, 160, 13), Kit.lighter(c, 0.18), { shade: 9 })) + solid(rr(s * (W / 2 + 40) - 11, -20, 22, 40, 6), STEEL, { shade: 5 })).join('') } },
    bag: { grip: [0, -212], low: true, draw: o => line('M-46 -148 C-46 -236 46 -236 46 -148', { w: 27 }) + line('M-46 -148 C-46 -236 46 -236 46 -148', { w: 10, color: shade(col(o, 'second')) }) + solid('M-82 -156 H82 L94 -14 Q95 0 80 0 H-80 Q-95 0 -94 -14Z', col(o, 'second'), { shade: 16 }) },
    box: { grip: [0, -90], both: true, span: 236, wrap: true, draw: o => { const c = col(o, '#d9a066'); return solid(rr(-120, -170, 240, 170, 8), c, { shade: 17, inside: flatEl('M-26 -180 H26 V-120 L13 -130 L0 -120 L-13 -130 L-26 -120Z', '#f1d9b0') }) } },
    gift: { grip: [0, -60], both: true, span: 190, wrap: true, draw: o => { const c = col(o, 'accent'); return solid(rr(-92, -140, 184, 140, 8), c, { shade: 15, inside: flatEl('M-19 -150 H19 V10 H-19Z', '#fff3c4') }) + solid(rr(-104, -170, 208, 44, 9), Kit.lighter(c, 0.1), { shade: 9, inside: flatEl('M-19 -180 H19 V10 H-19Z', '#fff3c4') }) + solid('M0 -172 C-20 -232 -92 -224 -72 -186 C-62 -168 -20 -168 0 -172 C20 -168 62 -168 72 -186 C92 -224 20 -232 0 -172Z', '#fff3c4', { shade: 7 }) } },
    laptop: { grip: [0, -20], both: true, span: 300, wrap: true, draw: o => solid(rr(-150, -206, 300, 198, 14), '#d5d8e6', { shade: 10 }) + screenArt(o, -134, -190, 268, 162) + solid('M-186 -8 H186 L176 10 Q174 14 166 14 H-166 Q-174 14 -176 10Z', '#c2c6d8', { shade: 6 }) },
    letter: { grip: [0, -20], draw: o => solid(rr(-86, -124, 172, 124, 7), col(o, '#fffaf0'), { shade: 9, inside: line('M-90 -126 L0 -52 L90 -126', { w: 7 }) }) },
    paper: { grip: [0, -30], draw: o => solid('M-64 -170 H40 L66 -142 V0 H-64Z', col(o, '#fffaf0'), { shade: 9, inside: line('M-40 -126 H24 M-40 -98 H40 M-40 -70 H40 M-40 -42 H12', { w: 6, color: '#8b86a3' }) }) },
    microphone: { grip: [0, -40], draw: o => solid('M-15 -92 H15 L10 0 H-10Z', '#3d4260', { shade: 7 }) + solid(oval(0, -118, 32, 36), STEEL, { shade: 10, inside: line('M-34 -118 H34 M-26 -138 H26 M-26 -98 H26 M0 -160 V-80 M-17 -156 V-82 M17 -156 V-82', { w: 3.5, color: '#7d849c' }) }) },
    umbrella: { grip: [0, -60], draw: o => { const c = col(o, 'accent'); return line('M0 -420 V-40 Q0 0 -28 -4 Q-46 -10 -42 -30', { w: 25 }) + line('M0 -420 V-40 Q0 0 -28 -4 Q-46 -10 -42 -30', { w: 9, color: WOOD }) + solid('M-330 -400 C-320 -560 -150 -640 0 -640 C150 -640 320 -560 330 -400 C300 -432 250 -432 220 -400 C190 -432 140 -432 110 -400 C80 -432 30 -432 0 -400 C-30 -432 -80 -432 -110 -400 C-140 -432 -190 -432 -220 -400 C-250 -432 -300 -432 -330 -400Z', c, { shade: 22, inside: line('M0 -640 C-90 -590 -116 -480 -110 -400 M0 -640 C90 -590 116 -480 110 -400 M0 -640 C-190 -600 -230 -480 -220 -400 M0 -640 C190 -600 230 -480 220 -400', { w: 6, color: soft(c, 0.3) }) }) + solid(rr(-8, -668, 16, 32, 6), '#3d4260', { shade: 0 }) } },
    flower: { grip: [0, -30], draw: o => line('M0 0 C4 -50 -4 -90 0 -128', { w: 22 }) + line('M0 0 C4 -50 -4 -90 0 -128', { w: 8, color: '#4f9d54' }) + solid('M0 -50 C22 -90 58 -84 62 -70 C44 -46 20 -42 0 -50Z', '#5fb35f', { shade: 6, line: 7 }) + merge([0, 1, 2, 3, 4].map(k => ({ x: Math.sin(k * 1.2566) * 32, y: -150 - Math.cos(k * 1.2566) * 32, rx: 25 })), col(o, 'accent'), { line: 8 }) + `<circle cx="0" cy="-150" r="17" fill="#ffd84d"/>` },
    balloon: { grip: [0, 0], low: true, draw: o => line('M0 0 C20 -90 -18 -170 0 -262', { w: 6 }) + solid('M0 -262 C-60 -296 -92 -350 -92 -402 C-92 -460 -50 -496 0 -496 C50 -496 92 -460 92 -402 C92 -350 60 -296 0 -262Z', col(o, 'accent'), { shade: 20, inside: `<ellipse cx="-42" cy="-440" rx="15" ry="26" fill="#fff" opacity=".75" transform="rotate(24 -42 -440)"/>` }) },
    money: { grip: [0, -34], draw: o => solid(rr(-74, -84, 148, 84, 7), '#8fd08a', { shade: 9, inside: `<circle cx="0" cy="-42" r="22" fill="#cfeec3"/>` + line('M-56 -66 h14 M42 -18 h14', { w: 6, color: '#4b8f4b' }) }) },
    key: { grip: [0, -70], draw: o => solid(`${oval(0, -96, 30, 30)} M-7 -68 H7 V0 H-7Z M7 -26 H28 V-12 H7Z M7 -52 H24 V-40 H7Z`, '#ffcf4a', { shade: 5, line: 7 }) + `<circle cx="0" cy="-98" r="11" fill="${colours().line}"/>` },
    alarm: { grip: [0, -60], draw: o => { const c = col(o, 'accent'); const h = o.hour ?? 7; const m = o.minute ?? 0; const A = ((h % 12) + m / 60) * 30 * RAD; const B = m * 6 * RAD; return solid('M-60 -8 L-82 8 M60 -8 L82 8', c, { shade: 0 }) + line('M-52 -20 L-70 2 M52 -20 L70 2', { w: 17 }) + solid('M-74 -146 C-112 -170 -84 -214 -40 -192Z M74 -146 C112 -170 84 -214 40 -192Z', '#ffcf4a', { shade: 7 }) + solid(oval(0, -96, 92, 92), c, { shade: 13 }) + solid(oval(0, -96, 68, 68), '#fffaf0', { shade: 7, line: 6 }) + line(`M0 -96 L${n(Math.sin(A) * 34)} ${n(-96 - Math.cos(A) * 34)} M0 -96 L${n(Math.sin(B) * 52)} ${n(-96 - Math.cos(B) * 52)}`, { w: 10 }) } },
    clock: { grip: [0, 0], draw: o => { const h = o.hour ?? 9; const m = o.minute ?? 0; const A = ((h % 12) + m / 60) * 30 * RAD; const B = m * 6 * RAD; return solid(oval(0, -130, 130, 130), col(o, 'second'), { shade: 15 }) + solid(oval(0, -130, 104, 104), '#fffaf0', { shade: 9, line: 6 }) + line(Array.from({ length: 12 }, (_, k) => `M${n(Math.sin(k * 30 * RAD) * 86)} ${n(-130 - Math.cos(k * 30 * RAD) * 86)} L${n(Math.sin(k * 30 * RAD) * 93)} ${n(-130 - Math.cos(k * 30 * RAD) * 93)}`).join(' '), { w: 8 }) + `<g${o.id ? ` id="${o.id}-hour"` : ''}>${line(`M0 -130 L${n(Math.sin(A) * 48)} ${n(-130 - Math.cos(A) * 48)}`, { w: 15 })}</g><g${o.id ? ` id="${o.id}-minute"` : ''}>${line(`M0 -130 L${n(Math.sin(B) * 76)} ${n(-130 - Math.cos(B) * 76)}`, { w: 11, color: 'accent' })}</g><circle cx="0" cy="-130" r="10" fill="${colours().line}"/>` } },
    trophy: { grip: [0, -40], draw: o => line('M-50 -178 C-110 -178 -96 -104 -40 -106 M50 -178 C110 -178 96 -104 40 -106', { w: 26 }) + line('M-50 -178 C-110 -178 -96 -104 -40 -106 M50 -178 C110 -178 96 -104 40 -106', { w: 9, color: '#e0a92e' }) + solid('M-60 -200 H60 C60 -130 44 -84 12 -76 V-36 H44 V0 H-44 V-36 H-12 V-76 C-44 -84 -60 -130 -60 -200Z', '#ffcf4a', { shade: 13 }) },
    pillow: { grip: [0, -70], both: true, span: 150, wrap: true, draw: o => solid('M-128 -150 C-60 -136 60 -136 128 -150 C142 -152 146 -140 138 -128 C126 -100 126 -50 138 -22 C146 -10 142 2 128 0 C60 -14 -60 -14 -128 0 C-142 2 -146 -10 -138 -22 C-126 -50 -126 -100 -138 -128 C-146 -140 -142 -152 -128 -150Z', col(o, '#fbf4ff'), { shade: 15, inside: line('M-112 -30 q22 -12 40 0 M112 -120 q-22 12 -40 0', { w: 6, color: '#b9aed6' }) }) },
    heart: { grip: [0, -60], draw: o => solid('M0 0 C-168 -108 -122 -236 -44 -218 C-14 -210 0 -186 0 -168 C0 -186 14 -210 44 -218 C122 -236 168 -108 0 0Z', col(o, '#ff4f6d'), { shade: 17, inside: `<ellipse cx="-62" cy="-162" rx="15" ry="26" fill="#fff" opacity=".7" transform="rotate(38 -62 -162)"/>` }) },
    bulb: { grip: [0, -20], draw: o => solid('M-40 -58 C-40 -96 -92 -118 -92 -180 A92 92 0 0 1 92 -180 C92 -118 40 -96 40 -58Z', o.on === false ? '#dfe3f0' : col(o, '#ffd84d'), { shade: 17, inside: line('M-26 -58 V-128 L-8 -108 L8 -128 L26 -108 V-58', { w: 7, color: o.on === false ? '#9aa0b8' : '#d18a00' }) }) + solid('M-36 -54 H36 V-18 Q36 0 14 0 H-14 Q-36 0 -36 -18Z', STEEL, { shade: 8, inside: line('M-40 -34 H40 M-40 -18 H40', { w: 5, color: '#7d849c' }) }) },
    headphones: { grip: [0, -40], draw: o => line('M-92 -60 C-96 -220 96 -220 92 -60', { w: 34 }) + line('M-92 -60 C-96 -220 96 -220 92 -60', { w: 16, color: '#3d4260' }) + solid(rr(-118, -96, 50, 96, 20), col(o, 'accent'), { shade: 10 }) + solid(rr(68, -96, 50, 96, 20), col(o, 'accent'), { shade: 10 }) },
    pizza: { grip: [0, -20], draw: o => solid('M-92 -170 C-40 -206 40 -206 92 -170 L8 -6 Q0 6 -8 -6Z', '#ffd062', { shade: 11, inside: `<circle cx="-28" cy="-130" r="19" fill="#e2483d"/><circle cx="30" cy="-122" r="19" fill="#e2483d"/><circle cx="2" cy="-76" r="17" fill="#e2483d"/>` }) + solid('M-104 -166 C-60 -218 60 -218 104 -166 C108 -150 94 -146 84 -154 C40 -186 -40 -186 -84 -154 C-94 -146 -108 -150 -104 -166Z', '#d98f3e', { shade: 6 }) },
    icecream: { grip: [0, -40], draw: o => solid('M-40 -100 H40 L6 -4 Q0 4 -6 -4Z', '#e3a15a', { shade: 9, inside: line('M-40 -80 L20 -20 M-20 -100 L30 -50 M40 -80 L-20 -20 M20 -100 L-30 -50', { w: 4, color: '#b87634' }) }) + merge([{ x: 0, y: -134, rx: 50 }, { x: -34, y: -106, rx: 16 }, { x: 4, y: -100, rx: 17 }, { x: 36, y: -106, rx: 15 }], col(o, '#ffc2d4')) },

    wheel: { grip: [0, 0], both: true, wrap: true, draw: o => line(oval(0, 26, 168, 124), { w: 48 }) + line(oval(0, 26, 168, 124), { w: 29, color: col(o, '#4a4f6d') }) + solid('M-46 6 H46 L34 66 Q0 84 -34 66Z', col(o, '#4a4f6d'), { shade: 8 }) },

    // Furniture and rooms
    stool: { draw: o => line('M-60 -160 L-78 -6 M60 -160 L78 -6 M-70 -74 H70', { w: 33 }) + line('M-60 -160 L-78 -6 M60 -160 L78 -6 M-70 -74 H70', { w: 15, color: WOOD }) + solid(rr(-98, -190, 196, 42, 18), col(o, 'second'), { shade: 10 }) },
    chair: { draw: o => line('M-88 -170 V-6 M88 -170 V-6', { w: 35 }) + line('M-88 -170 V-6 M88 -170 V-6', { w: 17, color: WOOD }) + solid(rr(-108, -470, 216, 300, 34), col(o, 'second'), { shade: 18 }) + solid(rr(-124, -196, 248, 54, 22), Kit.lighter(col(o, 'second'), 0.12), { shade: 12 }) },
    sofa: { draw: o => { const c = col(o, 'second'); const W = o.width || 860; return line(`M${-W / 2 + 70} -40 V-6 M${W / 2 - 70} -40 V-6`, { w: 36 }) + solid(rr(-W / 2 + 40, -430, W - 80, 330, 60), c, { shade: 22 }) + solid(rr(-W / 2 + 90, -210, W / 2 - 94, 130, 34), Kit.lighter(c, 0.12), { shade: 17 }) + solid(rr(4, -210, W / 2 - 94, 130, 34), Kit.lighter(c, 0.12), { shade: 17 }) + solid(rr(-W / 2, -300, 120, 270, 50), Kit.lighter(c, 0.06), { shade: 17 }) + solid(rr(W / 2 - 120, -300, 120, 270, 50), Kit.lighter(c, 0.06), { shade: 17 }) + solid(rr(-W / 2 + 90, -100, W - 180, 64, 10), c, { shade: 14 }) } },
    table: { draw: o => { const W = o.width || 620; const c = col(o, WOOD); const h = o.height || 330; return line(`M${-W / 2 + 60} ${-h + 20} V-8 M${W / 2 - 60} ${-h + 20} V-8`, { w: 46 }) + line(`M${-W / 2 + 60} ${-h + 20} V-8 M${W / 2 - 60} ${-h + 20} V-8`, { w: 28, color: shade(c) }) + solid(rr(-W / 2, -h, W, 46, 14), c, { shade: 12 }) } },
    nightstand: { draw: o => { const c = col(o, WOOD); return line('M-86 -30 V-6 M86 -30 V-6', { w: 34 }) + solid(rr(-110, -250, 220, 226, 14), c, { shade: 17 }) + line('M-84 -136 H84 M-16 -190 H16 M-16 -84 H16', { w: 8, color: soft(c) }) + solid(rr(-124, -274, 248, 34, 11), Kit.lighter(c, 0.12), { shade: 9 }) } },
    lamp: { draw: o => { const on = o.on !== false; return solid('M-52 0 C-52 -22 52 -22 52 0Z', STEEL, { shade: 6 }) + line('M0 -14 V-140', { w: 32 }) + line('M0 -14 V-140', { w: 14, color: STEEL }) + solid('M-52 -262 H52 L88 -128 H-88Z', on ? '#ffe08a' : col(o, 'second'), { shade: 14 }) } },
    floorlamp: { draw: o => solid(oval(0, -8, 78, 14), '#3d4260', { shade: 5 }) + line('M0 -14 V-640', { w: 31 }) + line('M0 -14 V-640', { w: 13, color: '#5a607d' }) + solid('M-74 -800 H74 L124 -616 H-124Z', o.on === false ? col(o, 'second') : '#ffe08a', { shade: 18 }) },
    plant: { draw: o => { const g1 = col(o, '#4fa065'); const leaf = (a, l, k) => `<g transform="translate(0 -130) rotate(${a})">${solid(`M0 0 C${-l * 0.32} ${-l * 0.35} ${-l * 0.26} ${-l * 0.8} 0 ${-l} C${l * 0.26} ${-l * 0.8} ${l * 0.32} ${-l * 0.35} 0 0Z`, k ? Kit.lighter(g1, 0.14) : g1, { shade: 12, inside: line(`M0 0 V${-l * 0.8}`, { w: 5, color: soft(g1, 0.3) }) })}</g>`; return leaf(-62, 230, 0) + leaf(60, 240, 0) + leaf(-30, 310, 1) + leaf(30, 300, 0) + leaf(2, 350, 1) + solid('M-86 -150 H86 L66 -10 Q64 0 52 0 H-52 Q-64 0 -66 -10Z', o.pot ? hex(o.pot) : '#e07b52', { shade: 15 }) + solid(rr(-98, -172, 196, 40, 12), Kit.lighter(o.pot ? hex(o.pot) : '#e07b52', 0.12), { shade: 8 }) } },
    door: { draw: o => { const c = col(o, 'second'); const open = clamp(o.open || 0); const w = 330 * (1 - open * 0.72); return solid(rr(-196, -860, 392, 860, 10), soft(c, 0.25), { shade: 0 }) + flatEl('M-166 -830 H166 V0 H-166Z', o.inside || mix('#ffe9a8', 'ground', 0.15)) + `<g${o.id ? ` id="${o.id}-leaf"` : ''}>${solid(`M-166 -830 L${n(-166 + w)} ${n(-830 - open * 34)} V${n(open * 34)} L-166 0Z`, c, { shade: 14, line: 7 })}${line(`M${n(-166 + w * 0.17)} ${n(-770 - open * 6)} L${n(-166 + w * 0.83)} ${n(-770 - open * 26)} V-470 H${n(-166 + w * 0.17)}Z M${n(-166 + w * 0.17)} -400 H${n(-166 + w * 0.83)} V${n(-60 + open * 24)} L${n(-166 + w * 0.17)} -60Z`, { w: 7, color: soft(c, 0.3) })}${solid(oval(-166 + w * 0.87, -424, 15 * (1 - open * 0.4), 17), '#ffcf4a', { shade: 5, line: 7 })}</g>` } },
    window: { draw: o => { const W = o.width || 420; const H = o.height || 460; const night = o.night ?? !colours().light; const sky = o.sky ? hex(o.sky) : night ? '#27356b' : '#bfe6ff'; return solid(rr(-W / 2 - 24, -H - 24, W + 48, H + 40, 14), '#fbf4e8', { shade: 11 }) + `<clipPath id="tw${++uid}"><path d="${rr(-W / 2, -H, W, H, 6)}"/></clipPath><g clip-path="url(#tw${uid})">${flatEl(rr(-W / 2, -H, W, H, 6), sky)}${o.view || (night ? `<circle cx="${n(W * 0.2)}" cy="${n(-H * 0.72)}" r="44" fill="#fff1b8"/><circle cx="${n(W * 0.27)}" cy="${n(-H * 0.76)}" r="40" fill="${sky}"/>` + [[-0.32, 0.8], [-0.12, 0.62], [-0.38, 0.4], [0.36, 0.42], [0.02, 0.88]].map(([x, y]) => `<circle cx="${n(W * x)}" cy="${n(-H * y)}" r="5" fill="#fff"/>`).join('') : flatEl(`M${-W / 2} ${n(-H * 0.24)} Q${n(-W * 0.2)} ${n(-H * 0.42)} ${n(W * 0.1)} ${n(-H * 0.22)} T${W / 2} ${n(-H * 0.28)} V0 H${-W / 2}Z`, '#8fcf8a') + merge([{ x: W * 0.1, y: -H * 0.7, rx: 38, ry: 24 }, { x: W * 0.2, y: -H * 0.73, rx: 40, ry: 30 }], '#ffffff', { line: 0 }))}</g>` + line(`${rr(-W / 2, -H, W, H, 6)} M0 ${-H} V0 M${-W / 2} ${n(-H / 2)} H${W / 2}`, { w: 8 }) + solid(rr(-W / 2 - 44, 6, W + 88, 34, 10), '#fbf4e8', { shade: 8 }) } },
    picture: { draw: o => { const W = o.width || 220; const H = o.height || 260; return solid(rr(-W / 2, -H, W, H, 8), col(o, WOOD), { shade: 9 }) + solid(rr(-W / 2 + 22, -H + 22, W - 44, H - 44, 3), '#fffaf0', { shade: 0, line: 6, inside: o.art || flatEl(`M${-W / 2} -20 L${n(-W * 0.12)} ${n(-H * 0.56)} L${n(W * 0.1)} ${n(-H * 0.3)} L${n(W * 0.24)} ${n(-H * 0.46)} L${W / 2} -20Z`, 'second') + `<circle cx="${n(W * 0.2)}" cy="${n(-H * 0.72)}" r="${n(W * 0.08)}" fill="${hex('accent')}"/>` }) } },
    mirror: { draw: o => solid(oval(0, -330, 200, 330), col(o, WOOD), { shade: 12 }) + solid(oval(0, -330, 166, 294), '#cfeaf5', { shade: 0, line: 7, inside: (o.view || '') + flatEl('M-150 -200 L60 -640 L120 -640 L-90 -200Z', '#e6f6fc') }) },
    shelf: { draw: o => { const c = col(o, WOOD); const books = [[-196, 40, 128, 'accent'], [-150, 34, 150, 'second'], [-110, 44, 116, '#f2c14e'], [-58, 30, 142, '#6aa58a'], [-22, 40, 124, 'accent']]; return books.map(([x, w, h, k]) => solid(rr(x, -h - 26, w, h, 4), k, { shade: 7, line: 7 })).join('') + solid('M70 -30 H150 L140 -100 H80Z', '#e07b52', { shade: 8, line: 7 }) + merge([{ x: 92, y: -122, rx: 27 }, { x: 128, y: -126, rx: 29 }, { x: 110, y: -152, rx: 27 }], '#4fa065', { line: 7 }) + solid(rr(-230, -28, 460, 28, 7), c, { shade: 7 }) } },
    fridge: { draw: o => { const c = col(o, '#dfe8ee'); return solid(rr(-190, -820, 380, 806, 34), c, { shade: 22 }) + line('M-190 -540 H190 M-140 -640 V-580 M-140 -500 V-380', { w: 11 }) + solid(rr(60, -460, 74, 90, 3), '#fff3b0', { shade: 5, line: 6 }) + solid(rr(-30, -470, 64, 64, 3), 'accent', { shade: 5, line: 6 }) } },
    tv: { draw: o => solid(rr(-290, -370, 580, 340, 20), '#2c2f45', { shade: 10 }) + screenArt(o, -268, -348, 536, 296) + line('M-110 -8 L-70 -30 M110 -8 L70 -30', { w: 17 }) },
    bed: { draw: o => { const c = col(o, 'second'); return solid(rr(-560, -470, 90, 470, 30), WOOD, { shade: 14 }) + solid(rr(500, -300, 70, 300, 24), WOOD, { shade: 12 }) + solid(rr(-486, -120, 1000, 84, 10), shade(WOOD), { shade: 0 }) + solid(rr(-490, -236, 1006, 130, 36), '#f7f1ff', { shade: 16 }) + `<g transform="translate(-370 -222) scale(.86)">${THINGS.pillow.draw({})}</g>` + (o.blanket === false ? '' : solid('M-180 -262 C0 -284 300 -276 516 -250 V-96 C300 -84 -20 -84 -200 -96Z', c, { shade: 20 })) } },
    blanket: { draw: o => { const c = col(o, 'second'); return solid('M-190 -300 C-60 -346 240 -330 510 -262 C530 -200 530 -140 516 -96 C300 -80 -20 -80 -206 -96 C-222 -160 -216 -240 -190 -300Z', c, { shade: 20, inside: flatEl('M-230 -320 L-120 -340 C-146 -250 -146 -160 -126 -80 L-230 -80Z', Kit.lighter(c, 0.3)) }) + line('M60 -300 C40 -240 50 -180 30 -130 M260 -290 C250 -240 262 -190 246 -140', { w: 7, color: soft(c, 0.35) }) } },
    bench: { draw: o => line('M-190 -120 L-210 -8 M190 -120 L210 -8 M-240 -6 H-170 M170 -6 H240', { w: 38 }) + line('M-190 -120 L-210 -8 M190 -120 L210 -8', { w: 19, color: '#5a607d' }) + solid(rr(-270, -176, 540, 62, 26), col(o, 'accent'), { shade: 13 }) },
    counter: { draw: o => { const W = o.width || 1240; const h = o.height || 400; const c = col(o, 'second'); return solid(`M${-W / 2} ${-h + 40} H${W / 2} V120 H${-W / 2}Z`, c, { shade: 0, inside: line(Array.from({ length: Math.ceil(W / 124) + 1 }, (_, k) => `M${-W / 2 + k * 124} ${-h + 40} V140`).join(' '), { w: 6, color: soft(c, 0.2) }) }) + solid(rr(-W / 2 - 20, -h, W + 40, 54, 14), Kit.lighter(WOOD, 0.08), { shade: 13 }) } },
    register: { draw: o => solid('M-110 0 V-90 L-80 -150 H80 L110 -90 V0Z', '#5a607d', { shade: 13 }) + solid(rr(-66, -226, 132, 84, 10), '#2c2f45', { shade: 6 }) + flatEl(rr(-52, -212, 104, 54, 4), '#9fe6c0') + [-50, -16, 18, 52].map(x => [-70, -44].map(y => `<rect x="${x - 11}" y="${y - 8}" width="22" height="16" rx="4" fill="#dfe3f0"/>`).join('')).join('') },
    espresso: { draw: o => solid(rr(-170, -300, 340, 300, 24), col(o, 'accent'), { shade: 17 }) + solid(rr(-190, -322, 380, 56, 14), STEEL, { shade: 9 }) + solid(rr(-138, -176, 276, 140, 10), '#2c2f45', { shade: 0 }) + solid(rr(-40, -190, 80, 40, 8), STEEL, { shade: 7 }) + solid('M-26 -80 H26 L20 -40 H-20Z', '#fbf4e8', { shade: 5, line: 7 }) + [-110, 110].map(x => `<circle cx="${x}" cy="-222" r="17" fill="#fff3b0" stroke="${colours().line}" stroke-width="7"/>`).join('') },

    // Outside
    car: { draw: o => { const c = col(o, 'accent'); const wheel = x => solid(oval(x, -76, 78, 78), '#2c2f45', { shade: 10 }) + solid(oval(x, -76, 38, 38), STEEL, { shade: 7, line: 7 }); return solid('M-440 -90 C-456 -190 -430 -236 -350 -248 L-250 -262 C-200 -370 -130 -420 -20 -422 L90 -420 C190 -414 240 -350 280 -262 C390 -250 444 -220 446 -130 L440 -78 Q438 -66 424 -66 H-420 Q-438 -66 -440 -90Z', c, { shade: 24 }) + solid('M-196 -266 C-160 -340 -120 -376 -40 -378 V-266Z M-2 -378 L84 -376 C150 -372 186 -330 216 -266 H-2Z', o.glass ? hex(o.glass) : '#cfeaf5', { shade: 10, line: 7, inside: o.driver || '' }) + line('M-20 -262 V-84 M36 -210 H84', { w: 8, color: soft(c, 0.5) }) + solid(oval(-410, -190, 24, 30), '#fff3b0', { shade: 5, line: 7 }) + solid(rr(414, -214, 28, 56, 8), '#ff6b5e', { shade: 4, line: 7 }) + wheel(-270) + wheel(266) } },
    bus: { draw: o => { const c = col(o, 'accent'); return solid(rr(-520, -520, 1040, 440, 46), c, { shade: 24, inside: flatEl('M-540 -210 H540 V-160 H-540Z', '#fbf4e8') }) + [-440, -250, -60, 130].map(x => solid(rr(x, -460, 160, 170, 16), '#cfeaf5', { shade: 9, line: 7 })).join('') + solid(rr(330, -460, 140, 380, 14), '#cfeaf5', { shade: 9, line: 7 }) + [-300, 250].map(x => solid(oval(x, -80, 82, 82), '#2c2f45', { shade: 10 }) + solid(oval(x, -80, 38, 38), STEEL, { shade: 7, line: 7 })).join('') } },
    bike: { draw: o => { const c = col(o, 'accent'); return [-190, 190].map(x => line(oval(x, -130, 124, 124), { w: 22 }) + line(oval(x, -130, 124, 124), { w: 6, color: '#8d93ad' })).join('') + line('M-190 -130 L-60 -300 L130 -300 L190 -130 M-60 -300 L10 -130 L130 -300 M10 -130 H-190 M-80 -350 L-60 -300 M130 -300 L112 -390 L170 -400', { w: 30 }) + line('M-190 -130 L-60 -300 L130 -300 L190 -130 M-60 -300 L10 -130 L130 -300 M10 -130 H-190', { w: 13, color: c }) + solid(rr(-130, -372, 104, 30, 13), '#3d4260', { shade: 5 }) } },
    tree: { draw: o => { const g1 = col(o, '#5bab6a'); return solid('M-40 0 C-24 -120 -30 -260 -44 -380 H44 C30 -260 24 -120 40 0Z', '#9a6a43', { shade: 15 }) + merge(circles([[-140, -470, 130], [140, -480, 126], [-70, -600, 140], [80, -610, 136], [0, -470, 150]]), g1, { line: 10 }) + `<g fill="${shade(g1)}">${[[150, -420, 88], [40, -400, 86], [-90, -400, 78], [170, -560, 52]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>` + line('M-150 -560 q40 -56 90 -40 M20 -650 q46 -30 86 6 M-190 -450 q16 -36 50 -40', { w: 8, color: soft(g1, 0.35) }) } },
    bush: { draw: o => { const g1 = col(o, '#5bab6a'); return merge(circles([[-130, -70, 76], [-50, -112, 94], [54, -104, 90], [134, -64, 74]]).concat([{ d: 'M-140 -30 H140', w: 70 }]), g1) + line('M-90 -140 q28 -34 62 -20 M30 -140 q30 -22 58 4', { w: 7, color: soft(g1, 0.35) }) } },
    streetlamp: { draw: o => solid(rr(-26, -40, 52, 40, 8), '#3d4260', { shade: 6 }) + line('M0 -30 V-900 Q0 -980 90 -980 H150', { w: 37 }) + line('M0 -30 V-900 Q0 -980 90 -980 H150', { w: 18, color: '#5a607d' }) + solid('M110 -990 H230 L250 -930 H90Z', o.on === false ? '#8d93ad' : '#ffe08a', { shade: 10 }) },
    sign: { draw: o => { const W = o.width || 460; const H = o.height || 190; return (o.post === false ? '' : line('M0 -20 V-300', { w: 38 }) + line('M0 -8 V-300', { w: 20, color: WOOD })) + `<g transform="translate(0 ${o.post === false ? 0 : -280})">${solid(rr(-W / 2, -H, W, H, 22), col(o, 'accent'), { shade: 13 })}${lettering(o.text || 'OPEN', { x: 0, y: -H / 2, size: o.textSize || Math.min(H * 0.62, (W * 1.45) / Math.max(3, String(o.text || 'OPEN').length)), color: o.textColour || '#fffaf0' })}</g>` } },
    cloud: { draw: o => merge([{ x: -120, y: -60, rx: 64 }, { x: -40, y: -106, rx: 86 }, { x: 62, y: -88, rx: 76 }, { x: 132, y: -52, rx: 54 }, { d: 'M-120 -32 H130', w: 64 }], col(o, '#ffffff'), { line: o.line ?? 9 }) },
    sun: { draw: o => solid(oval(0, -110, 110, 110), col(o, '#ffd24a'), { shade: 15 }) + line(Array.from({ length: 12 }, (_, k) => { const a = k * 30 * RAD; return `M${n(Math.sin(a) * 146)} ${n(-110 - Math.cos(a) * 146)} L${n(Math.sin(a) * (k % 2 ? 176 : 196))} ${n(-110 - Math.cos(a) * (k % 2 ? 176 : 196))}` }).join(' '), { w: 15, color: col(o, '#ffd24a') }) },
    moon: { draw: o => solid('M40 -214 A110 110 0 1 0 96 -52 A92 92 0 0 1 40 -214Z', col(o, '#ffeeb0'), { shade: 13 }) },
  }
  THINGS.toaster = { draw: o => solid(rr(-120, -160, 240, 150, 40), col(o, STEEL), { shade: 15 }) + line('M-60 -150 H60', { w: 14 }) + line('M120 -110 h26', { w: 16 }) }

  /** Hand-made letters for signs, doors and screens in the picture. */
  const lettering = (text, o = {}) => `<text x="${n(o.x ?? 0)}" y="${n(o.y ?? 0)}" text-anchor="${o.anchor || 'middle'}" dominant-baseline="central" font-family="Grandstander, Montserrat, sans-serif" font-weight="${o.weight || 800}" font-size="${n(o.size || 80)}" fill="${hex(o.color || o.colour || 'line')}"${o.rot ? ` transform="rotate(${o.rot} ${n(o.x ?? 0)} ${n(o.y ?? 0)})"` : ''}>${String(text).replace(/[<&>]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' })[c])}</text>`
  Kit.letters = (text, o = {}) => `<g${o.id ? ` id="${o.id}"` : ''}>${lettering(text, { color: o.colour || 'ink', ...o })}</g>`

  /** A thing from the list above. o: { id, x, y, scale, rot, flip, colour, ... } */
  Kit.thing = function (name, o = {}) {
    const th = THINGS[name]
    if (!th) throw new Error(`Kit.thing has no "${name}". It has: ${Object.keys(THINGS).join(', ')}. Draw it yourself with Kit.ink.`)
    const s = o.scale ?? 1.3
    const before = pen
    pen = Math.pow(1 / s, 0.45)
    const art = th.draw(o)
    pen = before
    const shadow = o.shadow ? `<ellipse cx="0" cy="4" rx="${n(typeof o.shadow === 'number' ? o.shadow : 150)}" ry="16" fill="${colours().line}" opacity=".2"/>` : ''
    return put({ ...o, x: o.x ?? 540, y: o.y ?? 1660, scale: s }, shadow + art)
  }

  /** A bubble with a picture or a few letters in it. kind: "say" | "think". tail: the point it comes from. */
  Kit.bubble = function (o = {}) {
    const w = o.w ?? 420
    const h = o.h ?? 300
    const x = o.x ?? 540
    const y = o.y ?? 420
    const [tx, ty] = o.tail || [x, y + h]
    const c = hex(o.colour || '#ffffff')
    let art
    if (o.kind === 'think') {
      const k = Math.max(8, Math.round((w + h) / 90))
      const puffs = Array.from({ length: k }, (_, i) => { const a = (i / k) * Math.PI * 2; return { x: x + Math.cos(a) * w * 0.41, y: y + Math.sin(a) * h * 0.38, rx: Math.min(w, h) * 0.19 + (i % 2) * 8 } })
      const dots = [0.62, 0.86].map((u, i) => ({ x: lerp(x, tx, u), y: lerp(y, ty, u), rx: [25, 15][i] }))
      art = merge([...puffs, { x, y, rx: w * 0.43, ry: h * 0.42 }, ...dots], c)
    } else {
      const a = Math.atan2(ty - y, tx - x)
      const px = -Math.sin(a) * 34
      const py = Math.cos(a) * 34
      const bx = x + Math.cos(a) * w * 0.3
      const by = y + Math.sin(a) * h * 0.3
      art = merge([{ d: rr(x - w / 2, y - h / 2, w, h, Math.min(w, h) * 0.38) }, { d: `M${n(bx + px)} ${n(by + py)} L${n(lerp(bx, tx, 0.92))} ${n(lerp(by, ty, 0.92))} L${n(bx - px)} ${n(by - py)}Z` }], c)
    }
    return `<g${o.id ? ` id="${o.id}"` : ''}>${art}${o.text ? lettering(o.text, { x, y: y + 6, size: o.textSize || Math.min(h * 0.46, (w * 1.5) / Math.max(3, o.text.length)) }) : ''}${o.art || ''}</g>`
  }

  // ------------------------------------------------------------------ places
  // Places are flat and have no black ink, so that people and things stand out in front of them. They fill the whole tall
  // picture: lamps, sky or shelves above, the floor line at y 1560, people on it at y 1660, floor or road down to the edge.
  // The captions stand in front of them (y 1350 to 1560), so the lower wall there is always one middle tone (p.low).

  const FLOOR = 1560
  const withL = (c, L) => { const q = toLab(hex(c)); return toHex([L, q[1], q[2]]) }
  /** Tones of this video's background: k above 0 steps away from the wall, towards the second colour. */
  const tones = o => {
    const L = colours()
    const wall = o.wall ? hex(o.wall) : L.ground
    const gl = lightness(wall)
    const light = L.light
    // The background stays in the family of the wall colour, so any four colours sit well together.
    const step_ = k => (light ? mix(step(wall, -k * 0.36, 1 + k * 0.9, -k * 0.35), 'second', k * 0.22) : mix(step(wall, k * 0.4, 1 + k * 0.6, k * 0.25), 'second', k * 0.2))
    const floor = o.floorColour ? hex(o.floorColour) : light ? step(withL(wall, clamp(gl - 0.14, 0.68, 0.8)), 0, 1.6, -0.12) : withL(wall, clamp(gl + 0.05, 0.2, 0.42))
    return { wall, light, step: step_, floor, edge: light ? step(floor, -0.13, 1.1, -0.1) : step(floor, 0.12, 1.1), low: step_(light ? 0.54 : 0.28), rail: step_(light ? 0.8 : 0.52), warm: k => mix(wall, 'accent', k), y: o.floor ?? FLOOR }
  }
  const flat = (d, c, more = '') => path(d, c, more)
  const box = (x, y, w, h, c, r = 0) => (r ? path(rr(x, y, w, h, r), c) : `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${c}"/>`)
  const thin = (d, c, w = 6) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`
  const disc = (x, y, r, c, ry = r) => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(r)}" ry="${n(ry)}" fill="${c}"/>`
  const many = (k, f) => Array.from({ length: k }, (_, i) => f(i)).join(' ')

  const wallAndFloor = p => box(-600, -400, 2280, p.y + 402, p.wall) + box(-600, p.y, 2280, 1300, p.floor) + box(-600, p.y, 2280, 14, p.edge)
  const ceiling = p => box(-600, -400, 2280, 466, p.step(0.12)) + box(-600, 66, 2280, 14, p.step(0.28))
  /** The lower wall, in one calm middle tone, with boards when gap is given. */
  const lowWall = (p, h = 340, gap = 0) => box(-600, p.y - h, 2280, h, p.low) + (gap ? thin(many(Math.ceil(2280 / gap), k => `M${-540 + k * gap} ${p.y - h + 30} V${p.y - 40}`), mix(p.low, p.rail, 0.45), 6) : '') + box(-600, p.y - h - 14, 2280, 32, p.rail) + box(-600, p.y - 40, 2280, 40, p.rail)
  // The floor comes towards us: everything on it gets wider on the way down.
  const near = (p, x, y) => 540 + x * (1 + (y - p.y) / 430)
  const mark = p => mix(p.floor, p.edge, 0.5)
  const planks = (p, gap = 170) => thin(many(17, k => { const x = (k - 8) * gap; const y = p.y + 60 + ((k * 137) % 240); return `M${n(540 + x)} ${p.y + 14} L${n(near(p, x, 2000))} 2000 M${n(near(p, x, y))} ${y} H${n(near(p, x + gap, y))}` }), mark(p), 5)
  const tiles = (p, gap = 190) => { const rows = [14, 50, 104, 184, 300, 470]; return flat(rows.slice(1).map((b, i) => many(8, k => { const x = (k * 2 - 8 + (i % 2)) * gap; const a = rows[i]; return `M${n(near(p, x, p.y + a))} ${p.y + a} H${n(near(p, x + gap, p.y + a))} L${n(near(p, x + gap, p.y + b))} ${p.y + b} H${n(near(p, x, p.y + b))}Z` })).join(' '), mix(p.floor, p.edge, 0.36)) }
  const rug = (p, c = mix(p.floor, 'second', 0.42)) => disc(540, p.y + 122, 500, shade(c), 104) + disc(540, p.y + 114, 500, c, 102) + `<ellipse cx="540" cy="${p.y + 114}" rx="430" ry="80" fill="none" stroke="${mix(c, p.wall, 0.35)}" stroke-width="10"/>`
  /** Paving stones, a kerb and the road we stand on. */
  const pavement = (p, y = p.y) => { const road = p.light ? step(p.floor, -0.2, 0.7) : step(p.floor, -0.05); return box(-600, y, 2280, 1300, p.floor) + box(-600, y, 2280, 14, p.edge) + thin(`M-600 ${y + 84} H1680 ` + many(9, k => `M${n(540 + (k - 4) * 230)} ${y + 14} L${n(540 + (k - 4) * 290)} ${y + 190}`), mark(p), 5) + box(-600, y + 190, 2280, 34, p.edge) + box(-600, y + 224, 2280, 900, road) + many(5, k => flat(`M${-120 + k * 300} ${y + 292} h150 l-14 22 h-158Z`, mix(road, p.light ? '#ffffff' : p.edge, 0.55))) }
  const pot = (x, y, s, p) => { const g = p.light ? mix('#6fae7c', p.wall, 0.22) : mix('#3f8563', p.wall, 0.35); return `<g transform="translate(${x} ${y}) scale(${s})">${[[-54, 220], [-26, 300], [4, 340], [32, 290], [58, 210]].map(([a, l], k) => `<g transform="translate(0 -120) rotate(${a})">${flat(`M0 0 C${-l * 0.26} ${-l * 0.35} ${-l * 0.2} ${-l * 0.8} 0 ${-l} C${l * 0.2} ${-l * 0.8} ${l * 0.26} ${-l * 0.35} 0 0Z`, k % 2 ? shade(g) : g)}</g>`).join('')}${flat('M-78 -140 H78 L56 0 H-56Z', p.warm(p.light ? 0.6 : 0.45))}${flat('M-88 -160 H88 V-120 H-88Z', shade(p.warm(p.light ? 0.6 : 0.45)))}</g>` }
  const hang = (x, y, p, k = 1) => thin(`M${x} -40 V${y}`, p.step(0.6), 7) + flat(`M${x - 44 * k} ${y} H${x + 44 * k} L${x + 100 * k} ${y + 104 * k} H${x - 100 * k}Z`, p.warm(0.75)) + disc(x, y + 106 * k, 40 * k, '#fff1b8', 17 * k)

  const PLACES = {
    plain: (o, p) => wallAndFloor(p) + lowWall(p) + rug(p),
    room: (o, p) => {
      const cloth = mix(p.step(0.4), 'second', 0.3)
      return wallAndFloor(p) + ceiling(p) + lowWall(p) +
        `<g transform="translate(${o.window ?? 240} ${p.y - 470})">${paneFor(p, 330, 640, o)}${box(-270, -748, 540, 18, p.step(0.7), 9)}${[-1, 1].map(s => `<g transform="scale(${s} 1)">${flat('M112 -736 H262 L270 60 H176 C206 -180 150 -420 112 -736Z', cloth)}${thin('M168 -720 C190 -420 226 -200 214 40 M222 -720 L242 40', shade(cloth), 7)}</g>`).join('')}</g>` +
        `<g transform="translate(838 ${p.y - 960})">${box(-160, -200, 320, 400, p.step(0.34), 12)}${box(-130, -170, 260, 340, p.step(0.1))}${flat('M-130 170 V50 L-38 -50 L38 38 L76 0 L130 76 V170Z', p.step(0.4))}${disc(64, -92, 32, p.warm(0.55))}</g>` + `<g transform="translate(748 ${p.y - 1300})">${box(-74, -74, 148, 148, p.step(0.42), 8)}${disc(0, 0, 44, p.step(0.12))}</g>` +
        `<g transform="translate(975 ${p.y + 40})">${box(-9, -640, 18, 640, p.step(0.75))}${flat('M-78 -800 H78 L128 -628 H-128Z', p.warm(0.5))}${flat('M-74 0 C-74 -24 74 -24 74 0Z', p.step(0.75))}</g>` + planks(p) + rug(p) + pot(104, p.y + 66, 1.15, p)
    },
    bedroom: (o, p) =>
      wallAndFloor(p) + ceiling(p) + lowWall(p) + thin('M-80 120 Q160 260 400 150 T880 150 T1240 110', p.step(0.5), 6) + [[40, 184], [170, 212], [300, 192], [430, 140], [560, 116], [690, 146], [820, 164], [950, 136], [1060, 112]].map(([x, y]) => disc(x, y + 16, 15, p.light ? p.warm(0.6) : '#ffe49a', 19)).join('') +
      `<g transform="translate(${o.window ?? 800} ${p.y - 480})">${paneFor(p, 400, 600, { night: true, ...o })}</g>` +
      [560, 860].map((y, i) => box(40, p.y - y, 380, 24, p.step(0.5), 7) + [[64, 44, 156, 0.32], [114, 52, 196, 0.5], [172, 40, 142, 0.4], [218, 56, 176, 0.26]].map(([x, w, h, k]) => box(x + i * 96, p.y - y - h, w, h, p.step(k), 5)).join('') + disc(i ? 90 : 344, p.y - y - 44, 44, p.step(0.44))).join('') +
      planks(p) + rug(p),
    kitchen: (o, p) => {
      const door = p.step(0.26)
      return wallAndFloor(p) + thin(many(6, k => `M-600 ${p.y - 520 - k * 86} H1680`) + ' ' + many(20, k => `M${-540 + k * 112} ${p.y - 480} V${p.y - 1000}`), p.step(0.12), 5) +
        [[-120, 330], [230, 330], [780, 420]].map(([x, w]) => box(x, -60, w, p.y - 980, p.step(0.36), 12) + box(x + 24, -30, w / 2 - 34, p.y - 1034, door, 8) + box(x + w / 2 + 10, -30, w / 2 - 34, p.y - 1034, door, 8) + thin(`M${x + w / 2 - 28} ${p.y - 1180} v80 M${x + w / 2 + 28} ${p.y - 1180} v80`, p.step(0.6), 12)).join('') +
        hang(670, 250, p) + box(-600, p.y - 440, 2280, 440, p.low) + thin(many(9, k => `M${-330 + k * 230} ${p.y - 390} V${p.y - 50} M${-265 + k * 230} ${p.y - 340} h100`), mix(p.low, p.rail, 0.6), 9) + box(-600, p.y - 482, 2280, 48, p.rail) + box(-600, p.y - 36, 2280, 36, p.rail) +
        `<g transform="translate(150 ${p.y - 482})">${flat('M-70 0 C-84 -120 -40 -150 0 -150 C40 -150 84 -120 70 0Z', p.warm(0.6))}${thin('M-40 -150 Q0 -236 40 -150', p.step(0.8), 13)}${thin('M72 -50 L112 -104', p.warm(0.6), 20)}</g>` + [[850, 60, 120, 0.5], [924, 52, 90, 0.36], [990, 60, 140, 0.56]].map(([x, w, h, k]) => box(x, p.y - 482 - h, w, h, p.step(k), 10) + box(x - 4, p.y - 496 - h, w + 8, 20, p.step(0.75), 6)).join('') + tiles(p)
    },
    gym: (o, p) => {
      const plate = (x, y, r, k) => disc(x, y, r, p.step(k)) + disc(x, y, r * 0.42, p.step(k * 0.5))
      const bells = (y, r) => [90, 270, 450, 630, 810, 990].map(x => box(x - 50, y - 12, 100, 24, p.step(0.5)) + plate(x - 42, y, r, 0.74) + plate(x + 42, y, r, 0.74)).join('')
      return wallAndFloor(p) + box(-90, 170, 1260, p.y - 700, p.step(0.16), 22) + flat(`M150 170 H400 L60 ${p.y - 530} H-90 V${p.y - 700}Z M560 170 H660 L330 ${p.y - 530} H230Z`, p.step(0.24)) +
        [230, 540, 850].map(x => `<rect x="${x - 130}" y="76" width="260" height="34" rx="17" fill="${o.lights === false ? p.step(0.3) : p.light ? '#fffdf0' : '#ffeeb0'}"/>`).join('') +
        box(-600, p.y - 300, 2280, 300, p.low) + bells(p.y - 484, 62) + box(-60, p.y - 430, 1200, 30, p.step(0.66), 8) + bells(p.y - 262, 54) + box(-60, p.y - 214, 1200, 30, p.step(0.66), 8) + [14, 1032].map(x => box(x, p.y - 520, 34, 520, p.step(0.66), 8)).join('') +
        thin(`M-600 ${p.y + 70} H1680 M-600 ${p.y + 196} H1680 ` + many(11, k => `M${540 + (k - 5) * 300} ${p.y + 14} L${n(near(p, (k - 5) * 300, 2000))} 2000`), mark(p), 6) + many(26, k => `<circle cx="${(k * 211) % 1080}" cy="${p.y + 40 + ((k * 97) % 330)}" r="5" fill="${mark(p)}"/>`)
    },
    street: (o, p) => {
      const night = o.night ?? !p.light
      const lit = night ? '#ffd978' : p.step(0.06)
      // Houses with a shop below. Their windows end above the captions; the shop front there is one plain tone.
      const house = (x, w, h, k, cols, seed) => {
        const r = Kit.random(seed)
        const ww = (w - 44) / cols
        const rows = Math.max(0, Math.floor((h - 520) / 138))
        return box(x, p.y - h, w, h + 4, p.step(k)) + box(x - 14, p.y - h - 14, w + 28, 30, p.step(k + 0.16), 6) +
          many(cols * rows, i => `<rect x="${n(x + 34 + (i % cols) * ww)}" y="${n(p.y - h + 56 + Math.floor(i / cols) * 138)}" width="${n(ww - 26)}" height="88" rx="6" fill="${r() > (night ? 0.5 : -1) ? lit : p.step(k * 0.6)}"/>`) +
          box(x + 16, p.y - 420, w - 32, 424, p.low) + box(x + 40, p.y - 370, w - 80, 140, night ? lit : p.step(0.1), 6) + many(Math.round(w / 56), i => { const g = w / Math.round(w / 56); return flat(`M${n(x + i * g)} ${p.y - 446} h${n(g)} v60 a${n(g / 2)} 26 0 0 1 ${n(-g)} 0Z`, i % 2 ? p.step(0.16) : p.warm(0.6)) }) + thin(`M${x + 44} ${p.y - 190} H${x + w - 44} V${p.y - 44} H${x + 44}Z`, mix(p.low, p.rail, 0.5), 7)
      }
      return wallAndFloor(p) + disc(640, 190, 80, night ? mix('#fff1b8', p.wall, 0.12) : p.warm(0.5)) + (night ? many(16, k => disc((k * 283) % 1080, 40 + ((k * 149) % 420), 4, '#fff6d6')) : [[250, 210, 0.9], [900, 130, 0.7]].map(([x, y, s]) => `<g transform="translate(${x} ${y}) scale(${s})" fill="${mix('#ffffff', p.wall, 0.2)}"><circle cx="-80" cy="0" r="46"/><circle cx="-18" cy="-28" r="62"/><circle cx="60" cy="-10" r="52"/><rect x="-126" y="0" width="238" height="46" rx="23"/></g>`).join('')) +
        [[-80, 300, 900], [230, 220, 1120], [430, 210, 820], [610, 230, 1000], [860, 300, 900]].map(([x, w, h], i) => box(x, p.y - h, w, h, p.step(0.12 + (i % 2) * 0.05))).join('') +
        house(300, 250, 700, 0.26, 2, 5) + house(530, 240, 610, 0.3, 2, 7) + house(-150, 420, 1130, 0.36, 3, 3) + house(770, 460, 1240, 0.4, 3, 9) + pavement(p)
    },
    office: (o, p) =>
      wallAndFloor(p) + ceiling(p) + [120, 540, 960].map(x => box(x - 130, 96, 260, 26, p.light ? '#fffdf0' : '#ffeeb0', 13)).join('') + [150, 540, 930].map(x => `<g transform="translate(${x} ${p.y - 470})">${paneFor(p, 300, 760, o)}</g>`).join('') +
      box(-600, p.y - 400, 2280, 400, p.low) + box(-600, p.y - 424, 2280, 34, p.rail) + thin(many(6, k => `M${-160 + k * 280} ${p.y - 388} V${p.y - 10}`), mix(p.low, p.rail, 0.5), 9) + [[120, 210, 150], [840, 230, 160]].map(([x, w, h]) => box(x, p.y - 470 - h, w, h, p.step(0.72), 10) + box(x + 14, p.y - 456 - h, w - 28, h - 28, p.step(0.3), 4) + box(x + w / 2 - 12, p.y - 470, 24, 48, p.step(0.72))).join('') + box(-600, p.y - 36, 2280, 36, p.rail) + tiles(p, 260),
    cafe: (o, p) =>
      wallAndFloor(p) + lowWall(p, 380, 116) +
      `<g transform="translate(815 ${p.y - 960})">${box(-220, -250, 440, 480, p.step(0.75), 16)}${box(-194, -224, 388, 428, p.step(0.92), 8)}${thin('M-146 -156 H50 M-146 -84 H96 M-146 -12 H10 M-146 60 H74 M-146 132 H40', mix(p.step(0.92), p.light ? '#ffffff' : p.wall, 0.72), 13)}${thin('M136 -156 v12 M150 -84 v12 M136 -12 v12 M150 60 v12 M136 132 v12', p.warm(0.85), 17)}</g>` +
      [0, 250].map((dy, j) => box(30, p.y - 940 + dy, 410, 24, p.step(0.6), 7) + [56, 134, 212, 290, 368].map((x, k) => ((k + j) % 5 === 3 ? box(x, p.y - 1040 + dy, 46, 100, p.step(0.4), 12) + box(x + 6, p.y - 1056 + dy, 34, 22, p.step(0.7), 6) : flat(`M${x} ${p.y - 940 + dy} v-64 h54 v64Z`, p.step((k + j) % 2 ? 0.42 : 0.66)) + thin(`M${x + 56} ${p.y - 922 + dy - 36} q24 -14 0 -30`, p.step((k + j) % 2 ? 0.42 : 0.66), 8))).join('')).join('') +
      hang(150, 230, p) + hang(540, 130, p) + hang(930, 230, p) + tiles(p),
    park: (o, p) => {
      const g1 = p.light ? mix('#8ccf7e', p.wall, 0.3) : mix('#2f6b4f', p.wall, 0.35)
      const lawn = o.floorColour ? hex(o.floorColour) : p.light ? withL(mix('#8fce7c', p.wall, 0.18), 0.74) : withL(g1, 0.36)
      const far = p.y - 400
      const tree = (x, y, s, k = 0.12) => `<g transform="translate(${x} ${y}) scale(${s})">${box(-20, -230, 40, 240, mix('#8a5c3b', p.wall, 0.3 + k))}<g fill="${mix(shade(g1), p.wall, k)}"><circle cx="-76" cy="-290" r="100"/><circle cx="74" cy="-300" r="106"/><circle cx="0" cy="-410" r="116"/></g><g fill="${mix(g1, p.wall, k)}"><circle cx="-50" cy="-330" r="70"/><circle cx="26" cy="-440" r="74"/></g></g>`
      const tuft = (x, y, s) => thin(`M${x} ${y} q${-16 * s} ${-30 * s} ${-30 * s} ${-44 * s} M${x} ${y} q0 ${-40 * s} ${4 * s} ${-64 * s} M${x} ${y} q${14 * s} ${-28 * s} ${32 * s} ${-40 * s}`, mix(lawn, '#1f5a3a', 0.42), 8 * s)
      return box(-600, -400, 2280, 2400, p.wall) + disc(770, 250, 104, p.light ? p.warm(0.45) : '#fff1b8') + [[190, 330, 1.25], [560, 170, 0.8], [960, 470, 0.9]].map(([x, y, s]) => `<g transform="translate(${x} ${y}) scale(${s})" fill="${p.light ? mix('#ffffff', p.wall, 0.15) : p.step(0.2)}"><circle cx="-80" cy="0" r="46"/><circle cx="-18" cy="-28" r="62"/><circle cx="60" cy="-10" r="52"/><rect x="-126" y="0" width="238" height="46" rx="23"/></g>`).join('') +
        flat(`M-600 ${far - 170} Q-200 ${far - 420} 200 ${far - 230} T900 ${far - 290} T1680 ${far - 220} V${far + 80} H-600Z`, mix(g1, p.wall, 0.55)) + tree(330, far + 6, 0.62, 0.34) + tree(700, far + 16, 0.7, 0.34) + flat(`M-600 ${far - 20} Q-100 ${far - 110} 380 ${far - 10} T1100 ${far - 40} T1680 ${far - 10} V2400 H-600Z`, mix(lawn, p.wall, 0.16)) +
        tree(60, far + 130, 1.45) + tree(1030, far + 170, 1.6) + flat(`M-600 ${p.y - 200} Q0 ${p.y - 290} 560 ${p.y - 210} T1680 ${p.y - 230} V2400 H-600Z`, lawn) + flat(`M-600 ${p.y + 190} Q200 ${p.y + 110} 700 ${p.y + 180} T1680 ${p.y + 150} V2400 H-600Z`, step(lawn, p.light ? -0.06 : -0.04, 1.1)) +
        [[110, p.y + 60, 0.9], [965, p.y + 84, 1], [330, p.y + 260, 1.3], [820, p.y + 320, 1.5], [70, p.y + 330, 1.6]].map(t => tuft(...t)).join('') + [[180, 250, 'accent'], [246, 300, '#fffaf0'], [905, 226, '#fffaf0'], [985, 300, 'accent'], [560, 316, '#ffd84d']].map(([x, y, c]) => many(5, k => disc(x + Math.sin(k * 1.257) * 15, p.y + y + Math.cos(k * 1.257) * 13, 10, mix(c, lawn, 0.15))) + disc(x, p.y + y, 8, '#ffcf4a')).join('')
    },
    // A house front with a sign, an awning and two glass doors: a gym, a shop, a cafe from the outside. Doors: #id-left, #id-right, centred on x (540).
    entrance: (o, p) => {
      const night = o.night ?? !p.light
      const x = o.x ?? 540
      const wallC = o.colour ? hex(o.colour) : p.step(p.light ? 0.4 : 0.3)
      const glass = night ? '#ffdf94' : mix('#d9f1f7', p.wall, 0.15)
      const fr = p.step(0.8)
      const y = p.y + 20
      const leaf = (s, k) => `<g${o.id ? ` id="${o.id}-${k}"` : ''}>${box(x + (s < 0 ? -236 : 6), y - 800, 230, 800, fr, 6)}${box(x + (s < 0 ? -210 : 32), y - 772, 178, 520, glass)}${flat(`M${x + (s < 0 ? -190 : 52)} ${y - 380} l110 -330 h40 l-110 330Z`, mix(glass, '#ffffff', 0.5))}${box(x + (s < 0 ? -210 : 32), y - 214, 178, 184, step(fr, p.light ? 0.06 : -0.06), 6)}${box(x + (s < 0 ? -42 : 26), y - 440, 16, 170, p.warm(0.8), 8)}</g>`
      const open = clamp(o.open || 0)
      return box(-600, -400, 2280, 2400, wallC) + [-1, 1].map(s => box(x + s * 1120 - 580, -400, 1160, 2400, p.step(0.16))).join('') + thin(many(34, k => `M${n(x - 500 + ((k * 389) % 960))} ${n(320 + ((k * 211) % 1180))} h56`), mix(wallC, fr, 0.22), 9) +
        [-1, 0, 1].map(s => box(x + s * 330 - 110, -60, 220, 330, fr, 8) + box(x + s * 330 - 88, -60, 176, 308, night && s ? glass : p.step(0.2)) + box(x + s * 330 - 130, 262, 260, 26, p.step(0.6), 6)).join('') +
        [-1, 1].map(s => box(x + s * 392 - 112, y - 800, 224, 560, fr, 6) + box(x + s * 392 - 88, y - 776, 176, 512, glass) + box(x + s * 392 - 124, y - 246, 248, 246, p.low) + box(x + s * 392 - 130, y - 256, 260, 26, p.rail, 6)).join('') + box(x - 246, y - 810, 492, 810, night ? '#ffe9b0' : p.step(0.5)) + box(x - 246, y - 270, 492, 270, p.step(p.light ? 0.7 : 0.36)) +
        `<g transform="translate(${n(-180 * open)} 0)">${leaf(-1, 'left')}</g><g transform="translate(${n(180 * open)} 0)">${leaf(1, 'right')}</g>` +
        many(8, k => flat(`M${x - 528 + k * 132} ${y - 960} h132 v120 a66 50 0 0 1 -132 0Z`, k % 2 ? mix('#ffffff', p.wall, 0.12) : hex('accent'))) + box(x - 528, y - 980, 1056, 28, shade('accent')) +
        solid(rr(x - 310, y - 1200, 620, 184, 24), '#fffaf0', { shade: 11 }) + lettering(o.sign || 'OPEN', { x, y: y - 1105, size: Math.min(118, 830 / Math.max(4, String(o.sign || 'OPEN').length)), color: 'line' }) +
        pavement(p, y) + flat(`M${x - 236} ${y + 14} H${x + 236} L${x + 330} ${y + 150} H${x - 330}Z`, night ? mix(p.floor, '#ffdf94', 0.3) : mix(p.floor, 'second', 0.3)) + (o.rain ? thin(many(40, k => `M${(k * 173) % 1080} ${40 + ((k * 311) % 1840)} l-18 70`), mix('#ffffff', p.wall, 0.35), 6) : '')
    },
    roof: (o, p) => {
      const r = Kit.random('stars')
      return box(-600, -400, 2280, 2400, p.wall) + many(60, () => disc(-200 + r() * 1480, -60 + r() * 900, 2.5 + r() * 4, p.light ? p.step(0.3) : '#fff6d6')) + disc(790, 300, 126, p.light ? p.warm(0.5) : '#fff1b8') +
        [[-140, 240, 560], [70, 190, 860], [240, 230, 640], [440, 170, 980], [590, 250, 700], [800, 190, 900], [960, 320, 620]].map(([x, w, h], k) => box(x, p.y - h, w, h, p.step(0.2 + (k % 3) * 0.07)) + (k % 3 === 1 ? thin(`M${x + w / 2} ${p.y - h} v-110`, p.step(0.4), 9) : '') + many(12, i => (r() > 0.42 ? `<rect x="${x + 26 + (i % 2) * (w / 2 - 8)}" y="${n(p.y - h + 40 + Math.floor(i / 2) * 84)}" width="${n(w / 2 - 48)}" height="44" rx="5" fill="${p.light ? p.step(0.08) : '#ffd978'}"/>` : ''))).join('') +
        box(-600, p.y - 270, 2280, 280, p.low) + thin(many(20, k => `M${-540 + k * 120 + (k % 2) * 30} ${p.y - 190 + (k % 3) * 60} h64`), mix(p.low, p.rail, 0.3), 9) + box(-600, p.y - 300, 2280, 44, p.rail) + box(-600, p.y, 2280, 1300, p.floor) + box(-600, p.y, 2280, 14, p.edge) + tiles(p, 260)
    },
    // Looking straight down on a bed. Put the person at y 1770, size 1350, pose "lie", and Kit.front("blanket") over them.
    bed: (o, p) => {
      const sheet = p.light ? mix('#ffffff', p.wall, 0.35) : withL(mix(p.wall, 'second', 0.35), 0.46)
      return box(-600, -400, 2280, 2400, p.floor) + thin(many(14, k => `M${-520 + k * 160} -100 V2000`), mark(p), 5) + box(20, 90, 1040, 2000, p.step(0.55), 50) + box(-6, 60, 1092, 130, p.step(0.72), 40) + box(66, 210, 948, 1900, sheet, 44) + thin('M150 1230 q70 -40 46 -140 M936 1200 q-60 -30 -34 -120', shade(sheet), 9) + `<g transform="translate(540 870) scale(3.1 3.7)">${THINGS.pillow.draw({ colour: p.light ? '#ffffff' : mix(sheet, '#ffffff', 0.45) })}</g>`
    },
    // Sitting up in bed, seen from its foot. The person sits at x 440, y 1745, size 1450, pose "sitfront"; then Kit.front("blanket"). Things stand on the nightstand at 960, 1180.
    inbed: (o, p) => {
      const head = p.step(0.62)
      const stand = p.step(0.5)
      const pillow = (x, k) => `<g transform="translate(${x} 1330) scale(1.72 2.5)">${THINGS.pillow.draw({ colour: p.light ? '#ffffff' : mix(p.wall, '#ffffff', 0.72) })}</g>`
      return wallAndFloor(p) + ceiling(p) + lowWall(p) + `<g transform="translate(${o.window ?? 860} 860)">${paneFor(p, 320, 560, o)}</g>` + planks(p) +
        `<g transform="translate(170 400)">${box(-120, -170, 240, 300, p.step(0.34), 10)}${box(-94, -144, 188, 248, p.step(0.1))}${flat('M-94 104 V40 L-22 -34 L32 42 L56 16 L94 62 V104Z', p.step(0.4))}</g>` +
        box(850, 1180, 290, 560, stand, 16) + box(828, 1166, 336, 40, step(stand, 0.07), 12) + [1270, 1500].map(y => box(882, y, 230, 190, step(stand, p.light ? -0.04 : 0.05), 10) + box(966, y + 80, 62, 18, p.step(0.85), 9)).join('') + thin('M876 1740 V1790 M1100 1740 V1790', p.step(0.75), 22) +
        flat('M30 1900 V860 Q30 720 170 720 H690 Q822 720 822 860 V1900Z', head) + flat('M74 1900 V880 Q74 768 182 768 H676 Q778 768 778 880 V1900Z', step(head, p.light ? 0.05 : -0.05)) + pillow(216) + pillow(590)
    },
    // Looking at the driver through the windscreen, the car seen from the front. The person sits at y 1800, size 1650, pose "drive", holding "wheel"; then Kit.front("dashboard").
    car: (o, p) => {
      const body = o.colour ? hex(o.colour) : p.step(p.light ? 0.78 : 0.5)
      return box(-600, -400, 2280, 2400, p.wall) + [[-60, 170, 900], [90, 150, 1200], [860, 160, 1160], [1000, 200, 940]].map(([x, w, h], k) => box(x, 1400 - h, w, h, p.step(0.14 + (k % 2) * 0.08))).join('') + flat('M-40 1420 L118 190 Q138 90 270 84 H810 Q942 90 962 190 L1120 1420Z', body) + flat('M70 1400 L186 250 Q198 176 280 170 H800 Q882 176 894 250 L1010 1400Z', p.wall) +
        [-1, 1].map(s => `<g transform="translate(${540 + s * 540} 1190) scale(${s} 1)">${flat('M-60 40 Q-70 -56 10 -62 H110 V90 H0 Q-52 90 -60 40Z', shade(body))}</g>`).join('') +
        (o.view || flat('M110 900 H970 V1400 H70Z', p.step(0.18)) + box(200, 480, 130, 440, p.step(0.2)) + box(350, 600, 150, 320, p.step(0.14)) + box(770, 430, 130, 490, p.step(0.2))) +
        flat('M210 1500 C206 1180 226 960 306 880 H774 C854 960 874 1180 870 1500Z', p.step(0.62)) + flat('M386 890 V770 Q390 724 442 724 H638 Q690 724 694 770 V890Z', p.step(0.7)) + box(440, 200, 200, 62, p.step(0.75), 28)
    },
    stage: (o, p) => {
      const back = p.light ? p.step(0.55) : p.wall
      const cloth = mix('accent', p.light ? '#7a1f3a' : p.wall, p.light ? 0.3 : 0.45)
      const lamp = p.light ? step(back, 0.1) : p.step(0.2)
      return box(-600, -400, 2280, p.y + 402, back) + flat(`M400 -100 H680 L1010 ${p.y + 100} H70Z`, lamp) + box(-600, p.y, 2280, 1300, p.floor) + box(-600, p.y, 2280, 14, p.edge) + planks(p) + disc(540, p.y + 104, 470, mix(p.floor, '#ffffff', p.light ? 0.4 : 0.16), 88) +
        [-1, 1].map(s => `<g transform="translate(${540 + s * 540} 0) scale(${s} 1)">${flat(`M-190 -40 C-150 500 -210 900 -150 ${p.y + 60} H600 V-40Z`, cloth)}${thin(`M-130 60 C-96 520 -150 900 -100 ${p.y + 50} M-62 60 C-30 520 -76 900 -44 ${p.y + 50} M0 60 V${p.y + 50}`, shade(cloth), 16)}</g>`).join('') + many(8, k => flat(`M${-60 + k * 150} -40 h150 v150 a75 60 0 0 1 -150 0Z`, k % 2 ? shade(cloth) : cloth)) +
        box(-600, p.y + 236, 2280, 900, step(p.floor, p.light ? -0.16 : -0.09)) + box(-600, p.y + 222, 2280, 26, p.edge) + many(8, k => { const c = step(p.floor, p.light ? -0.36 : -0.17); const x = 40 + k * 146; const y = 1900 + (k % 2) * 26; return disc(x, y, 50, c) + disc(x, y + 110, 92, c, 60) })
    },
    // Rings, not rays: rays behind a person read as the Rising Sun flag to many people. Scaling #id-rings by 1.4884 loops without a seam. o.at = [x, y]
    burst: (o, p) => { const [x, y] = o.at || [540, 720]; const wall = o.colour ? hex(o.colour) : p.wall; const tint = o.ring ? hex(o.ring) : o.colour || p.light ? mix(wall, 'accent', 0.2) : p.step(0.28); return box(-600, -400, 2280, 2400, wall) + `<g${o.id ? ` id="${o.id}-rings"` : ''}>${Array.from({ length: 18 }, (_, k) => `<circle cx="${x}" cy="${y}" r="${n(90 * 1.22 ** (17 - k))}" fill="${k % 2 ? wall : tint}"/>`).join('')}</g>` },
  }
  /** A window in the wall. When the place has an id it holds both skies, and #<id>-night can be faded in or out. */
  function paneFor(p, W, H, o) {
    const night = o.night ?? !p.light
    const fr = p.light ? mix('#ffffff', p.wall, 0.25) : p.step(0.5)
    const day = () => { const sky = o.sky && !night ? hex(o.sky) : mix('#c9ebff', p.wall, 0.18); return box(-W / 2, -H, W, H, sky) + `<circle cx="${n(W * 0.2)}" cy="${n(-H * 0.7)}" r="${n(W * 0.12)}" fill="${mix('#ffd24a', p.wall, 0.15)}"/>` + flat(`M${-W / 2} ${n(-H * 0.2)} Q${n(-W * 0.2)} ${n(-H * 0.36)} ${n(W * 0.1)} ${n(-H * 0.2)} T${W / 2} ${n(-H * 0.24)} V0 H${-W / 2}Z`, mix(p.light ? p.step(0.3) : '#7fb58a', sky, 0.3)) }
    const dark = () => { const sky = o.sky && night ? hex(o.sky) : mix('#1c2a5e', p.wall, 0.25); return box(-W / 2, -H, W, H, sky) + `<circle cx="${n(W * 0.2)}" cy="${n(-H * 0.74)}" r="${n(W * 0.1)}" fill="#fff1b8"/>` + [[-0.3, 0.84], [-0.14, 0.62], [-0.36, 0.36], [0.34, 0.36], [0.04, 0.9]].map(([x, y]) => `<circle cx="${n(W * x)}" cy="${n(-H * y)}" r="4" fill="#fff6d6"/>`).join('') }
    const skies = o.id ? `<g id="${o.id}-day">${day()}</g><g id="${o.id}-night" opacity="${night ? 1 : 0}">${dark()}</g>` : night ? dark() : day()
    const rain = o.rain ? thin(Array.from({ length: 16 }, (_, k) => `M${n(-W / 2 + 14 + ((k * 67) % (W - 20)))} ${n(-H + 20 + ((k * 131) % (H - 70)))} l-9 34`).join(' '), mix(night ? '#1c2a5e' : '#c9ebff', '#ffffff', 0.5), 5) : ''
    return box(-W / 2 - 22, -H - 22, W + 44, H + 44, fr, 10) + skies + rain + box(-7, -H, 14, H, fr) + box(-W / 2, -H / 2 - 7, W, 14, fr) + box(-W / 2 - 44, 0, W + 88, 28, fr, 8)
  }

  /** A place that fills the frame. name: room, bedroom, kitchen, gym, street, office, cafe, park, roof, bed, car, stage, door, burst, plain. */
  Kit.place = function (name, o = {}) {
    const make = PLACES[name]
    if (!make) throw new Error(`Kit.place has no "${name}". It has: ${Object.keys(PLACES).join(', ')}.`)
    return `<g${o.id ? ` id="${o.id}"` : ''}>${make(o, tones(o))}</g>`
  }

  // What stands between us and the person. It gives depth, hides the legs, and goes down to the lower edge with things of its own.
  // Its front, where the captions stand, is one middle tone. o.y is its upper edge.
  const FRONTS = {
    counter: (o, p) => {
      const y = o.y ?? 1290
      const c = o.colour ? hex(o.colour) : p.light ? step(withL('second', 0.6), 0, 0.8) : withL(mix('second', p.wall, 0.4), 0.42)
      return box(-600, y + 40, 2280, 1200, c) + box(-600, y + 60, 2280, 30, shade(c)) + thin(many(14, k => `M${-330 + k * 134} ${y + 110} V${y + 500}`), mix(c, shade(c), 0.7), 7) + box(-600, y + 520, 2280, 600, shade(c)) + box(-600, y + 500, 2280, 24, Kit.lighter(c, 0.16)) + solid(rr(-620, y, 2320, 72, 14), Kit.lighter(WOOD, 0.1), { shade: 17 }) +
        (o.stools === false ? '' : [190, 890].map(x => THINGS_at('stool', x, y + 700, 1.75, { colour: mix('second', p.wall, 0.15) })).join(''))
    },
    desk: (o, p) => {
      const y = o.y ?? 1290
      const c = o.colour ? hex(o.colour) : p.light ? '#c08a58' : withL(mix(WOOD, p.wall, 0.45), 0.42)
      const d = mix(c, '#3b1d63', 0.16)
      const drawer = (x, k) => box(x, y + 96 + k * 176, 250, 152, d, 12) + box(x + 88, y + 160 + k * 176, 74, 18, Kit.lighter(c, 0.3), 9)
      return box(-600, y + 20, 2280, 1200, c) + box(-600, y + 34, 2280, 26, shade(c)) + box(204, y + 90, 672, 1000, d, 10) + box(204, y + 90, 672, 22, shade(d)) + [0, 1, 2, 3].map(k => drawer(-76, k) + drawer(906, k)).join('') + line(`M-600 ${y} H1680`, { w: 30 }) + box(-600, y - 8, 2280, 48, Kit.lighter(c, 0.2)) +
        (o.bag === false ? '' : THINGS_at('bag', 700, y + 640, 1.5, { colour: mix('second', p.wall, 0.12) }))
    },
    blanket: (o, p) => {
      const y = o.y ?? 1300
      const c = o.colour ? hex(o.colour) : p.light ? step(withL('second', 0.62), 0, 0.85) : withL(mix('second', p.wall, 0.25), 0.43)
      const patch = many(30, k => { const i = k % 5; const j = Math.floor(k / 5); return (i + j) % 2 ? '' : flat(`M${-20 + i * 224} ${y + 104 + j * 150 + (i % 2) * 10} h224 v150 h-224Z`, mix(c, shade(c), 0.42)) })
      return solid(`M10 ${y + 44} C190 ${y - 34} 370 ${y + 28} 540 ${y} C710 ${y - 28} 890 ${y + 32} 1070 ${y + 44} L1100 2000 H-20Z`, c, { shade: 24, inside: patch + thin(`M230 ${y + 120} Q196 ${y + 360} 250 ${y + 640} M836 ${y + 110} Q884 ${y + 340} 830 ${y + 640}`, shade(c), 9) + flat(`M-20 ${y - 40} H1100 V${y + 96} C890 ${y + 84} 710 ${y + 40} 540 ${y + 70} C370 ${y + 98} 190 ${y + 36} -20 ${y + 110}Z`, Kit.lighter(c, 0.35)) })
    },
    dashboard: (o, p) => {
      const c = o.colour ? hex(o.colour) : withL(p.step(0.6), p.light ? 0.5 : 0.26)
      const body = o.car ? hex(o.car) : p.step(p.light ? 0.78 : 0.5)
      return solid('M-80 1292 C200 1222 880 1222 1160 1292 V1460 H-80Z', c, { shade: 0 }) + thin('M704 1290 H900 M744 1322 H860', Kit.lighter(c, 0.2), 12) + solid('M-90 1384 C160 1324 920 1324 1170 1384 V2000 H-90Z', body, { shade: 0 }) + line('M470 1356 L170 1318 M930 1358 L640 1324', { w: 15 }) +
        flat('M-90 1700 C240 1660 840 1660 1170 1700 V2000 H-90Z', shade(body)) + thin('M150 1400 C120 1500 96 1580 90 1670 M930 1400 C960 1500 984 1580 990 1670', shade(body), 12) + solid(rr(310, 1764, 460, 220, 46), step(shade(body), -0.2), { shade: 0, inside: thin('M300 1816 H780 M300 1866 H780 M300 1916 H780', shade(body), 11) }) + [126, 954].map(x => solid(oval(x, 1822, 108, 78), '#fff1b8', { shade: 14 })).join('')
    },
    hedge: (o, p) => {
      const y = o.y ?? 1330
      const c = o.colour ? hex(o.colour) : p.light ? '#64a866' : '#2c5f49'
      const leaf = (x, dy, s) => `M${x} ${y + dy} q${26 * s} ${-34 * s} ${58 * s} ${-14 * s} M${x + 76 * s} ${y + dy + 10} q${26 * s} ${-30 * s} ${52 * s} ${-8 * s}`
      return merge([...Array.from({ length: 11 }, (_, k) => ({ x: -100 + k * 128, y: y + (k % 2) * 24, rx: 108 })), { d: `M-200 ${y + 20} H1300 V2100 H-200Z` }], c) + thin([[70, 60, 1.1], [820, 50, 1.2], [30, 260, 1.2], [860, 280, 1.2], [180, 420, 1.3], [560, 400, 1.3], [900, 480, 1.3], [40, 560, 1.4], [420, 560, 1.4]].map(l => leaf(...l)).join(' '), shade(c), 12) + [[120, 380], [930, 400], [330, 520], [720, 500], [1010, 210], [40, 190]].map(([x, dy]) => many(5, k => disc(x + Math.sin(k * 1.257) * 22, y + dy + Math.cos(k * 1.257) * 22, 17, hex('#fffaf0'))) + disc(x, y + dy, 13, '#ffcf4a')).join('')
    },
    // A low wall to lean on, under a close shot: its top is below the captions.
    ledge: (o, p) => { const y = o.y ?? 1620; const c = o.colour ? hex(o.colour) : p.floor; return box(-600, y + 40, 2280, 1200, c) + box(-600, y + 60, 2280, 28, shade(c)) + thin(`M-600 ${y + 190} H1680 M150 ${y + 92} V${y + 190} M560 ${y + 92} V${y + 190} M930 ${y + 92} V${y + 190} M340 ${y + 194} V2000 M760 ${y + 194} V2000`, p.edge, 7) + solid(rr(-620, y, 2320, 68, 14), Kit.lighter(c, p.light ? 0.3 : 0.14), { shade: 16 }) },
  }
  /** A thing in a front piece, in the pen that fits its size. */
  const THINGS_at = (name, x, y, s, o) => { const before = pen; pen = Math.pow(1 / s, 0.45); const art = THINGS[name].draw(o); pen = before; return `<g transform="translate(${n(x)} ${n(y)}) scale(${s})">${art}</g>` }
  Kit.front = function (name, o = {}) {
    if (!FRONTS[name]) throw new Error(`Kit.front has no "${name}". It has: ${Object.keys(FRONTS).join(', ')}.`)
    return `<g${o.id ? ` id="${o.id}"` : ''}>${FRONTS[name](o, tones(o))}</g>`
  }

  /** Light as a flat shape with a hard edge. from: "window" | "top" | "left", or points of your own. */
  Kit.beam = (o = {}) => {
    const d = o.d || { window: 'M75 620 L405 620 L1000 1720 L330 1720Z', top: 'M420 -40 H660 L960 1700 H120Z', left: 'M-40 240 V660 L1120 1720 H600Z', right: 'M1120 240 V660 L-40 1720 H480Z' }[o.from || 'window']
    return `<path${o.id ? ` id="${o.id}"` : ''} d="${d}" fill="${hex(o.colour || '#ffe9a8')}" opacity="${o.strength ?? (colours().light ? 0.5 : 0.2)}"/>`
  }

  /** Lines that shoot out from a point: a hit, a shout, a surprise. Give it an id and scale it up from 0. */
  Kit.bang = (o = {}) => { const r = Kit.random(o.id || 'bang'); const k = o.rays || 12; const s = o.size ?? 300; return `<g${o.id ? ` id="${o.id}"` : ''}><path d="${Array.from({ length: k * 2 }, (_, i) => { const a = (Math.PI * i) / k; const q = i % 2 ? s * 0.58 : s * (0.86 + r() * 0.24); return `${i ? 'L' : 'M'}${n((o.x ?? 540) + Math.cos(a) * q)} ${n((o.y ?? 600) + Math.sin(a) * q)}` }).join(' ')}Z" fill="${hex(o.colour || '#ffd84d')}" stroke="${colours().line}" stroke-width="16" stroke-linejoin="round"/>${o.text ? lettering(o.text, { x: o.x ?? 540, y: (o.y ?? 600) + 6, size: o.textSize || s * 0.42, weight: 900, rot: o.rot ?? -6 }) : ''}</g>` }

  /** Rain, snow or confetti over the whole picture. Put it in the stage, then let it fall with Kit.fall(tl, "#id"). */
  Kit.weather = (kind, o = {}) => {
    const r = Kit.random(o.id || kind)
    const p = tones({})
    const bits = Array.from({ length: o.amount ?? (kind === 'rain' ? 46 : 40) }, () => {
      const x = r() * 1240 - 80
      const y = r() * 1920
      if (kind === 'snow') return dy => `<circle cx="${n(x)}" cy="${n(y + dy)}" r="${n(6 + (x % 9))}"/>`
      if (kind === 'confetti') { const c = ['accent', 'second', '#ffd84d', '#fffaf0'][Math.floor(r() * 4)]; const a = Math.floor(r() * 180); return dy => `<rect x="${n(x)}" y="${n(y + dy)}" width="24" height="14" rx="3" fill="${hex(c)}" transform="rotate(${a} ${n(x + 12)} ${n(y + dy + 7)})"/>` }
      const l = 40 + r() * 34
      return dy => `<path d="M${n(x)} ${n(y + dy)} l${n(-l * 0.2)} ${n(l)}"/>`
    })
    const paint = kind === 'rain' ? `fill="none" stroke="${p.light ? mix(p.wall, '#3f6fa8', 0.45) : mix(p.wall, '#dff0ff', 0.55)}" stroke-width="6" stroke-linecap="round"` : `fill="#ffffff"`
    return `<g${o.id ? ` id="${o.id}"` : ''} data-kind="${kind}" ${paint}>${bits.map(b => b(0) + b(-1920)).join('')}</g>`
  }
  Kit.fall = function (tl, selector, at = 0, seconds) {
    const el = document.querySelector(selector.startsWith('#') ? selector : `#${selector}`)
    const loop = seconds ?? { rain: 0.85, snow: 7, confetti: 3.4 }[el?.getAttribute('data-kind')] ?? 1
    const length = Kit.said(String(selector).replace('#', '').split('-')[0]).length + 1
    const w = { get t() { return 0 }, set t(v) { el.setAttribute('transform', `translate(0 ${n(((v / loop) % 1) * 1920)})`) } }
    tl.set(el, { visibility: at > 0 ? 'hidden' : 'visible' }, 0)
    if (at > 0) tl.set(el, { visibility: 'visible' }, at)
    tl.fromTo(w, { t: 0 }, { t: length, duration: length, ease: 'none', immediateRender: false }, 0)
    return tl
  }

  // ------------------------------------------------------------------ the stage

  /** Puts the whole drawing on the screen: everything in one group (#<scene>-cam) for the camera, paper grain on top. o: { tint, strength } */
  Kit.stage = function (scene, art, o = {}) {
    const el = document.getElementById(`${scene}-art`)
    if (!el) throw new Error(`There is no <svg id="${scene}-art">.`)
    const tint = o.tint ? `<rect width="1080" height="1920" fill="${hex(o.tint)}" opacity="${o.strength ?? 0.35}" style="mix-blend-mode:multiply"/>` : ''
    // The lower part lies in a soft shade of the wall colour, so that white captions read on a sheet, a shirt or a light floor too.
    const p = tones({})
    const stops = p.light ? [0, 0.62, 0.62, 0.44, 0.38] : [0, 0.44, 0.44, 0.24, 0.2]
    const low = o.shade === false ? '' : `<linearGradient id="${scene}-low" x1="0" y1="0" x2="0" y2="1">${stops.map((v, i) => `<stop offset="${[0, 0.25, 0.52, 0.68, 1][i]}" stop-color="${p.light ? step(withL(p.wall, 0.6), 0, 1.3) : colours().line}" stop-opacity="${v}"/>`).join('')}</linearGradient><rect y="1170" width="1080" height="750" fill="url(#${scene}-low)" style="mix-blend-mode:multiply"/>`
    // One camera group is enough when the drawing already brings its own.
    const cam = art.includes(`id="${scene}-cam"`) ? art : `<g id="${scene}-cam">${art}</g>`
    el.innerHTML = `<defs><pattern id="${scene}-grain" width="360" height="360" patternUnits="userSpaceOnUse"><image href="lib/cartoon/grain.png" width="360" height="360"/></pattern></defs><g id="${scene}-shot">${cam}</g>${tint}${low}<g id="${scene}-iris"></g>${o.grain === false ? '' : `<rect width="1080" height="1920" fill="url(#${scene}-grain)" opacity="${o.grain ?? 1}" style="mix-blend-mode:multiply"/>`}`
    return el
  }

  // The camera of the kit measures an SVG group from its own corner. Here it is measured from the corner of the frame.
  const flatCamera = Kit.camera
  Kit.camera = function (tl, selector, keys) {
    const el = document.querySelector(selector)
    if (!el || !(el instanceof SVGElement)) return flatCamera(tl, selector, keys)
    const state = { t: 0 }
    const list = keys.map(k => ({ x: 540, y: 960, zoom: 1, ...k })).sort((a, b) => a.at - b.at)
    const set = t => {
      let v = list[0]
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1]
        const b = list[i]
        if (t <= a.at) break
        const u = clamp((t - a.at) / Math.max(0.03, b.at - a.at))
        const e = gsap.parseEase(b.ease || 'power2.inOut')(u)
        v = { x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), zoom: lerp(a.zoom, b.zoom, e) }
      }
      // Never show the edge of the paper when zoomed in.
      const z = v.zoom
      el.setAttribute('transform', `translate(${n(540 - v.x * z)} ${n(960 - v.y * z)}) scale(${Math.round(z * 1e4) / 1e4})`)
    }
    const end = Math.max(...list.map(k => k.at)) + 0.01
    tl.fromTo({ get t() { return state.t }, set t(v) { state.t = v; set(v) } }, { t: 0 }, { t: end, duration: end, ease: 'none', immediateRender: false }, 0)
    set(0)
  }
  // ------------------------------------------------------------------ arrivals and cuts

  /** Something arrives: "pop" grows out of its foot, "drop" falls and squashes, "slide" comes from the side it is nearest to. */
  Kit.pop = function (tl, selector, at, o = {}) {
    const el = document.querySelector(selector.startsWith('#') ? selector : `#${selector}`)
    if (!el) throw new Error(`There is no ${selector} to bring in.`)
    const t = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(el.firstElementChild?.getAttribute('transform') || '') || [0, 540, 960]
    const x = Number(o.x ?? t[1])
    const y = Number(o.y ?? t[2])
    const svgOrigin = `${x} ${y}`
    tl.set(el, { visibility: 'hidden' }, 0).set(el, { visibility: 'visible' }, Math.max(0.001, at))
    if (o.how === 'drop') {
      tl.fromTo(el, { y: -y - 200, svgOrigin }, { y: 0, svgOrigin, duration: 0.26, ease: 'power2.in', immediateRender: false }, at)
      tl.fromTo(el, { scaleX: 1.22, scaleY: 0.74, svgOrigin }, { scaleX: 1, scaleY: 1, svgOrigin, duration: 0.55, ease: 'elastic.out(1,.42)', immediateRender: false }, at + 0.26)
    } else if (o.how === 'slide') tl.fromTo(el, { x: x < 540 ? -x - 500 : 1580 - x }, { x: 0, duration: o.seconds ?? 0.5, ease: 'back.out(1.1)', immediateRender: false }, at)
    else tl.fromTo(el, { scale: 0.01, rotation: o.spin ?? -8, svgOrigin }, { scale: 1, rotation: 0, svgOrigin, duration: o.seconds ?? 0.42, ease: 'back.out(2)', immediateRender: false }, at)
    return tl
  }
  /** And goes again. */
  Kit.gone = function (tl, selector, at) {
    const el = document.querySelector(selector.startsWith('#') ? selector : `#${selector}`)
    tl.to(el, { scale: 0.01, duration: 0.16, ease: 'back.in(2)' }, at).set(el, { visibility: 'hidden' }, at + 0.17)
    return tl
  }

  /** How a scene begins or ends. how: "left" | "right" | "up" | "down" (we travel that way: the picture sweeps past), "zoom", "iris".
   *  o: { x, y } the point it is about, seconds, at, rest (an iris that stays open this wide, for the last picture). */
  Kit.enter = (tl, scene, how, o = {}) => sweep(tl, scene, how, o, true)
  Kit.exit = (tl, scene, how, o = {}) => sweep(tl, scene, how, o, false)
  const sweeps = new Map()
  function sweep(tl, scene, how, o, enter) {
    const shot = document.getElementById(`${scene}-shot`)
    const iris = document.getElementById(`${scene}-iris`)
    if (!shot || !iris) throw new Error('Call Kit.stage before Kit.enter and Kit.exit.')
    const both = sweeps.get(shot) || { in: ['', ''], out: ['', ''] }
    sweeps.set(shot, both)
    const length = Kit.said(scene).length
    const d = o.seconds ?? (how === 'iris' ? (enter ? 0.5 : 0.85) : 0.2)
    const from = o.at ?? (enter ? 0 : length - d)
    const x = o.x ?? 540
    const y = o.y ?? 660
    const [sx, sy] = { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1] }[how] || [0, 0]
    const paint = tones({}).light ? tones({}).floor : colours().line
    let last = 0
    const state = { get t() { return last }, set t(v) {
      last = v
      const u = enter ? 1 - (1 - v) ** 3 : v ** 3
      let move = ''
      let ring = ''
      if (enter ? v < 1 : v > 0) {
        if (how === 'iris') {
          // Closing, it waits a moment on the face before it shuts.
          const rest = o.rest ?? 0
          const tight = Math.max(rest, 250 + rest * 0.4)
          const r = enter ? 1400 * v ** 2.2 : v < 0.5 ? lerp(1400, tight, 1 - (1 - v / 0.5) ** 2.6) : rest ? lerp(tight, rest, Math.min(1, (v - 0.5) / 0.3)) : v < 0.72 ? 250 : 250 * (1 - (v - 0.72) / 0.28)
          ring = `<path fill-rule="evenodd" fill="${paint}" d="M-20 -20H1100V1940H-20Z ${oval(x, y, Math.max(0.1, r), Math.max(0.1, r))}"/>${r > 4 ? `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="none" stroke="${colours().line}" stroke-width="18"/>` : ''}`
        } else if (how === 'zoom') {
          const z = enter ? lerp(2.4, 1, u) : lerp(1, 5, u)
          move = `translate(${n(x - x * z)} ${n(y - y * z)}) scale(${Math.round(z * 1e3) / 1e3})`
        } else move = `translate(${n(sx * 1080 * (enter ? u - 1 : u))} ${n(sy * 1920 * (enter ? u - 1 : u))})`
      }
      both[enter ? 'in' : 'out'] = [move, ring]
      shot.setAttribute('transform', `${both.in[0]} ${both.out[0]}`.trim())
      iris.innerHTML = both.in[1] || both.out[1]
    } }
    tl.fromTo(state, { t: 0 }, { t: 1, duration: d, ease: 'none', immediateRender: false }, from)
    if (enter) state.t = 0
    return tl
  }

  Kit.things = Object.keys(THINGS)
  Kit.poses = Object.keys(POSES)
  Kit.faces = Object.keys(FACES)
  Kit.feelings = Object.keys(EMOTES)

  // The hand-made font for signs in the picture.
  const css = document.createElement('style')
  css.textContent = '@font-face{font-family:"Grandstander";src:url("fonts/Grandstander.ttf");font-weight:100 900}'
  document.head.appendChild(css)
  if (document.fonts && document.fonts.load) document.fonts.load('800 80px "Grandstander"').catch(() => {})
})()
