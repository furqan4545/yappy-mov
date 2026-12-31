// One continuous stage for videos that explain something. Real logos, real pages, tags, cards and 3D heads live on it as objects that
// never get replaced: they travel, open, burst into tags, fall into each other and become the next thing. Every place is a spring that
// takes over the speed it already has, so nothing jerks, and everything is a pure function of time, so any picture can be asked for in
// any order.
(function () {
  const Board = (window.Board = {})
  const { PI, abs, min, max, round, hypot, sin, cos, exp, sqrt, floor } = Math
  const clamp = (v, a = 0, b = 1) => min(b, max(a, v))
  const lerp = (a, b, p) => a + (b - a) * p
  const soft = p => ((p = clamp(p)), p * p * (3 - 2 * p))
  const land = p => 1 - (1 - clamp(p)) ** 3
  const NS = 'http://www.w3.org/2000/svg'
  const SANS = '"Instrument Sans", "Helvetica Neue", "Noto Sans", sans-serif'
  const SERIF = '"Instrument Serif", "Times New Roman", serif'

  if (window.gsap) gsap.registerPlugin({ name: 'boardRun', rawVars: 1, init(target, run) { this.run = run; return true }, render(ratio, data) { data.run(ratio) } })

  // ---------------------------------------------------------------- how things move

  /** Springs by feel: how long they take and how much they swing. */
  const FEEL = {
    snap: [0.34, 0.86], // a tag or badge arrives
    pop: [0.42, 0.62], // a tile lands and gives a little
    glide: [0.7, 1], // from one place to another
    slow: [1.3, 1], // a camera, or something heavy
    drop: [0.36, 0.55], // falls onto something
    fly: [0.55, 0.92], // comes in from outside
  }

  /** One number over time: a start and any number of "from here on, go there". */
  class Track {
    constructor(v) {
      this.base = v
      this.keys = []
    }
    to(at, v, feel) {
      const [r, z] = Array.isArray(feel) ? feel : FEEL[feel] || FEEL.glide
      this.keys.push({ at, v, r, z, jump: feel === 'jump', line: typeof feel === 'number' ? feel : 0 })
      this.keys.sort((a, b) => a.at - b.at)
      return this
    }
    /** Where it is and how fast it goes. */
    at(t) {
      let x = this.base
      let v = 0
      for (let i = 0; i < this.keys.length; i++) {
        const k = this.keys[i]
        if (t < k.at) break
        const s = min(t, this.keys[i + 1] ? this.keys[i + 1].at : Infinity) - k.at
        if (k.jump) {
          x = k.v
          v = 0
        } else if (k.line) {
          // An even pace, for things that are drawn or scrolled.
          const p = clamp(s / k.line)
          v = p < 1 ? (k.v - x) / k.line : 0
          x = lerp(x, k.v, p)
        } else {
          const w = (2 * PI) / k.r
          const d = x - k.v
          if (k.z >= 0.999) {
            const c = v + w * d
            const e = exp(-w * s)
            x = k.v + (d + c * s) * e
            v = (c - w * (d + c * s)) * e
          } else {
            const wd = w * sqrt(1 - k.z * k.z)
            const b = (v + k.z * w * d) / wd
            const e = exp(-k.z * w * s)
            const co = cos(wd * s)
            const si = sin(wd * s)
            x = k.v + e * (d * co + b * si)
            v = e * ((b * wd - k.z * w * d) * co - (d * wd + k.z * w * b) * si)
          }
        }
      }
      return [x, v]
    }
    v(t) {
      return this.at(t)[0]
    }
  }

  const hash = s => [...String(s)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7)
  const el = (parent, css, cls) => {
    const e = document.createElement('div')
    e.style.cssText = `position:absolute;${css}`
    if (cls) e.className = cls
    parent.appendChild(e)
    return e
  }
  const pic = (parent, src, css) => {
    const e = document.createElement('img')
    e.src = src
    e.style.cssText = `position:absolute;display:block;${css}`
    parent.appendChild(e)
    return e
  }
  const show = (e, o) => {
    e.style.opacity = o.toFixed(3)
    e.style.visibility = o < 0.004 ? 'hidden' : 'visible'
  }

  // ---------------------------------------------------------------- the stage

  /**
   * Board.stage(tl, "film-art", { length: 25, ground: ["#0a6b46", "#064a31"] })
   * x 0 to 1080, y 0 to 1920. The world is as big as it needs to be; the camera shows a part of it.
   */
  /** The camera looks at x 540, y 800 when nobody says otherwise. The words on screen begin at y 1400. */
  const MID = 800
  const WORDS = 1400
  Object.assign(Board, { MID, WORDS })
  Board.stage = function (tl, id, o = {}) {
    Board.clips = []
    const art = document.getElementById(id)
    art.style.cssText = `position:absolute;left:0;top:0;width:1080px;height:1920px;overflow:hidden;font-family:${SANS}`
    art.innerHTML = ''
    // Light paper with real things on it, or (the prepared first video) a coloured board with 3D icons.
    const paper = !!o.paper
    const [lit, deep] = o.ground || (paper ? ['#fbfaf7', '#e8e5de'] : ['#17875c', '#07482f'])
    const INK = '#141311'
    const ACCENT = o.accent || '#1f6fe5'
    const back = el(art, `inset:0;background:radial-gradient(${paper ? '130% 90% at 46% 30%' : '120% 70% at 50% 24%'}, ${lit}, ${deep})`)
    // A fine net far behind everything: it is what makes a camera move readable.
    const net = el(back, 'left:-1200px;top:-1200px;width:4200px;height:4800px;' + (paper ? 'opacity:.16;background-image:radial-gradient(#77726a 1.7px,transparent 2.1px);background-size:60px 60px' : 'opacity:.09;background-image:linear-gradient(#fff 1.5px,transparent 1.5px),linear-gradient(90deg,#fff 1.5px,transparent 1.5px);background-size:120px 120px'))
    const shine = el(back, 'left:-500px;top:-700px;width:2080px;height:1500px;background:radial-gradient(closest-side, rgba(255,255,255,' + (paper ? .75 : .2) + '), rgba(255,255,255,0))')
    const world = el(art, 'left:0;top:0;width:1080px;height:1920px;transform-origin:0 0')
    const lines = document.createElementNS(NS, 'svg')
    lines.setAttribute('style', 'position:absolute;left:0;top:0;overflow:visible;z-index:1')
    lines.setAttribute('width', 1080)
    lines.setAttribute('height', 1920)
    world.appendChild(lines)
    const front = el(art, 'left:0;top:0;width:1080px;height:1920px')
    const defs = document.createElementNS(NS, 'svg')
    defs.setAttribute('width', 0)
    defs.setAttribute('height', 0)
    defs.style.position = 'absolute'
    art.appendChild(defs)

    const B = { paper, art, world, front, lines, defs, things: new Map(), order: [], links: [], phrases: [], said: [], plates: [], hands: [], cues: [], length: o.length || 10, t: 0 }
    B.cam = { x: new Track(540), y: new Track(MID), z: new Track(1), r: new Track(0), jolts: [] }
    B.hand = null

    /** The camera looks at a point. B.look(at, { x, y, z }) or B.look(at, { on: "shop", z: 1.4 }) */
    B.look = (at, to, feel = 'slow') => {
      const p = to.on ? place(to.on, at + 0.6) : null
      const x = p ? p.x + (to.dx || 0) : to.x
      const y = p ? p.y + (to.dy || 0) : to.y
      if (x !== undefined) B.cam.x.to(at, x, feel)
      if (y !== undefined) B.cam.y.to(at, y, feel)
      if (to.z !== undefined) B.cam.z.to(at, to.z, feel)
      if (to.r !== undefined) B.cam.r.to(at, to.r, feel)
      return B
    }
    /** A small knock through the whole picture when something heavy lands. */
    B.jolt = (at, size = 7) => (B.cam.jolts.push({ at, size }), B)

    /** Something that can be heard. The studio puts the sound there. */
    B.hear = (at, what, level = 0) => (B.cues.push({ at: max(0, at), what, level }), B)

    const place = (id, t) => {
      const th = B.things.get(id)
      if (!th) throw new Error(`Board: there is no "${id}". There is: ${[...B.things.keys()].join(', ')}`)
      return th.pose(t)
    }

    // ------------------------------------------------------------ objects

    class Thing {
      constructor(id, w, h, p) {
        this.id = id
        this.p = { x: 540, y: 725, s: 1, r: 0, o: 0, w, h, rad: p.rad ?? 0, ...p }
        this.k = {}
        for (const n of ['x', 'y', 's', 'r', 'o', 'w', 'h', 'rad']) this.k[n] = new Track(this.p[n])
        this.hops = []
        this.kicks = []
        this.seed = hash(id)
        this.float = p.float ?? 5
        this.box = el(world, `left:0;top:0;width:${w}px;height:${h}px;transform-origin:50% 50%;will-change:transform`)
        this.box.id = `b-${id}`
        this.z = p.z ?? 10
        this.box.style.zIndex = this.z
        this.zs = []
        this.draws = []
        this.sized = false
        B.things.set(id, this)
        B.order.push(this)
      }
      /** From `at` on, go there. x, y, s (size), r (degrees), o (how visible), w, h, rad. */
      to(at, to, feel = 'glide') {
        for (const [n, v] of Object.entries(to)) {
          if (!this.k[n]) throw new Error(`Board: "${this.id}" has no "${n}"`)
          this.k[n].to(at, v, n === 'o' && feel !== 'jump' ? [0.28, 1] : feel)
          if (n === 'w' || n === 'h' || n === 'rad') this.sized = true
        }
        return this
      }
      set(at, to) {
        return this.to(at, to, 'jump')
      }
      /** It lands: out of nothing, from a side, or out of another thing. */
      come(at, o = {}) {
        const from = o.from || 'pop'
        const now = { x: o.x ?? this.p.x, y: o.y ?? this.p.y, s: o.s ?? this.p.s, r: o.r ?? this.p.r }
        const start = { ...now, o: 0 }
        let feel = o.feel || 'pop'
        if (from === 'pop') start.s = now.s * 0.55
        else if (from === 'below') (start.y = now.y + 900), (feel = o.feel || 'fly')
        else if (from === 'above') (start.y = now.y - 1100), (feel = o.feel || 'fly')
        else if (from === 'left') (start.x = now.x - 1000), (feel = o.feel || 'fly')
        else if (from === 'right') (start.x = now.x + 1000), (feel = o.feel || 'fly')
        else if (from === 'big') start.s = now.s * 2.1
        else {
          const p = typeof from === 'string' ? place(from, at) : from
          start.x = p.x
          start.y = p.y
          start.s = now.s * 0.3
        }
        this.set(at, start)
        for (const n of ['x', 'y', 's', 'r']) this.k[n].to(at + 1e-4, now[n], feel)
        this.k.o.to(at + 1e-4, o.o ?? 1, [0.16, 1])
        return this
      }
      go(at, o = {}) {
        const p = this.pose(at)
        const to = o.to || 'small'
        const feel = o.feel || 'fly'
        if (to === 'small') this.to(at, { s: p.s * 0.6 }, 'snap')
        else if (to === 'left') this.to(at, { x: p.x - 1200 }, feel)
        else if (to === 'right') this.to(at, { x: p.x + 1200 }, feel)
        else if (to === 'above') this.to(at, { y: p.y - 1300 }, feel)
        else if (to === 'below') this.to(at, { y: p.y + 1300 }, feel)
        else {
          const q = typeof to === 'string' ? place(to, at + 0.3) : to
          this.to(at, { x: q.x, y: q.y, s: p.s * 0.2 }, feel)
        }
        this.k.o.to(at + (o.late ?? (to === 'small' ? 0 : 0.16)), 0, [0.2, 1])
        return this
      }
      /** An arc on top of the way it goes anyway. */
      hop(at, long, high) {
        this.hops.push({ at, long, high })
        return this
      }
      /** Pushed, and swings back. */
      kick(at, dx, dy, dr = 0) {
        this.kicks.push({ at, dx, dy, dr })
        return this
      }
      /** A little "yes": bigger for a moment. */
      beat(at, by = 0.12) {
        this.kicks.push({ at, ds: by, dx: 0, dy: 0, dr: 0 })
        return this
      }
      over(at, z) {
        this.zs.push({ at, z })
        return this
      }
      pose(t) {
        const g = n => this.k[n].at(t)
        const [x, vx] = g('x')
        const [y, vy] = g('y')
        let q = { x, y, s: g('s')[0], r: g('r')[0], o: g('o')[0], w: g('w')[0], h: g('h')[0], rad: g('rad')[0], vx, vy }
        for (const h of this.hops) {
          const p = (t - h.at) / h.long
          if (p > 0 && p < 1) q.y -= h.high * 4 * p * (1 - p)
        }
        for (const k of this.kicks) {
          const s = t - k.at
          if (s < 0 || s > 1.4) continue
          const swing = exp(-7 * s) * sin(17 * s)
          q.x += k.dx * swing * 1.7
          q.y += k.dy * swing * 1.7
          q.r += k.dr * swing * 1.7
          if (k.ds) q.s *= 1 + k.ds * exp(-9 * s) * sin(min(PI, s * 14)) * 1.5
        }
        // Nothing on the stage is ever nailed down.
        if (this.float) {
          const a = this.seed % 628
          q.x += sin(t * 1.15 + a) * this.float * 0.6
          q.y += sin(t * 1.45 + a * 1.7) * this.float
          q.r += sin(t * 0.95 + a * 0.6) * this.float * 0.09
        }
        return q
      }
      draw(t) {
        const q = this.pose(t)
        const e = this.box
        // Gone means gone, with everything inside it.
        if (q.o < 0.004) {
          e.style.display = 'none'
          return
        }
        let z = this.z
        for (const k of this.zs) if (t >= k.at) z = k.z
        e.style.zIndex = z
        if (this.sized) {
          e.style.width = `${q.w}px`
          e.style.height = `${q.h}px`
          e.style.borderRadius = `${q.rad}px`
          if (this.clip) this.clip.style.borderRadius = `${q.rad}px`
        }
        e.style.display = 'block'
        e.style.opacity = clamp(q.o).toFixed(3)
        e.style.transform = `translate(${(q.x - q.w / 2).toFixed(2)}px,${(q.y - q.h / 2).toFixed(2)}px) rotate(${q.r.toFixed(3)}deg) scale(${max(0.001, q.s).toFixed(4)})`
        // Only what really shoots past gets soft, along with its way.
        const fast = hypot(q.vx, q.vy)
        const b = clamp((fast - 1700) / 5200) * 11 + (this.dim ? this.dim.v(t) : 0)
        e.style.filter = b > 0.3 ? `blur(${b.toFixed(1)}px)` : 'none'
        for (const d of this.draws) d(t, q)
      }
      /** Steps back: soft and pale. */
      fade(at, o = 0.35, blur = 5) {
        this.dim = this.dim || new Track(0)
        this.dim.to(at, blur, 'glide')
        this.k.o.to(at, o, [0.4, 1])
        return this
      }
    }
    const shadow = paper ? '0 46px 80px -30px rgba(38,33,24,.42), 0 14px 30px -10px rgba(38,33,24,.16), 0 0 0 1px rgba(38,33,24,.05)' : '0 22px 50px -14px rgba(0,20,12,.45), 0 4px 12px rgba(0,20,12,.18)'
    const cast = paper ? 'drop-shadow(0 26px 24px rgba(38,33,24,.26)) drop-shadow(0 4px 5px rgba(38,33,24,.16))' : 'drop-shadow(0 16px 18px rgba(0,25,15,.32))'

    /** An app tile with a real logo or a 3D picture. B.tile("shop", { src, size: 300, x, y }) */
    B.tile = (id, o) => {
      const size = o.size || 260
      const th = new Thing(id, size, size, { rad: size * 0.235, ...o })
      th.kind = 'tile'
      th.box.style.cssText += `;background:${o.color || '#fff'};border-radius:${size * 0.235}px;box-shadow:${shadow}`
      const f = o.fill ?? 0.62
      th.art = pic(th.box, o.src, `left:50%;top:50%;width:${size * f}px;height:${size * f}px;object-fit:contain;transform:translate(-50%,-50%)`)
      return th
    }
    /** A 3D picture that stands free. */
    B.emoji = (id, o) => {
      const size = o.size || 220
      const th = new Thing(id, size, size, o)
      th.kind = 'emoji'
      pic(th.box, o.src, `left:0;top:0;width:${size}px;height:${size}px;object-fit:contain;filter:${cast}`)
      return th
    }
    /**
     * People and things, drawn from shapes by our own library (explainer.js and things.js). Every one of them has settings, and
     * .does(at, { ... }, seconds) glides from one to the next: poses, moods, colours, the time on a clock, the lid of a box.
     */
    const OWN = new Set(['is', 'size', 'x', 'y', 'z', 's', 'r', 'o', 'w', 'h', 'rad', 'float'])
    const drawn = (id, is, o, size, high) => {
      const part = Kit[is]
      const big = Kit.things && Kit.things[is]
      if (!big || !part || !part.defaults) throw new Error(`There is no "${is}". There is: ${Object.keys(Kit.things || {}).join(', ')}`)
      const k = size / (high ? big[1] : max(...big))
      const [w, h] = [big[0] * k, big[1] * k]
      const th = new Thing(id, w, h, { float: is === 'person' ? 0 : 3, ...o, w, h })
      const svg = document.createElementNS(NS, 'svg')
      svg.setAttribute('style', `position:absolute;left:0;top:0;width:${w}px;height:${h}px;overflow:visible`)
      const g = document.createElementNS(NS, 'g')
      g.setAttribute('transform', `translate(${(w / 2).toFixed(1)} ${h.toFixed(1)})`)
      svg.appendChild(g)
      th.box.appendChild(svg)
      const known = set => {
        for (const n of Object.keys(set)) if (!(n in part.defaults)) throw new Error(`"${is}" has no "${n}". It has: ${Object.keys(part.defaults).filter(x => !['x', 'y', 'scale', 'show', 'squash', 'shadow'].includes(x)).join(', ')}`)
        return set
      }
      const own = known(Object.fromEntries(Object.entries(o).filter(([n]) => !OWN.has(n))))
      const L = { name: is, start: { ...part.defaults, ...own, x: 0, y: 0, scale: k }, keys: [] }
      th.is = is
      th.does = (at, set, long = 0.36) => {
        L.keys.push({ at, duration: long, ease: soft, set: known(typeof set === 'string' ? { pose: set } : set) })
        L.keys.sort((a, b) => a.at - b.at)
        return th
      }
      const seed = (hash(id) >>> 0) % 97
      th.draws.push(t => {
        const s = Kit._.stateAt(L, t)
        if ('breath' in s) {
          s.breath = (t * 0.28 + seed / 97) % 1
          // Everybody blinks, each at their own moment.
          const b = (t + seed * 0.11) % 3.4
          s.blink = max(s.blink, b < 0.16 ? sin((b / 0.16) * PI) : 0)
        }
        Kit._.paint(g, part({ ...s, id: `d-${id}` }))
      })
      return th
    }
    /** A thing: B.thing("box", { is: "parcel", logo: L("coupang-logo"), size: 620, x, y }). `size` is its longer side. */
    B.thing = (id, o) => {
      const th = drawn(id, o.is, o, o.size || 420)
      th.kind = 'emoji'
      return th
    }
    /**
     * A person, whole: B.person("sam", { skin: "skin3", hair: "short", top: "accent", pose: "stand", mood: "calm", size: 1500, x, y }).
     * `size` is how tall they stand; the middle of the box is x, y. They look to the right, flip: true to the left.
     */
    B.person = (id, o) => {
      const th = drawn(id, 'person', o, o.size || 1300, true)
      th.kind = 'person'
      /** The legs walk so many steps. The way itself is made with .to */
      th.walks = (at, long, steps) => (th.does(at - 0.1, { pose: 'walk' }, 0.24), th.does(at, { step: steps }, long))
      return th
    }
    /** The same person near: head and shoulders. B.closeup("sam-near", { ...sam, mood: "angry", size: 1200, x, y }) */
    B.closeup = (id, o) => {
      // The same looks as the whole person. What only the whole person has (a pose, something in the hand) is left out.
      const near = Object.fromEntries(Object.entries(o).filter(([n]) => !['pose', 'holds', 'step', 'empty'].includes(n)))
      const th = drawn(id, 'face', { ledge: false, body: 700, ...near }, o.size || 1100, true)
      th.kind = 'person'
      return th
    }
    /** A price tag made of paper, on a string. B.price("cost", "$60", { size: 460, x, y }) */
    B.price = (id, text, o = {}) => {
      const w = o.size || 420
      const h = w * 0.5
      const th = new Thing(id, w, h, { float: 3, ...o })
      th.kind = 'card'
      const ink = o.ink || INK
      const g = `g${hash(id)}`
      const cut = `M${h * 0.34} 0H${w - 16}Q${w} 0 ${w} 16V${h - 16}Q${w} ${h} ${w - 16} ${h}H${h * 0.34}L6 ${h * 0.68}Q0 ${h * 0.62} 0 ${h * 0.55}V${h * 0.45}Q0 ${h * 0.38} 6 ${h * 0.32}Z`
      th.box.insertAdjacentHTML('beforeend', `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="position:absolute;overflow:visible;filter:${cast}"><defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${o.color || '#fffdf8'}"/><stop offset="1" stop-color="${o.color || '#efe9dc'}"/></linearGradient><mask id="${g}m"><rect x="-99" y="-99" width="${w + 200}" height="${h + 200}" fill="#fff"/><circle cx="${h * 0.3}" cy="${h / 2}" r="${h * 0.062}" fill="#000"/></mask></defs><path d="M${h * 0.3} ${h / 2}C${-h * 0.25} ${h * 0.3} ${-h * 0.3} ${-h * 0.35} ${h * 0.1} ${-h * 0.62}" fill="none" stroke="#b39a72" stroke-width="${w * 0.011}" stroke-linecap="round"/><g mask="url(#${g}m)"><path d="${cut}" fill="url(#${g})"/><circle cx="${h * 0.3}" cy="${h / 2}" r="${h * 0.115}" fill="#c9a873"/></g></svg>`)
      const l = el(th.box, `left:${h * 0.46}px;top:0;width:${w - h * 0.52}px;height:${h}px;font:700 ${o.letters || h * 0.56}px/${h}px ${SANS};letter-spacing:-.04em;text-align:center;white-space:pre;color:${ink};font-variant-numeric:tabular-nums`)
      l.textContent = text
      /** Another number from this second on: B.T... .says(at, "$500") */
      const says = [{ at: -1, text }]
      th.says = (at, next) => (says.push({ at, text: next }), th.beat(at, 0.1))
      th.draws.push(t => { const now = says.findLast(s => t >= s.at).text; if (l.textContent !== now) l.textContent = now })
      return th
    }
    /**
     * A real picture frame around a photo or a clip. It lies in front of it: B.frame("gold", { w: 700, h: 960, x, y, z: 60, look: "gold" })
     * with w and h of the picture it holds. look: oak, walnut, gold, black.
     */
    B.frame = (id, o) => {
      const b = o.wide || 62
      const [hi, mid, low] = { oak: ['#d9b98a', '#b98f5b', '#8f6a3d'], walnut: ['#8a6244', '#664329', '#452b18'], gold: ['#f0d694', '#c79b45', '#8c6423'], black: ['#4a4845', '#2a2927', '#171615'] }[o.look || 'walnut']
      const th = new Thing(id, o.w + 2 * b, o.h + 2 * b, { float: 0, ...o, w: o.w + 2 * b, h: o.h + 2 * b })
      th.kind = 'frame'
      th.box.style.cssText += `;box-shadow:${shadow}`
      const side = (at, clip, ground) => el(th.box, `${at};clip-path:polygon(${clip});background:${ground}`)
      const grain = 'repeating-linear-gradient(DIR, rgba(0,0,0,.05) 0 2px, rgba(255,255,255,.04) 2px 5px, transparent 5px 9px)'
      side(`left:0;top:0;width:100%;height:${b}px`, `0 0,100% 0,calc(100% - ${b}px) 100%,${b}px 100%`, `${grain.replace('DIR', '1deg')},linear-gradient(${hi},${mid} 45%,${low})`)
      side(`left:0;bottom:0;width:100%;height:${b}px`, `${b}px 0,calc(100% - ${b}px) 0,100% 100%,0 100%`, `${grain.replace('DIR', '179deg')},linear-gradient(${hi},${mid} 30%,${low})`)
      side(`left:0;top:0;width:${b}px;height:100%`, `0 0,100% ${b}px,100% calc(100% - ${b}px),0 100%`, `${grain.replace('DIR', '91deg')},linear-gradient(90deg,${hi},${mid} 50%,${low})`)
      side(`right:0;top:0;width:${b}px;height:100%`, `100% 0,100% 100%,0 calc(100% - ${b}px),0 ${b}px`, `${grain.replace('DIR', '89deg')},linear-gradient(90deg,${mid},${mid} 45%,${low})`)
      el(th.box, `left:${b}px;top:${b}px;right:${b}px;bottom:${b}px;box-shadow:inset 0 16px 30px rgba(0,0,0,.42), inset 10px 0 20px rgba(0,0,0,.2), inset 0 0 0 3px rgba(0,0,0,.35)`)
      return th
    }
    const ruler = document.createElement('canvas').getContext('2d')
    /** A tag with a few words, as wide as they are. */
    B.tag = (id, text, o = {}) => {
      const size = o.size || 38
      ruler.font = `${o.weight || 600} ${size}px ${o.serif ? SERIF : SANS}`
      const icon = o.src ? size * 1.45 : 0
      const w = round(ruler.measureText(text).width + size * 1.5 + icon)
      const h = round(size * 1.95)
      const looks = { white: ['#fff', '#10291d'], dark: ['#0c2219', '#fff'], green: ['#95bf47', '#0b2415'], red: ['#e5484d', '#fff'], pale: ['rgba(255,255,255,.82)', '#24453a'] }
      if (paper) Object.assign(looks, { white: ['#fff', INK], dark: ['#1b1a18', '#fff'], pale: ['#efece5', '#55514a'], blue: [ACCENT, '#fff'] })
      const [ground, ink] = looks[o.look || 'white']
      // Words are never cut off by the edge of the picture, also when the camera is a little closer.
      const edge = (w / 2) * (o.s || 1) * 1.05 + 44
      // Where the camera was sent last: that is the picture this tag is made for.
      const last = B.cam.x.keys[B.cam.x.keys.length - 1]
      const mid = last ? last.v : 540
      const th = new Thing(id, w, h, { rad: h / 2, ...o, x: edge * 2 > 1080 ? mid : clamp(o.x ?? mid, mid - 540 + edge, mid + 540 - edge) })
      th.kind = 'tag'
      th.text = text
      th.box.style.cssText += `;background:${ground};color:${ink};border-radius:${h / 2}px;box-shadow:${shadow};font:${o.weight || 600} ${size}px/${h}px ${o.serif ? SERIF : SANS};text-align:center;white-space:pre;${o.serif ? 'font-style:italic;' : ''}letter-spacing:-.01em`
      const s = el(th.box, `left:${icon ? size * 0.55 + icon : 0}px;top:0;width:${icon ? w - icon - size * 0.8 : w}px;height:${h}px;text-align:center`)
      s.textContent = text
      if (o.src) pic(th.box, o.src, `left:${size * 0.55}px;top:${(h - size * 1.25) / 2}px;width:${size * 1.25}px;height:${size * 1.25}px;object-fit:contain`)
      return th
    }
    /** A real photo as a print with a white edge. B.photo("shop", { src, w: 420, h: 560 }) */
    B.photo = (id, o) => {
      const th = new Thing(id, o.w, o.h, { rad: 26, ...o })
      const edge = o.edge ?? 14
      th.kind = 'photo'
      th.box.style.cssText += `;background:#fff;border-radius:${o.rad ?? 26}px;box-shadow:${shadow}`
      pic(th.box, o.src, `left:${edge}px;top:${edge}px;width:calc(100% - ${2 * edge}px);height:calc(100% - ${2 * edge}px);object-fit:cover;object-position:${o.focus || '50% 30%'};border-radius:${max(4, (o.rad ?? 26) - edge * 0.6)}px`)
      return th
    }
    /** The real face of a person who is named, in a round white ring. B.face("elon", { src, size: 300 }) */
    B.face = (id, o) => {
      const size = o.size || 300
      const th = B.photo(id, { ...o, w: size, h: size, rad: size / 2, edge: size * 0.035, focus: o.focus || '50% 22%' })
      th.box.lastChild.style.borderRadius = '50%'
      return th
    }
    /** A clip that plays while it is on the stage. B.clip("mine", { file, w: 460, h: 800, at: 3.2, until: 7, from: 0 }) */
    B.clip = (id, o) => {
      const th = B.card(id, { color: '#12201f', ...o })
      th.kind = 'photo'
      th.film = true
      Board.clips = Board.clips || []
      Board.clips.push({ id: `clip-${id}`, file: o.file, at: max(0, o.at || 0), until: min(B.length, o.until ?? B.length), from: o.from || 0 })
      // The renderer looks for clips in the text of the page. The studio writes this line, and here it gets its place.
      const v = document.getElementById(`clip-${id}`)
      if (v) {
        v.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover'
        th.clip.appendChild(v)
      }
      return th
    }

    /** An empty white card. Things can be put into it: th.put(html, css). */
    B.card = (id, o) => {
      const th = new Thing(id, o.w, o.h, { rad: 34, ...o })
      th.kind = 'card'
      th.box.style.cssText += `;background:${o.color || '#fff'};border-radius:${o.rad ?? 34}px;box-shadow:${o.color === 'transparent' ? 'none' : shadow}`
      th.clip = el(th.box, `inset:0;overflow:hidden;border-radius:${o.rad ?? 34}px`)
      th.sized = true
      th.layer = (at, until, make) => {
        const l = el(th.clip, 'inset:0')
        make(l)
        th.draws.push(t => show(l, soft((t - at) / 0.18) * (1 - soft((t - until) / 0.18))))
        return l
      }
      return th
    }

    /**
     * A real page as a small screen, for showing and for using. `states` are its real pictures (430 dots wide).
     * B.screen("google", { states: [{file,w,h}], w: 620, h: 900 }) then .view(at, { y, zoom, x }), .turn(at, 2), .type(...), .press(...)
     */
    B.screen = (id, o) => {
      const th = new Thing(id, o.w, o.h, { rad: 40, ...o })
      th.kind = 'screen'
      th.presses = []
      th.box.style.cssText += `;background:#fff;border-radius:${o.rad ?? 40}px;box-shadow:${shadow}`
      th.clip = el(th.box, `inset:0;overflow:hidden;border-radius:${o.rad ?? 40}px`)
      th.sized = true
      const W = o.states[0].w
      const page = el(th.clip, `left:0;top:0;width:${W}px;transform-origin:0 0`)
      const imgs = o.states.map((s, n) => pic(page, s.file, `left:0;top:0;width:${W}px;height:${s.h}px;opacity:${n ? 0 : 1}`))
      th.page = page
      th.W = W
      th.scroll = new Track(o.top || 0)
      th.across = new Track(o.across || 0)
      th.zoom = new Track(o.zoom || 1)
      const shows = o.states.map((_, n) => new Track(n ? 0 : 1))
      /** Which part of the page is seen: top edge, left edge (page dots), zoom 1 = whole width. */
      th.view = (at, v, feel = 'glide') => {
        if (v.y !== undefined) th.scroll.to(at, v.y, feel)
        if (v.x !== undefined) th.across.to(at, v.x, feel)
        if (v.zoom !== undefined) th.zoom.to(at, v.zoom, feel)
        return th
      }
      th.turn = (at, n, long = 0.22) => {
        shows.forEach((s, k) => s.to(at, k === n ? 1 : k < n ? 1 : 0, k === n ? long : 'jump'))
        return th
      }
      /** Where a place of the page is on the stage. */
      th.spot = (r, t) => {
        const q = th.pose(t)
        const f = (q.w / W) * th.zoom.v(t)
        return { x: q.x + (((r.x + r.w / 2 - th.across.v(t)) * f) - q.w / 2) * q.s, y: q.y + (((r.y + r.h / 2 - th.scroll.v(t)) * f) - q.h / 2) * q.s, w: r.w * f * q.s, h: r.h * f * q.s }
      }
      th.draws.push((t, q) => {
        const f = (q.w / W) * th.zoom.v(t)
        page.style.transform = `translate(${-th.across.v(t) * f}px,${-th.scroll.v(t) * f}px) scale(${f})`
        imgs.forEach((e, n) => show(e, clamp(shows[n].v(t))))
      })
      /** Real letters appear one after the other in the real field: `n` is the picture in which they are typed, `field` its place there. */
      th.type = (at, until, text, n, field, o2 = {}) => {
        const file = o.states[n].file
        const beat = Kit.random(`${id}${text}`)
        const steps = [...text].map(c => (c === ' ' ? 1.4 : 1) * (0.7 + beat() * 0.6))
        const sum = steps.reduce((a, b) => a + b, 0)
        let run = 0
        const times = steps.map(s => at + (run += s) * ((until - at) / sum))
        const patch = el(page, 'left:0;top:0;z-index:4')
        const caret = el(page, 'left:0;top:0;width:2px;border-radius:1px;z-index:5')
        const veil = o2.below ? el(page, `left:0;top:${o2.below}px;width:${W}px;height:${o.states[n].h - o2.below}px;z-index:3;background:#fff`) : null
        // At once: while one picture melts into the next, the cover over the letters would lie on the wrong one.
        th.turn(at - 0.14, n, 'jump')
        times.forEach((x, k) => text[k] !== ' ' && B.hear(x, `key-${1 + (k % 4)}`, -6))
        th.draws.push(t => {
          const L = Page.letters(file, W, field, text)
          const c = times.filter(x => t >= x).length
          const on = t >= at - 0.14 && t < until + (o2.hold ?? 0.4) ? 1 : 0
          patch.style.cssText = `position:absolute;z-index:4;left:0;top:${L.y0 - 5}px;width:${max(0, field.x + field.w - 8 - L.xs[c])}px;height:${L.y1 - L.y0 + 10}px;background:${L.ground};transform:translateX(${L.xs[c]}px)`
          show(patch, on && c < text.length ? 1 : 0)
          caret.style.background = L.ink
          caret.style.height = `${(L.y1 - L.y0) * 1.2}px`
          caret.style.transform = `translate(${L.xs[c] + 1.5}px,${L.y0 - (L.y1 - L.y0) * 0.1}px)`
          show(caret, on)
          if (veil) show(veil, on * (1 - soft((t - lerp(at, until, 0.12)) / 0.25)))
        })
        return th
      }
      /** A marker pen goes over a place on the page. */
      th.mark = (at, r, o2 = {}) => {
        const s = el(page, `left:${r.x - 4}px;top:${r.y - 3}px;width:${r.w + 8}px;height:${r.h + 6}px;border-radius:6px;background:${o2.color || '#ffe04a'};mix-blend-mode:multiply;transform-origin:0 50%;z-index:6`)
        th.draws.push(t => {
          const p = land((t - at) / (o2.draw || 0.3))
          show(s, p > 0 ? 1 - soft((t - (o2.until ?? Infinity)) / 0.2) : 0)
          s.style.transform = `scaleX(${max(0.001, p).toFixed(4)})`
        })
        return th
      }
      /** The place on the page gives way under the finger. */
      th.press = (at, r) => {
        th.presses.push({ at, r })
        const s = el(page, `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;border-radius:${r.rad ?? r.h / 2}px;background:#0b1f16;z-index:6`)
        th.draws.push(t => show(s, 0.22 * soft((t - at + 0.06) / 0.08) * (1 - soft((t - at - 0.08) / 0.2))))
        B.hear(at, 'click')
        return th
      }
      return th
    }

    /** Something small on the corner of a thing: a check mark, a price, a face. It belongs to it and travels along. */
    B.badge = (on, id, o) => {
      const th = B.things.get(on)
      const size = o.size || (paper ? 74 : 84)
      const s = new Track(0)
      s.to(o.at, 1, o.feel || 'pop')
      if (o.until) s.to(o.until, 0, 'snap')
      const e = el(th.box, `width:${size}px;height:${size}px;z-index:20;${o.corner || 'right:-26px;top:-26px'}`)
      e.id = `b-${id}`
      if (o.text) {
        ruler.font = `700 ${size * 0.5}px ${SANS}`
        const w = max(size, ruler.measureText(o.text).width + size * 0.7)
        e.style.cssText += `;width:${w}px;border-radius:${size / 2}px;background:${o.color || '#e5484d'};color:${o.ink || '#fff'};font:700 ${size * 0.5}px/${size}px ${SANS};text-align:center;box-shadow:0 8px 18px rgba(0,20,12,.35);white-space:pre`
        e.textContent = o.text
      } else {
        if (o.plate) e.style.cssText += `;background:#fff;border-radius:50%;box-shadow:0 8px 18px rgba(0,20,12,.3)`
        const f = o.plate ? 0.66 : 1
        pic(e, o.src, `left:50%;top:50%;width:${size * f}px;height:${size * f}px;object-fit:contain;transform:translate(-50%,-50%);${o.plate ? '' : 'filter:drop-shadow(0 8px 9px rgba(0,25,15,.3))'}`)
      }
      th.draws.push(t => {
        const v = s.v(t)
        e.style.visibility = v < 0.01 ? 'hidden' : 'visible'
        e.style.transform = `scale(${max(0, v)}) rotate(${(o.r || 0) + (1 - clamp(v)) * -30}deg)`
      })
      return B
    }

    /** A dashed line from one thing to another, with a light that runs along it. */
    B.link = (a, b, o) => {
      const g = document.createElementNS(NS, 'g')
      const line = document.createElementNS(NS, 'path')
      const id = `m${B.links.length}`
      line.setAttribute('fill', 'none')
      line.setAttribute('stroke', o.color || (paper ? 'rgba(40,36,28,.5)' : 'rgba(255,255,255,.85)'))
      line.setAttribute('stroke-width', o.wide || 5)
      line.setAttribute('stroke-linecap', 'round')
      line.setAttribute('stroke-dasharray', '1 15')
      const mask = document.createElementNS(NS, 'mask')
      const cut = document.createElementNS(NS, 'path')
      mask.id = `${id}-${B.art.id}`
      mask.setAttribute('maskUnits', 'userSpaceOnUse')
      for (const [k, v] of [['x', -2000], ['y', -2000], ['width', 5000], ['height', 5000]]) mask.setAttribute(k, v)
      cut.setAttribute('fill', 'none')
      cut.setAttribute('stroke', '#fff')
      cut.setAttribute('stroke-width', 40)
      mask.appendChild(cut)
      line.setAttribute('mask', `url(#${mask.id})`)
      const dots = [0, 1].map(() => {
        const c = document.createElementNS(NS, 'circle')
        c.setAttribute('r', 9)
        c.setAttribute('fill', paper ? ACCENT : '#fff')
        c.style.filter = paper ? 'none' : 'drop-shadow(0 0 9px rgba(255,255,255,.95))'
        return c
      })
      g.append(mask, line, ...dots)
      lines.appendChild(g)
      const until = o.until ?? Infinity
      B.links.push(t => {
        const on = soft((t - o.at) / 0.12) * (1 - soft((t - until) / 0.2))
        g.style.opacity = on
        g.style.visibility = on < 0.01 ? 'hidden' : 'visible'
        if (on < 0.01) return
        const p = place(a, t)
        const q = place(b, t)
        const bend = o.bend ?? 0.18
        const mx = (p.x + q.x) / 2 - (q.y - p.y) * bend
        const my = (p.y + q.y) / 2 + (q.x - p.x) * bend
        const d = `M${p.x} ${p.y}Q${mx} ${my} ${q.x} ${q.y}`
        line.setAttribute('d', d)
        cut.setAttribute('d', d)
        const long = cut.getTotalLength()
        const p2 = land((t - o.at) / (o.draw || 0.4))
        cut.setAttribute('stroke-dasharray', `${long * p2} ${long}`)
        dots.forEach((c, k) => {
          const w = ((t - o.at) * (o.speed || 0.8) + k * 0.5) % 1
          const pt = cut.getPointAtLength(long * w * p2)
          c.setAttribute('cx', pt.x)
          c.setAttribute('cy', pt.y)
          c.style.opacity = sin(PI * w)
        })
      })
      return B
    }

    /** The hand: a pointer that travels and presses. Keys: { at, x, y } or { at, on: () => ({x, y}) }, press: true */
    B.pointer = keys => {
      // On paper it is a drawn hand that comes in from the lower right. The tip of its finger is the place that is pressed.
      const hand = paper && Kit.hand
      const who = B.hand || {}
      const e = el(world, `left:0;top:0;width:${hand ? 2 : 64}px;height:${hand ? 2 : 64}px;z-index:900;transform-origin:${hand ? '0 0' : '12px 8px'}`)
      if (hand) e.innerHTML = `<svg width="2" height="2" style="position:absolute;overflow:visible;filter:drop-shadow(10px 22px 16px rgba(38,33,24,.26))">${Kit.hand({ x: 0, y: 0, scale: 0.86, flip: true, turn: 58, arm: 2.4, does: 'point', skin: who.skin || 'skin3', top: who.top || 'accent', shadow: 0 })}</svg>`
      else e.innerHTML = '<svg width="64" height="64" viewBox="0 0 24 24" style="filter:drop-shadow(0 5px 6px rgba(0,20,12,.4))"><path d="M4.5 2.6 L19.4 11.9 L12.6 13.2 L9.3 19.6 Z" fill="#0c1f17" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/></svg>'
      const x = new Track(keys[0].x)
      const y = new Track(keys[0].y)
      const o = new Track(0)
      o.to(keys[0].at, 1, [0.2, 1])
      const presses = []
      keys.forEach((k, n) => {
        if (n) {
          x.to(k.at, k.x, k.feel || [0.5, 1])
          y.to(k.at, k.y, k.feel || [0.56, 1])
        }
        if (k.press) presses.push(k.press), B.hands.push({ at: k.press, x: k.x, y: k.y })
        if (k.gone) o.to(k.gone, 0, [0.2, 1])
      })
      B.links.push(t => {
        const a = o.v(t)
        show(e, a)
        const down = max(0, ...presses.map(p => soft((t - p + 0.07) / 0.07) * (1 - soft((t - p - 0.05) / 0.12))), 0)
        e.style.transform = hand ? `translate(${x.v(t) + 16 * (1 - down)}px,${y.v(t) + 22 * (1 - down) + (1 - a) * 420}px) scale(${1.05 - 0.05 * down})` : `translate(${x.v(t)}px,${y.v(t)}px) scale(${1 - 0.2 * down})`
      })
      return B
    }

    // ------------------------------------------------------------ the words

    /**
     * What is said, as it is said. phrases: [{ from, to, words: [[text, time, strong?]] }]. The strong words lean and are set in the
     * other letter style. Each word comes out of a blur at its own moment.
     */
    B.say = (phrases, o = {}) => {
      B.said.push(...phrases)
      const size = o.size || 84
      // The first line always stands in the same place, so the eye never has to look for it.
      const y = o.y || WORDS
      const { rtl, packed } = (window.YAP_WORDS && window.YAP_WORDS.film) || {}
      // Pictures run behind the words, down to the lower edge. A dark breath around the letters keeps them readable.
      const shade = '0 0 8px rgba(0,14,16,.7),0 0 22px rgba(0,14,16,.6),0 0 50px rgba(0,14,16,.5),0 0 90px rgba(0,14,16,.45)'
      phrases.forEach((ph, n) => {
        const box = el(front, `left:60px;top:${y}px;width:960px;z-index:950;text-align:center;font:600 ${size}px/1.1 ${SANS};letter-spacing:-.03em;color:${paper ? INK : '#fff'};text-shadow:${paper ? 'none' : shade};direction:${rtl ? 'rtl' : 'ltr'}`)
        const plate = el(box, `left:0;top:0;width:0;height:0;border-radius:${paper ? 60 : 36}px;background:${paper ? 'rgba(251,250,247,.93)' : deep};box-shadow:${paper ? '0 0 34px 22px rgba(251,250,247,.93)' : '0 14px 34px -10px rgba(0,14,16,.5)'}`)
        // On paper the words are black. Over a photo, a clip or something dark they are white, and over anything else they lie on a breath
        // of paper. Asked anew for every picture, because things come and go behind a line.
        const under = t => {
          let is = 'paper'
          const [cx, cy, z] = [B.cam.x.v(t), B.cam.y.v(t), B.cam.z.v(t)]
          let top = -Infinity
          for (const th of B.order) {
            if (th.k.o.v(t) < 0.5) continue
            const q = th.pose(t)
            const [mx, my, w, h] = [540 + (q.x - cx) * z, MID + (q.y - cy) * z, q.w * q.s * z, q.h * q.s * z]
            if (mx - w / 2 > 840 || mx + w / 2 < 240 || my - h / 2 > y + size * 1.7 || my + h / 2 < y + 20) continue
            let deep = th.z
            for (const k of th.zs) if (t >= k.at) deep = k.z
            const all = mx - w / 2 < 150 && mx + w / 2 > 930 && my - h / 2 < y && my + h / 2 > y + size * 1.4
            if (all && deep >= top) (top = deep), (is = th.kind === 'photo' || th.dark ? 'dark' : 'things')
            else if (deep > top && is === 'paper') is = 'things'
          }
          return is
        }
        let colour = ''
        let rows = null
        const spans = ph.words.map(([s, at, strong], k) => {
          const w = document.createElement('span')
          w.textContent = s
          w.style.cssText = `position:relative;display:inline-block;${strong ? `font-family:${SERIF};font-style:italic;font-weight:400;font-size:${size * 1.2}px;letter-spacing:-.015em;${paper ? `color:${ACCENT};` : ''}` : ''}`
          box.appendChild(w)
          if (k < ph.words.length - 1 && !packed) box.appendChild(document.createTextNode(' '))
          return { w, at, strong }
        })
        const next = phrases[n + 1]
        const out = min(ph.to, next ? next.from - 0.15 : Infinity)
        B.phrases.push(t => {
          const gone = soft((t - out) / 0.14)
          const seen = t >= ph.from - 0.05 && gone < 1
          box.style.visibility = seen ? 'visible' : 'hidden'
          if (!seen) return
          box.style.transform = `translateY(${-14 * gone}px)`
          box.style.opacity = 1 - gone
          let on = B.plates.some(p => ph.from < p.until - 0.05 && ph.to > p.from + 0.05)
          if (paper) {
            const is = under(t)
            if (is !== colour) {
              colour = is
              box.style.color = is === 'dark' ? '#fff' : INK
              box.style.textShadow = is === 'dark' ? '0 2px 6px rgba(0,0,0,.55), 0 0 26px rgba(0,0,0,.6), 0 0 70px rgba(0,0,0,.45)' : 'none'
              for (const s of spans) if (s.strong) s.w.style.color = is === 'dark' ? '#fff' : ACCENT
            }
            on = is === 'things' || (on && is !== 'dark')
          }
          plate.style.visibility = on ? 'inherit' : 'hidden'
          if (on && !rows && spans[0].w.offsetWidth) {
            // As wide as the letters, and as high as the lines that have begun.
            rows = []
            for (const { w, at } of spans) {
              const [a, b, l, r] = [w.offsetTop, w.offsetTop + w.offsetHeight, w.offsetLeft, w.offsetLeft + w.offsetWidth]
              const row = rows[rows.length - 1]
              if (row && a < row.b - 20) Object.assign(row, { a: min(row.a, a), b: max(row.b, b), l: min(row.l, l), r: max(row.r, r) })
              else rows.push({ a, b, l, r, at })
            }
          }
          if (on && rows) {
            let { a, b, l, r } = rows[0]
            for (const row of rows.slice(1)) {
              const p = land((t - row.at + 0.12) / 0.2)
              ;(b += (max(b, row.b) - b) * p), (l += (min(l, row.l) - l) * p), (r += (max(r, row.r) - r) * p)
            }
            Object.assign(plate.style, { left: `${l - 40}px`, top: `${a - 16}px`, width: `${r - l + 80}px`, height: `${b - a + 32}px` })
          }
          for (const { w, at } of spans) {
            const p = land((t - at + 0.05) / 0.26)
            w.style.opacity = p
            w.style.filter = p < 0.98 ? `blur(${((1 - p) * 9).toFixed(1)}px)` : 'none'
            w.style.transform = `translateY(${(1 - p) * 16}px)`
          }
        })
      })
      return B
    }

    /** Everything said between these two seconds stands on a dark plate: over a white page, or over other letters. */
    B.plate = (from, until) => (B.plates.push({ from, until }), B)

    /**
     * The same, with the times taken from the voice: B.tell(["Shopify is for *online stores.*", "So why does it *give away*", ...]).
     * Every word of the script, in order, a few words a line; what stands between stars is the strong part and comes as one.
     */
    B.tell = (rows, o = {}) => {
      const said = (window.YAP_WORDS && window.YAP_WORDS.film && window.YAP_WORDS.film.words) || []
      const bare = s => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')
      let n = 0
      const phrases = rows.map(row => {
        const first = n
        const words = []
        let strong = false
        for (const raw of row.trim().split(/\s+/)) {
          if (raw.startsWith('*')) strong = 'new'
          const text = raw.replace(/\*/g, '')
          const w = said[n]
          if (!w || bare(w.s) !== bare(text)) throw new Error(`B.tell: in "${row}" comes "${text}", but the voice says "${w ? w.s : 'nothing more'}" there (${w ? w.t.toFixed(2) : ''} s). Every word, in order.`)
          n++
          if (strong === true) words[words.length - 1][0] += ` ${text}`
          else words.push([text, w.t, strong ? 1 : 0])
          if (strong) strong = true
          if (raw.replace(/[.,!?;:"”’)]+$/, '').endsWith('*') || raw.endsWith('*')) strong = false
        }
        return { from: said[first].t, to: said[n - 1].e + 0.35, words: words.map(([s, t, k]) => [s.replace(/[.,;:]+$/, ''), t, k]) }
      })
      if (n < said.length) throw new Error(`B.tell: the voice goes on after "${rows[rows.length - 1]}": ${said.slice(n, n + 6).map(w => w.s).join(' ')}`)
      return B.say(phrases, o)
    }

    // ------------------------------------------------------------ every picture

    B.draw = t => {
      B.t = t
      const c = B.cam
      const z = c.z.v(t)
      let x = c.x.v(t) + sin(t * 0.5) * 5
      let y = c.y.v(t) + sin(t * 0.63 + 1) * 6
      for (const j of c.jolts) {
        const s = t - j.at
        if (s > 0 && s < 0.7) {
          y += j.size * exp(-9 * s) * sin(38 * s)
          x += j.size * 0.4 * exp(-9 * s) * sin(31 * s)
        }
      }
      const r = c.r.v(t)
      world.style.transform = `translate(540px,${MID}px) rotate(${r.toFixed(3)}deg) scale(${z.toFixed(4)}) translate(${(-x).toFixed(2)}px,${(-y).toFixed(2)}px)`
      net.style.transform = `translate(${((540 - x) * 0.35 * z).toFixed(1)}px,${((MID - y) * 0.35 * z).toFixed(1)}px) scale(${(1 + (z - 1) * 0.35).toFixed(4)})`
      shine.style.transform = `translate(${(sin(t * 0.32) * 170).toFixed(1)}px,${(cos(t * 0.27) * 70).toFixed(1)}px)`
      for (const th of B.order) th.draw(t)
      for (const l of B.links) l(t)
      for (const p of B.phrases) p(t)
    }
    B.ready = Promise.all([document.fonts.load(`600 80px ${SANS}`), document.fonts.load(`italic 400 90px ${SERIF}`)]).then(() => {
      B.draw(B.t)
    })
    /** Always last: hands the whole thing to the timeline. */
    B.play = () => {
      tl.add(gsap.to(art, { boardRun: p => B.draw(p * B.length), duration: B.length, ease: 'none' }), 0)
      B.draw(0)
      window.Board.cues = B.cues
      return B
    }
    return B
  }
  Board.Track = Track
})()
