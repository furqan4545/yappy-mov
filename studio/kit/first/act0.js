// What the acts share. Nothing in this film happens at a second: everything hangs on a word of the story, by its number (film.json), so it
// fits whoever reads it. FIRST is what the studio found out about this very recording: how loud the voice is, the pictures, the music.
const { PI, abs, min, max, round, hypot, sin, cos, exp } = Math
const F = (B.first = {})
const said = Kit.said('story').words
F.words = said
/** A little before the word, so that things land in it. */
F.at = k => max(0, said[k].t - 0.05)
F.end = k => said[k].e
/** Some way through a word: 0 its beginning, 1 its end. */
F.in = (k, p) => said[k].t + (said[k].e - said[k].t) * p
F.clamp = (v, a = 0, b = 1) => min(b, max(a, v))
F.lerp = (a, b, p) => a + (b - a) * p
F.soft = p => ((p = F.clamp(p)), p * p * (3 - 2 * p))
F.track = v => new Board.Track(v)
F.BLUE = '#1530E0'
F.INK = '#0B1033'
F.YELLOW = '#FFE14A'
F.SANS = '"Instrument Sans", "Helvetica Neue", sans-serif'
F.SERIF = '"Instrument Serif", "Times New Roman", serif'
const art = n => `assets/first/${n}`
F.art = art

/** How loud the voice is at this moment of the film, 0 to 1. It is their own voice, not a drawing of one. */
F.loud = t => {
  const k = t * FIRST.voice.rate
  const a = FIRST.voice.loud[Math.floor(k)] || 0
  const b = FIRST.voice.loud[Math.floor(k) + 1] || 0
  return k < 0 ? 0 : F.lerp(a, b, k % 1) / 99
}
/** How loud the music is in one of its twelve parts, from low to high. Nothing before it comes in. */
F.music = (t, part) => {
  const { from, enters, rate, bands } = FIRST.music
  if (t < enters) return 0
  const k = Math.floor((t / FIRST.speed + from) * rate)
  const v = n => Number(bands[n * 12 + part]) || 0
  return ((v(k) + v(k + 1)) / 18) * F.soft((t - enters) / 0.12)
}
F.div = (parent, css, html = '') => {
  const e = document.createElement('div')
  e.style.cssText = `position:absolute;${css}`
  e.innerHTML = html
  parent.appendChild(e)
  return e
}
/** A thing without a ground of its own, in which anything may stand, also over its edges. */
F.free = (id, o) => {
  const th = B.card(id, { float: 0, ...o, color: 'transparent', rad: 0 })
  th.clip.style.overflow = 'visible'
  return th
}
F.canvas = (parent, w, h) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.style.cssText = `position:absolute;left:0;top:0;width:${w}px;height:${h}px`
  parent.appendChild(c)
  return c.getContext('2d')
}

/** The voice as bars: it begins in the middle, where somebody speaks, and runs out to both sides. `behind`: so many bars to each side are hidden
 *  by what stands in front, so the voice is on the first one that is seen. */
F.wave = (th, w, h, o = {}) => {
  const g = F.canvas(th.clip, w, h)
  const pitch = o.pitch || 27
  const wide = o.wide || 14
  const n = Math.ceil(w / 2 / pitch)
  th.draws.push(t => {
    g.clearRect(0, 0, w, h)
    g.fillStyle = o.color || '#fff'
    for (let k = -n; k <= n; k++) {
      const d = abs(k)
      const grows = o.grows ? 0.42 + 0.58 * F.soft(d / (n * 0.7)) : 1 - 0.45 * F.soft(d / n)
      let v = F.loud(t - max(0, d - (o.behind || 0)) * 0.036)
      // When the voice is over, the music moves the bars on, a little.
      if (o.after && t > o.after) v = max(v, 0.62 * F.music(t, d % 9) * F.soft((t - o.after) / 0.5) * (1 - 0.5 * F.soft(d / n)))
      const tall = max(wide, v * h * grows * (0.72 + 0.28 * sin(d * 1.9 + t * 5)))
      g.beginPath()
      g.roundRect(w / 2 + k * pitch - wide / 2, (h - tall) / 2, wide, tall, wide / 2)
      g.fill()
    }
  })
  return th
}

