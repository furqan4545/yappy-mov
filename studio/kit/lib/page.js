// What the stage (board.js) needs to know about the picture of a page: where a text, a field or a button is, and where every letter of
// something typed stands, so that it can appear letter by letter.
(function () {
  const Page = (window.Page = {})
  const { abs, min, max, round, log } = Math
  const clamp = (v, a = 0, b = 1) => min(b, max(a, v))
  const rgb = hex => [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16))
  const hexOf = c => '#' + c.map(v => round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')

  const FIELD = /^(input|textarea|field|searchbox|combobox)/i
  const bare = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

  /** Finds a place by its text: the same text first, then one that begins with it, then one that has it inside. The smallest wins. */
  function look(real, n, spot, nth = 1) {
    if (Array.isArray(spot)) return { x: spot[0], y: spot[1], w: spot[2], h: spot[3], text: '', tag: 'hand' }
    if (spot && typeof spot === 'object') return { tag: 'hand', text: '', ...spot }
    const spots = real.states[n]?.spots || []
    if (spot === 'field') return spots.filter(s => FIELD.test(s.tag)).sort((a, b) => b.w - a.w)[0]
    const want = bare(spot)
    for (const fits of [t => t === want, t => t.startsWith(want), t => ` ${t} `.includes(` ${want} `), t => t.includes(want)]) {
      let hits = spots.filter(s => fits(bare(s.text))).sort((a, b) => a.w * a.h - b.w * b.h)
      // "show" is a phrase somewhere in a text. A button, a field or a line that says just this comes before it.
      const own = hits.filter(s => s.tag !== 'show')
      if (own.length) hits = own
      // The word on a button and the button itself are one place: the button counts.
      if (hits.length) {
        const tops = [...hits].sort((a, b) => a.y - b.y || a.x - b.x)
        const one = nth > 1 ? tops[min(nth, tops.length) - 1] : hits[0]
        return spots.find(s => /^(button|a)$/i.test(s.tag) && s !== one && bare(s.text) === bare(one.text) && s.x <= one.x + 1 && s.y <= one.y + 1 && s.x + s.w >= one.x + one.w - 1 && s.y + s.h >= one.y + one.h - 1) || one
      }
    }
  }
  /** The same, but says what there is when nothing fits. */
  function must(real, n, spot, nth) {
    const states = n === undefined ? real.states.map((_, k) => k) : [n]
    for (const k of states) {
      const hit = look(real, k, spot, nth)
      if (hit) return hit
    }
    const there = [...new Set(states.flatMap(k => (real.states[k]?.spots || []).map(s => s.text)))].filter(Boolean).map(s => `"${s.slice(0, 40)}"`).slice(0, 40).join(', ')
    throw new Error(`"${spot}" is not on "${real.id}"${n === undefined ? '' : ` in state ${n}`}. There is: ${there || 'no text at all'}. Or give the place by hand: { x, y, w, h } in the page's own dots.`)
  }

  const photos = new Map()
  /** A picture that is loaded once and can be read. */
  function photo(file, then) {
    let p = photos.get(file)
    if (!p) {
      p = { ready: false, waiting: [] }
      p.img = new Image()
      p.img.onload = () => {
        p.ready = true
        p.waiting.splice(0).forEach(f => f())
      }
      p.img.src = file
      photos.set(file, p)
    }
    if (p.ready) then?.()
    else if (then) p.waiting.push(then)
    return p
  }
  function pixels(p, W, x, y, w, h) {
    try {
      const k = p.img.naturalWidth / W
      const c = document.createElement('canvas')
      c.width = max(1, round(w * k))
      c.height = max(1, round(h * k))
      const g = c.getContext('2d', { willReadFrequently: true })
      g.drawImage(p.img, round(x * k), round(y * k), c.width, c.height, 0, 0, c.width, c.height)
      return { d: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height, k }
    } catch {
      return null
    }
  }
  /** The colour most of these pixels have. */
  function common(px, from = 0, to = px.h, step = 3) {
    const count = new Map()
    let best = 0
    let win = '#ffffff'
    for (let y = from; y < to; y += step)
      for (let x = 0; x < px.w; x += step) {
        const i = (y * px.w + x) * 4
        const key = ((px.d[i] >> 2) << 12) | ((px.d[i + 1] >> 2) << 6) | (px.d[i + 2] >> 2)
        const n = (count.get(key) || 0) + 1
        count.set(key, n)
        if (n > best) {
          best = n
          win = hexOf([px.d[i], px.d[i + 1], px.d[i + 2]])
        }
      }
    return win
  }
  const facts = new Map()
  const once = (key, p, make, otherwise) => {
    if (!p.ready) return otherwise
    if (!facts.has(key)) facts.set(key, make() ?? otherwise)
    return facts.get(key)
  }
  /** Where the letters of a typed text stand in the picture. xs[n] is the right end of the first n letters. */
  const letters = (file, W, r, text) => {
    const guess = () => {
      const w = min(r.w - 12, text.length * 8.2)
      return { x0: r.x + 8, x1: r.x + 8 + w, xs: [...Array(text.length + 1)].map((_, n) => r.x + 8 + (w * n) / text.length), y0: r.y + r.h * 0.25, y1: r.y + r.h * 0.75, ground: '#ffffff', ink: '#1f2126' }
    }
    const p = photo(file)
    if (!p.ready) return guess()
    return once(`${file}|t|${text}|${round(r.x)}|${round(r.y)}`, p, () => {
      const edge = 4
      const px = pixels(p, W, r.x + edge, r.y + edge, r.w - edge * 2, r.h - edge * 2)
      if (!px) return
      const ground = common(px)
      const g = rgb(ground)
      const off = (x, y) => {
        const i = (y * px.w + x) * 4
        return abs(px.d[i] - g[0]) + abs(px.d[i + 1] - g[1]) + abs(px.d[i + 2] - g[2])
      }
      // The first line that has ink in it.
      const rows = [...Array(px.h)].map((_, y) => {
        for (let x = 0; x < px.w; x++) if (off(x, y) > 110) return true
        return false
      })
      let bands = []
      rows.forEach((ink, y) => {
        const b = bands[bands.length - 1]
        if (ink) b && y - b[1] <= 3 * px.k ? (b[1] = y) : bands.push([y, y])
      })
      bands = bands.filter(b => b[1] - b[0] > 5 * px.k)
      // A field can also hold its label. The typed text is the piece whose width and height fit the words.
      const m = document.createElement('canvas').getContext('2d')
      m.font = '100px "Helvetica Neue", Arial, sans-serif'
      const size = m.measureText(text)
      const whole = size.width || 1
      const shape = whole / max(20, size.actualBoundingBoxAscent + size.actualBoundingBoxDescent)
      let best = null
      for (const [top, low] of bands) {
        const cols = [...Array(px.w)].map((_, x) => {
          let n = 0
          for (let y = top; y <= low; y++) if (off(x, y) > 110) n++
          return n
        })
        const runs = []
        cols.forEach((n, x) => {
          const b = runs[runs.length - 1]
          if (n) b && x - b[1] <= (low - top) * 0.62 ? (b[1] = x) : runs.push([x, x])
        })
        for (const run of runs) {
          const miss = abs(log((run[1] - run[0] + 1) / (low - top + 1) / shape))
          if (!best || miss < best.miss) best = { miss, run, cols, top, low }
        }
      }
      if (!best) return
      const { run, cols, top, low } = best
      const wide = run[1] - run[0] + 1
      const css = x => r.x + edge + x / px.k
      const near = max(1, round((wide / text.length) * 0.3))
      const xs = [...Array(text.length + 1)].map((_, n) => {
        if (n === 0) return css(run[0]) - 1
        if (n === text.length) return css(run[1]) + 1.5
        // The gap between two letters, close to where it should be.
        const at = round(run[0] + (wide * m.measureText(text.slice(0, n)).width) / whole)
        let gap = at
        for (let d = 0; d <= near; d++) for (const x of [at + d, at - d]) if (cols[x] !== undefined && cols[x] < cols[gap]) gap = x
        return css(gap)
      })
      let ink = ground
      let far = 0
      for (let y = top; y <= low; y += 2) for (let x = run[0]; x <= run[1]; x++) if (off(x, y) > far) {
        far = off(x, y)
        const i = (y * px.w + x) * 4
        ink = hexOf([px.d[i], px.d[i + 1], px.d[i + 2]])
      }
      return { x0: css(run[0]) - 1, x1: css(run[1]) + 2, xs, y0: r.y + edge + top / px.k, y1: r.y + edge + low / px.k, ground, ink }
    }, guess())
  }

  Page.letters = letters
  /** The place of a text on a real page: Page.spot(real, 1, "Generate"). "field" is its widest field. Says what there is when nothing fits. */
  Page.spot = (real, n, text, nth) => {
    const { x, y, w, h } = must(real, n, text, nth)
    return { x, y, w, h }
  }
})()
