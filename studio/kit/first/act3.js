// "They find their own music."
const F = B.first
const { at } = F
const hero = T.get('hero')
const { beat, enters } = FIRST.music
const long = Kit.said('story').length

// ------------------------------------------------ the picture becomes the label of a record. The record player was behind it all along.
const X = 540, Y = 760
const T0 = at(23)
const deck = F.free('deck', { w: 1140, h: 2000, x: 540, y: 960, z: 12 })
deck.set(T0 - 0.1, { o: 1 })
F.div(deck.clip, `inset:0;background:url(${F.art('deck.jpg')}) 0 0/1140px 2000px`)
const glow = F.div(deck.clip, 'inset:0;background:radial-gradient(closest-side at 50% 40%,rgba(255,214,90,.75),rgba(255,190,60,.18) 70%,rgba(255,190,60,0))')
/** How long ago the last beat was, as a flash that dies away. */
const pulse = t => (t < enters - 0.02 ? 0 : Math.exp(-5.5 * (((t - enters + 0.02) / beat) % 1)))
deck.draws.push(t => (glow.style.opacity = (0.5 * pulse(t)).toFixed(3)))

const rays = F.free('rays', { w: 1500, h: 1500, x: X, y: Y, z: 13 })
rays.set(T0, { o: 1 })
{
  const g = F.canvas(rays.clip, 1500, 1500)
  const N = 96
  const colors = ['#FFE14A', '#FFFFFF', '#FF8A5C', '#FFE14A', '#FFFFFF', '#7FD6FF']
  rays.draws.push(t => {
    g.clearRect(0, 0, 1500, 1500)
    if (t < enters - 0.05) return
    g.lineCap = 'round'
    g.lineWidth = 15
    for (let k = 0; k < N; k++) {
      // The low notes are below, the high ones above, the same on both sides.
      const side = Math.abs(((k + N / 2) % N) - N / 2) / (N / 2)
      const p = side * 11
      const [a, b] = [Math.floor(p), Math.min(11, Math.floor(p) + 1)]
      const v = F.lerp(F.music(t, a), F.music(t, b), p % 1) * (0.8 + 0.2 * Math.sin(k * 2.4))
      const angle = Math.PI / 2 + (k / N) * 2 * Math.PI + t * 0.05
      const r = 508
      const h = 4 + v * 205
      g.strokeStyle = colors[k % colors.length]
      g.globalAlpha = F.soft((t - enters + 0.05) / 0.1)
      g.beginPath()
      g.moveTo(750 + Math.cos(angle) * r, 750 + Math.sin(angle) * r)
      g.lineTo(750 + Math.cos(angle) * (r + h), 750 + Math.sin(angle) * (r + h))
      g.stroke()
    }
  })
}
const disc = B.emoji('disc', { src: F.art('vinyl.webp'), size: 956, x: X, y: Y, z: 14, float: 0 })
disc.set(T0 - 0.05, { o: 1, s: 1 })
const sheen = F.div(disc.box, 'inset:14px;border-radius:50%;mix-blend-mode:screen;background:conic-gradient(from 20deg,rgba(190,200,255,0) 0 6%,rgba(190,200,255,.34) 12%,rgba(190,200,255,0) 19% 53%,rgba(255,220,180,.3) 61%,rgba(190,200,255,0) 69%)')
disc.draws.push(t => (sheen.style.transform = `rotate(${(Math.sin(t * 2.1) * 5).toFixed(2)}deg)`))

const label = 386
hero.to(T0, { w: label, h: label, rad: label / 2, x: X, y: Y }, [0.6, 0.86])
hero.zoom.to(T0, 1.02, [0.6, 1])
// 33 turns a minute, once it has got going
hero.to(at(24), { r: 24 }, [0.9, 1]).to(at(26), { r: 24 + 174 * (long - at(26)) }, long - at(26))
const pin = F.free('pin', { w: 30, h: 30, x: X, y: Y, z: 82 })
F.div(pin.clip, 'inset:0;border-radius:50%;background:radial-gradient(circle at 38% 32%,#fff,#b9bfd2 55%,#5d6378);box-shadow:0 3px 8px rgba(0,0,0,.5)')
pin.come(T0 + 0.36, { from: 'pop' })

// ------------------------------------------------ the arm swings over, the needle goes down, and with the word the music is there
const arm = F.free('arm', { w: 560, h: 1200, x: 944, y: 492, z: 84 })
arm.set(T0 - 0.05, { o: 1 })
const tube = F.div(arm.clip, `inset:0;background:url(${F.art('arm.webp')}) 0 0/560px 1200px;transform-origin:280px 324px;filter:drop-shadow(-16px 26px 14px rgba(10,4,0,.42))`)
const swing = F.track(-25)
const lift = F.track(1.045)
swing.to(at(24), -3, [Math.max(0.5, (at(27) - at(24)) * 0.95), 1]).to(enters, 9, 7)
lift.to(enters - 0.12, 1, [0.2, 1])
arm.draws.push(t => (tube.style.transform = `rotate(${swing.v(t).toFixed(3)}deg) scale(${lift.v(t).toFixed(4)})`))
B.jolt(enters + 0.01, 8)
for (let k = 0; enters + k * beat < long; k++) {
  disc.beat(enters + k * beat, 0.02)
  hero.beat(enters + k * beat, 0.05)
}
;[['a', 160, 320, 330, -14], ['b', 925, 1240, 340, 12], ['c', 165, 1250, 300, 8], ['a', 850, 1690, 330, -8], ['b', 430, 1745, 300, 10], ['c', 480, 120, 250, 6]].forEach(([n, x, y, size, r], k) => {
  const t0 = enters + 0.02 + k * 0.07
  B.emoji(`note${k}`, { src: F.art(`note-${n}.webp`), size, x, y, r, z: 86 + k, float: 12 }).come(t0, { from: 'hero', feel: [0.5, 0.62] }).hop(t0, 0.42, 120)
})