/** A photo or clip in a box of any size, which it fills. A clip lies on its own last moment, in case it is over too soon. */
const show = (to, p, clip, css) => {
  const e = document.createElement('img')
  e.src = (clip && p.end) || p.still || p.file
  e.style.cssText = `position:absolute;display:block;object-fit:cover;${css}`
  to.appendChild(e)
  if (p.clip && clip) video(to, clip, `object-fit:cover;${css}`)
}
/**
 * One of the three pictures of the film. It fills whatever it stands in, sharp and without a gap, also as big as the screen. What has another shape
 * than the screen glides past slowly, from one side to the other or from the top down (`glide`: from when until when), so that more is seen than its
 * middle. `home`: the other way round, and it ends in the middle, for the one that is seen last.
 */
F.picture = (parent, p, o = {}) => {
  const shape = p.w / p.h
  const tall = shape < 9 / 16
  const [w0, h0] = tall ? [1080, 1080 / shape] : [1920 * shape, 1920]
  const box = F.div(parent, `left:50%;top:50%;width:${w0}px;height:${h0}px`)
  show(box, p, o.clip, 'left:0;top:0;width:100%;height:100%')
  const [from, until] = o.glide || [0, 0]
  // At a pace at which one can look: of a very wide one only the middle goes past.
  const part = min(1, ((until - from) * 340) / max(1, w0 - 1080, h0 - 1920))
  /** Fills a frame of this size. `zoom` is on top of that, `t` is the moment, for what glides. */
  box.fill = (w, h, zoom = 1, t = 0) => {
    const k = max(w / w0, h / h0) * zoom
    const spare = [w0 * k - w, h0 * k - h]
    const p2 = F.soft((t - from) / max(0.01, until - from))
    const past = part * (o.home ? (1 - p2) / 2 : p2 - 0.5)
    const x = tall ? 0 : -past * spare[0]
    // Upright, what matters stands a little above the middle.
    const y = tall ? (0.08 - past * 0.84) * spare[1] : F.clamp((0.5 - (p.focus ?? 0.4)) * h0 * k, -spare[1] / 2, spare[1] / 2)
    box.style.transform = `translate(-50%,-50%) translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${k.toFixed(4)})`
  }
  box.fill(o.w || 1080, o.h || 1920)
  return box
}
/** A photo or clip whole, as a print on white paper that lies on the stage. */
F.print = (id, p, o) => {
  const shape = p.w / p.h
  const [w, h] = shape > o.w / o.h ? [o.w, o.w / shape] : [o.h * shape, o.h]
  const th = B.card(id, { ...o, w: w + 32, h: h + 32, rad: 26 })
  show(th.clip, p, o.clip, `left:16px;top:16px;width:${w}px;height:${h}px;border-radius:13px`)
  return th
}
/** The renderer finds clips in the text of the page (see film.ts). Here it goes to where it is seen. */
function video(parent, id, css) {
  const v = document.getElementById(id)
  if (!v) return
  v.style.cssText = `position:absolute;${css}`
  parent.appendChild(v)
}

/** A phone with a thickness, that can be turned: phone.tip and phone.turn, in degrees. */
F.phone = (id, o) => {
  const W = 740, H = 1590, R = 122, T = 48
  const th = F.free(id, { ...o, w: W, h: H })
  th.tip = F.track(o.tip || 0)
  th.turn = F.track(o.turn || 0)
  const room = F.div(th.clip, 'inset:0;perspective:2400px')
  const body = F.div(room, 'inset:0;transform-style:preserve-3d')
  for (let k = 0; k <= 12; k++) {
    const z = -T / 2 + (T * k) / 12
    const edge = k === 0 || k === 12
    F.div(body, `inset:${edge ? 2 : 0}px;border-radius:${R}px;transform:translateZ(${z}px);background:linear-gradient(100deg,#5a6072,${k % 12 < 3 ? '#8d94a8' : '#c9cedd'} 18%,#8a90a4 52%,#e6e9f2 84%,#6b7184);${k ? '' : 'box-shadow:0 70px 110px -10px rgba(2,6,44,.6)'}`)
  }
  const face = F.div(body, `inset:7px;border-radius:${R - 7}px;background:#05060c;transform:translateZ(${T / 2 + 0.6}px)`)
  const screen = F.div(face, `inset:17px;border-radius:${R - 24}px;overflow:hidden;background:linear-gradient(#3a55ff,${F.BLUE} 48%,#0c1ea6)`)
  F.div(face, 'left:50%;top:40px;width:186px;height:54px;margin-left:-93px;border-radius:27px;background:#05060c')
  const glare = F.div(face, `inset:0;border-radius:${R - 7}px;background:linear-gradient(115deg,rgba(255,255,255,0) 34%,rgba(255,255,255,.2) 45%,rgba(255,255,255,.05) 55%,rgba(255,255,255,0) 66%);background-size:300% 100%`)
  th.screen = screen
  th.inside = { w: W - 48, h: H - 48 }
  th.draws.push(t => {
    const [a, b] = [th.tip.v(t), th.turn.v(t) + sin(t * 0.9) * 1.6]
    body.style.transform = `rotateX(${a.toFixed(3)}deg) rotateY(${b.toFixed(3)}deg)`
    glare.style.backgroundPosition = `${(50 + b * 2.1 + a * 0.6).toFixed(2)}% 0`
  })
  return th
}

