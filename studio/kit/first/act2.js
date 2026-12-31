// "But watch what happens to my words. They turn into pictures."
const F = B.first
const { at, lerp } = F
const said = F.words
const [phone, wave] = [T.get('phone'), T.get('wave')]

// ------------------------------------------------ the phone lies down, and the words they have said so far come out of it
const down = at(12)
phone.to(down, { y: 1590, s: 1.02 }, [0.6, 0.9])
phone.tip.to(down, 63, [0.55, 0.82])
phone.turn.to(down, 0, [0.5, 1])
wave.to(down, { y: 1360, s: 0.9 }, [0.6, 1])
const shine = F.free('shine', { w: 1500, h: 1700, x: 540, y: 640, z: 28 })
F.div(shine.clip, 'inset:0;background:linear-gradient(to top,rgba(176,196,255,.78),rgba(150,175,255,.24) 58%,rgba(150,175,255,0));clip-path:polygon(33% 100%,67% 100%,100% 0,0 0)')
shine.k.o.to(down + 0.08, 1, [0.3, 1])

const CELL = { w: 348, h: 378 }
const cell = k => ({ x: 540 + ((k % 3) - 1) * 366, y: 192 + Math.floor(k / 3) * 388 })
const small = ['leaves', 'forest', 'hotdog', 'waves', 'city', 'car', 'rain', '', 'cookies', 'cafe', 'clouds', 'plants', 'coffee', 'wind', 'moon']
/** Which card carries which word of the story. What is being said right now lands in the middle of the picture, one word after the other, and can be
 *  read there like a line: that is why it doesn't stand below once more. */
const SAYS = [[1, 12], [2, 13], [3, 14], [4, 15], [5, 16], [6, 17], [7, 18]]
/** What was said before fills the wall in between, first where the phone lies. */
const BEFORE = [[10, 4], [13, 9], [9, 7], [11, 11], [8, 0], [14, 1], [12, 10], [0, 3]]
const first = at(12) + 0.1, last = at(18) - 0.08
const cards = [...SAYS.map(([k, w]) => ({ k, w, now: true, t: at(w) })), ...BEFORE.map(([k, w], n) => ({ k, w, t: lerp(first, last, n / BEFORE.length) }))].sort((a, b) => a.k - b.k)
// Nobody said it: then another word that was said stands on that card.
const others = said.map((_, k) => k).filter(k => !said[k].quiet && !cards.some(c => c.w === k))
for (const c of cards) if (said[c.w].quiet) (c.w = others.shift()), (c.now = false)
/** Their own pictures get the best places: the middle, and the two next to it. Each of them once. */
const mine = Object.fromEntries([[7, 0], [4, 1], [10, 2]].filter(([, n]) => FIRST.pictures.findIndex(p => p.file === FIRST.pictures[n].file) === n))
const turnAt = k => (k === 7 ? at(22) - 0.16 : lerp(at(20), at(22) - 0.06, Math.min(1, Math.hypot(cell(k).x - 540, cell(k).y - 966) / 900) * 0.4 + ((k * 7) % 15) / 25))
cards.forEach(({ k, w, now, t: t0 }) => {
  const big = k === 7
  const text = said[w] ? said[w].s.replace(/[.,]$/, '') : ''
  const th = F.free(`w${k}`, { ...CELL, ...cell(k), z: big ? 66 : 40 + k, float: 3, s: big ? 1.07 : 1, r: ((k * 37) % 7) - 3 })
  th.come(t0, { from: { x: 540, y: 1500 }, feel: big ? [0.42, 0.6] : [0.5, 0.74] }).hop(t0, 0.34, big ? 60 : 150)
  th.to(turnAt(k), { r: 0 }, [0.4, 1])
  th.beat(turnAt(k) + 0.08, 0.06)
  const room = F.div(th.clip, 'inset:0;perspective:1500px')
  const flip = F.div(room, 'inset:0;transform-style:preserve-3d')
  const side = css => F.div(flip, `inset:0;border-radius:40px;overflow:hidden;backface-visibility:hidden;-webkit-backface-visibility:hidden;box-shadow:0 20px 44px -12px rgba(2,8,60,.55);${css}`)
  const size = Math.min(116, 545 / Math.max(1, text.length))
  // The fourth row lies behind the words on the screen: there the letters stand a little higher.
  const high = Math.floor(k / 3) === 3 ? 108 : 8
  side(`background:${now ? F.YELLOW : k % 2 ? '#fff' : '#dbe2ff'};color:${F.INK};font:600 ${size}px/${CELL.h - high}px ${F.SANS};letter-spacing:-.035em;text-align:center`).textContent = text
  const back = side('transform:rotateY(180deg);background:#12161f')
  const p = FIRST.pictures[mine[k]]
  if (p && (p.own || big)) F.picture(back, p, { w: CELL.w, h: CELL.h })
  else F.div(back, `inset:0;background:url(${F.art(`${small[k]}.jpg`)}) 50% 50%/cover`)
  const light = F.div(back, 'inset:0;background:linear-gradient(115deg,rgba(255,255,255,0) 30%,rgba(255,255,255,.55) 48%,rgba(255,255,255,0) 64%);background-size:320% 100%')
  const angle = F.track(0)
  angle.to(turnAt(k), 180, big ? [0.36, 0.8] : [0.5, 0.78])
  th.draws.push(t => {
    const a = angle.v(t)
    flip.style.transform = `rotateY(${a.toFixed(2)}deg)`
    light.style.backgroundPosition = `${(140 - a * 0.95).toFixed(1)}% 0`
  })
})
B.jolt(at(18) + 0.1, 6)
wave.k.o.to(at(13), 0, [0.4, 1])

// ------------------------------------------------ "pictures": the one in the middle becomes the whole screen
const open = at(22) + 0.08
F.open = open
const p1 = FIRST.pictures[0]
const hero = B.card('hero', { w: CELL.w * 1.07, h: CELL.h * 1.07, ...cell(7), z: 80, rad: 48, float: 0, color: '#12161f' })
hero.look = F.picture(hero.clip, p1, { clip: 'clip-first-a', glide: [open, at(23) + 0.3] })
hero.zoom = F.track(1)
hero.draws.push((t, q) => hero.look.fill(q.w, q.h, hero.zoom.v(t), t))
hero.set(open, { o: 1 }).to(open, { w: 1124, h: 1990, x: 540, y: 960, rad: 0 }, [0.48, 0.9])
hero.zoom.to(open, 1.09, 2.2)
// Light runs over it once, as over a print that somebody holds up.
const gloss = F.div(hero.clip, 'inset:0;background:linear-gradient(112deg,rgba(255,255,255,0) 38%,rgba(255,255,255,.42) 49%,rgba(255,255,255,.1) 54%,rgba(255,255,255,0) 62%);background-size:340% 100%')
hero.draws.push(t => (gloss.style.backgroundPosition = `${(130 - 160 * F.soft((t - open - 0.2) / 0.85)).toFixed(1)}% 0`))
T.get('w7').set(open + 0.02, { o: 0 })
cards.forEach(({ k }) => {
  if (k === 7) return
  const c = cell(k)
  T.get(`w${k}`).to(open, { x: 540 + (c.x - 540) * 2.3, y: 966 + (c.y - 966) * 1.7, s: 1.15 }, [0.6, 1]).k.o.to(open + 0.24, 0, [0.16, 1])
})
B.jolt(open + 0.12, 7)
phone.set(open + 0.4, { o: 0 })
shine.set(open + 0.4, { o: 0 })