/** Words that write themselves: each letter is drawn as a line first and then fills. rows: [{ k, text, size, y, serif, color }], k: the word that
 *  says it, or `from` and `until`. What has the same y stands side by side in the middle. A word nobody said isn't written, and leaves no hole. */
F.write = (parent, all, o = {}) => {
  const rows = all.filter(r => r.k === undefined || !said[r.k].quiet)
  const NS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('width', 1080)
  svg.setAttribute('height', o.h || 1920)
  svg.setAttribute('style', 'position:absolute;left:0;top:0;overflow:visible;filter:drop-shadow(0 6px 22px rgba(0,6,30,.45))')
  parent.appendChild(svg)
  const ruler = document.createElement('canvas').getContext('2d')
  const letters = []
  const font = r => (r.serif ? `italic 400 ${r.size}px ${F.SERIF}` : `600 ${r.size}px ${F.SANS}`)
  const width = (r, text) => {
    ruler.font = font(r)
    ruler.letterSpacing = `${((r.serif ? -0.015 : -0.03) * r.size).toFixed(2)}px`
    return ruler.measureText(text).width
  }
  for (const r of rows) {
    const line = rows.filter(x => x.y === r.y)
    const gap = r.size * 0.24
    const wide = line.reduce((w, x) => w + width(x, x.text) + gap, -gap)
    const left = 540 - wide / 2 + line.slice(0, line.indexOf(r)).reduce((w, x) => w + width(x, x.text) + gap, 0)
    const from = r.from ?? said[r.k].t - 0.05
    const until = r.until ?? F.in(r.k, 0.82)
    ;[...r.text].forEach((c, n) => {
      if (c === ' ') return
      const e = document.createElementNS(NS, 'text')
      e.setAttribute('x', left + width(r, r.text.slice(0, n)))
      e.setAttribute('y', r.y)
      e.setAttribute('style', `font:${font(r)};fill:${r.color || '#fff'};stroke:${r.color || '#fff'};stroke-width:${max(2.4, r.size * 0.012)};stroke-linecap:round`)
      e.textContent = c
      svg.appendChild(e)
      const long = r.size * 7
      e.style.strokeDasharray = `${long} ${long}`
      letters.push({ e, long, at: F.lerp(from, until, n / r.text.length), y: r.size * 0.05 })
    })
  }
  return t => {
    for (const { e, long, at, y } of letters) {
      const p = F.clamp((t - at) / 0.42)
      e.style.visibility = p > 0 ? 'visible' : 'hidden'
      if (!p) continue
      e.style.strokeDashoffset = (long * (1 - p) ** 1.6).toFixed(1)
      e.style.strokeOpacity = (1 - F.soft((p - 0.7) / 0.3)).toFixed(3)
      e.style.fillOpacity = F.soft((p - 0.3) / 0.55).toFixed(3)
      e.style.transform = `translateY(${(y * (1 - F.soft(p * 1.4))).toFixed(2)}px)`
    }
  }
}

/**
 * A few words in one line that belong to a thing and go where it goes, for whatever moves too much to have them stand in front of it. They come like
 * the ones under the picture. words: [[number, text, strong?]]. A word nobody said isn't shown. `plate`: the colour of a ground under them that grows
 * with the words, for what stands in front of white cards.
 */
F.line = (draws, parent, css, words, until, plate) => {
  const own = words.filter(([k]) => !said[k].quiet)
  if (!own.length) return
  const line = F.div(parent, `text-align:center;white-space:nowrap;color:#fff;font:600 84px/1.08 ${F.SANS};letter-spacing:-.03em;text-shadow:0 0 26px rgba(0,8,60,.5);${css}`)
  const under = plate && F.div(line, `border-radius:36px;background:${plate};box-shadow:0 14px 34px -10px rgba(0,14,16,.5)`)
  const spans = own.map(([k, text, strong], n) => {
    const e = document.createElement('span')
    e.textContent = text
    e.style.cssText = `position:relative;display:inline-block;${n ? 'margin-left:.24em;' : ''}${strong ? `font-family:${F.SERIF};font-style:italic;font-weight:400;font-size:1.2em;letter-spacing:-.015em` : ''}`
    line.appendChild(e)
    return { e, at: said[k].t }
  })
  const land = p => 1 - (1 - F.clamp(p)) ** 3
  draws.push(t => {
    const gone = F.soft((t - until) / 0.14)
    const seen = t >= spans[0].at - 0.12 && gone < 1
    line.style.visibility = seen ? 'visible' : 'hidden'
    if (!seen) return
    line.style.opacity = (1 - gone).toFixed(3)
    if (under && spans[0].e.offsetWidth) {
      const left = spans[0].e.offsetLeft
      const wide = spans.reduce((w, { e, at }) => F.lerp(w, e.offsetLeft + e.offsetWidth - left, land((t - at + 0.12) / 0.2)), 0)
      Object.assign(under.style, { left: `${left - 40}px`, top: '-16px', width: `${wide + 80}px`, height: `${line.offsetHeight + 32}px` })
      under.style.opacity = F.soft((t - spans[0].at + 0.12) / 0.1).toFixed(3)
    }
    for (const { e, at } of spans) {
      const p = land((t - at + 0.05) / 0.26)
      e.style.opacity = p.toFixed(3)
      e.style.filter = p < 0.98 ? `blur(${((1 - p) * 9).toFixed(1)}px)` : 'none'
      e.style.transform = `translateY(${((1 - p) * 16).toFixed(1)}px)`
    }
  })
}

/** The camera goes back while they say "screen", because that is where the whole film is. */
F.back = F.in(34, 0.1)

// The words under the picture, in the usual place. The other sentences are missing on purpose, because their words are in the picture already: the
// first one lights up on the phone, "No camera" and "No editing" go with it, "But watch what happens to my words" is what the cards say, and the one
// that says "they write themselves" does. A word nobody said isn't shown.
F.line(B.phrases, B.front, `left:0;top:${Board.WORDS}px;width:1080px;z-index:950`, [[19, 'They'], [20, 'turn'], [21, 'into', 1], [22, 'pictures', 1]], F.end(22) + 0.35, '#0c1a78')
const PHRASES = [
  [[23, 'They'], [24, 'find'], [25, 'their'], [26, 'own', 1], [27, 'music', 1]],
  [[35, 'And'], [36, 'all'], [37, 'I'], [38, 'did'], [39, 'was'], [40, 'talk', 1]],
]
/** The last ones stand below the phone, as soon as it is small enough for that. */
const below = F.back + 0.92
for (const words of PHRASES) {
  const own = words.filter(([k]) => !said[k].quiet)
  if (!own.length) continue
  const last = own[own.length - 1][0]
  const end = last > 34
  const when = (k, n) => (end ? max(said[k].t, below + n * 0.06) : said[k].t)
  // Before the words that write themselves, the ones below are gone.
  const until = last === 27 ? F.at(28) : F.end(last) + (end ? 0.6 : 0.35)
  const from = when(own[0][0], 0)
  B.say([{ from: from - 0.05, to: max(said[last].t + 0.2, until, when(last, own.length - 1) + 0.6), words: own.map(([k, text, strong], n) => [text, when(k, n), strong ? 1 : 0]) }], end ? { y: 1436 } : {})
}
