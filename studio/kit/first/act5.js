// "And all I did was talk."
const F = B.first
const { at, end } = F
// It begins while they say "screen", so that the phone is there, and small enough for the words below it, when they say "And".
const T0 = F.back
const long = Kit.said('story').length

// ------------------------------------------------ the whole film was on their phone all the time: the camera goes back, and there it is
const Z = 0.64, CY = 1108
B.look(T0, { x: 540, y: CY, z: Z }, [1.75, 1])
B.look(at(40), { z: Z + 0.012 }, [2.6, 1])
/** From a place on the screen to a place in the world, once the camera is there. */
const place = (x, y) => ({ x: 540 + (x - 540) / Z, y: CY + (y - 800) / Z })
const frame = F.free('frame', { w: 1080, h: 1920, x: 540, y: 960, z: 800 })
{
  const NS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('width', 1080)
  svg.setAttribute('height', 1920)
  svg.setAttribute('style', 'position:absolute;left:0;top:0;overflow:visible')
  svg.innerHTML = '<defs><radialGradient id="first-ground" gradientUnits="userSpaceOnUse" cx="540" cy="600" r="2300" gradientTransform="translate(540 600) scale(.72 1) translate(-540 -600)"><stop offset="0" stop-color="#3450ff"/><stop offset=".45" stop-color="#1a34dc"/><stop offset="1" stop-color="#0a1566"/></radialGradient><linearGradient id="first-metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eef0f7"/><stop offset=".3" stop-color="#8d94a8"/><stop offset=".6" stop-color="#d4d8e4"/><stop offset="1" stop-color="#6d7387"/></linearGradient></defs><path fill="url(#first-ground)" fill-rule="evenodd"/><path fill="none" stroke="rgba(2,6,50,.34)" stroke-width="90" style="filter:blur(34px)"/><path fill="url(#first-metal)" fill-rule="evenodd"/><path fill="#05060c" fill-rule="evenodd"/>'
  frame.clip.appendChild(svg)
  const [ground, shade, metal, black] = svg.querySelectorAll('path')
  const round = F.track(0)
  round.to(T0, 132, [0.4, 1])
  const rect = (g, r) => `M${-g + r} ${-g}H${1080 + g - r}A${r} ${r} 0 0 1 ${1080 + g} ${-g + r}V${1920 + g - r}A${r} ${r} 0 0 1 ${1080 + g - r} ${1920 + g}H${-g + r}A${r} ${r} 0 0 1 ${-g} ${1920 + g - r}V${-g + r}A${r} ${r} 0 0 1 ${-g + r} ${-g}Z`
  frame.draws.push(t => {
    const r = round.v(t)
    const wide = 30 * F.soft((t - T0) / 0.3) + 0.01
    ground.setAttribute('d', `M-2600 -2600H3700V4600H-2600Z${rect(wide * 1.4, r + wide * 1.4)}`)
    shade.setAttribute('d', rect(wide * 1.4 + 26, r + wide * 1.4))
    metal.setAttribute('d', rect(wide * 1.45, r + wide * 1.45) + rect(wide, r + wide))
    black.setAttribute('d', rect(wide, r + wide) + rect(0, r))
  })
  const island = F.div(frame.clip, 'left:397px;top:38px;width:286px;height:82px;border-radius:41px;background:#05060c')
  frame.draws.push(t => (island.style.opacity = F.soft((t - T0 - 0.1) / 0.3).toFixed(3)))
}
frame.set(T0 - 0.01, { o: 1 })

// ------------------------------------------------ on it, their first video
const p3 = FIRST.pictures[2]
const lastOne = B.card('last', { w: 1084, h: 1924, x: 540, y: 960, z: 90, rad: 0, float: 0, color: '#12161f' })
const look = F.picture(lastOne.clip, p3, { clip: 'clip-first-c', glide: [at(36), long], home: true })
// It is pushed in from the side, also when it is the same one again: two sizes of one picture that melt into each other look like a mistake.
lastOne.set(at(36), { o: 1, x: 540 + 1200 }).to(at(36), { x: 540 }, [0.62, 0.94])
lastOne.draws.push(t => look.fill(1084, 1924, 1.02 + 0.05 * F.clamp((t - at(36)) / (long - at(36))), t))
// Ours is dark enough for the letters by itself, theirs may be anything.
F.div(lastOne.clip, `inset:0;background:linear-gradient(rgba(0,6,30,0) 50%,rgba(0,6,30,${p3.own ? 0.7 : 0.26}) 82%)`)
const done = end(40) + 0.12
F.done = done
lastOne.draws.push(F.write(lastOne.clip, [{ text: 'My first', size: 250, y: 1452, serif: 1, from: done, until: done + 0.4 }, { text: 'video', size: 330, y: 1762, serif: 1, color: F.YELLOW, from: done + 0.36, until: done + 0.66 }]))

// ------------------------------------------------ and below it what it was made of: a voice, and somebody who listened
const wave = F.wave(F.free('wave2', { w: 2100, h: 620, ...place(540, 1732), z: 805 }), 2100, 620, { color: F.YELLOW, grows: true, pitch: 43, wide: 22, after: F.end(40) + 0.1 })
wave.k.o.to(T0 + 0.25, 1, [0.35, 1])
const yappy = B.emoji('yappy', { src: F.art('yappy.webp'), size: 470, ...place(540, 1732), z: 812, float: 4 })
yappy.come(at(37), { from: 'below', feel: [0.6, 0.72] })
yappy.hop(at(40), 0.42, 50).to(at(40), { r: -7 }, [0.4, 0.6]).to(at(40) + 0.32, { r: 6 }, [0.4, 0.6]).to(at(40) + 0.64, { r: 0 }, [0.5, 0.7])

// ------------------------------------------------ once its name is written, the pictures from the wall come out from behind the phone
const wall = F.free('wall', { w: 1080, h: 1920, x: 540, y: 960, z: 802 })
const show = done + 0.86
wall.set(show, { o: 1 })
// Everything but the phone: what lies behind it is hidden by it.
wall.clip.style.clipPath = 'path(evenodd, "M-2000 -2000H3080V4000H-2000ZM132 -44H948A176 176 0 0 1 1124 132V1788A176 176 0 0 1 948 1964H132A176 176 0 0 1 -44 1788V132A176 176 0 0 1 132 -44Z")'
const theirs = FIRST.pictures.filter((p, k) => p.own && FIRST.pictures.findIndex(x => x.file === p.file) === k)
;['hotdog', 'leaves', 'car', 'cookies', 'waves', 'coffee', 'plants', 'sunset'].forEach((name, k) => {
  const side = k % 2 ? 1 : -1
  const card = F.div(wall.clip, 'width:336px;height:372px;border-radius:44px;overflow:hidden;background:#12161f;border:12px solid #fff;box-sizing:border-box;box-shadow:0 26px 50px -14px rgba(0,6,60,.6)')
  // Theirs come first, one on each side.
  const p = theirs[[3, 2, 1, 4].indexOf(k)]
  if (p) F.picture(card, p, { w: 312, h: 348 })
  else F.div(card, `inset:0;background:url(${F.art(`${name}.jpg`)}) 50% 60%/cover`)
  const [out, y] = [F.track(0), 210 + Math.floor(k / 2) * 470 + (k % 2) * 90]
  out.to(show + 0.07 * ((k * 3) % 8), 1, [0.52, 0.68])
  wall.draws.push(t => {
    const v = out.v(t)
    card.style.transform = `translate(${(540 + side * F.lerp(300, 706, v) - 168).toFixed(1)}px,${(y - 186).toFixed(1)}px) rotate(${(side * F.lerp(-14, [5, -4, 6, -5][Math.floor(k / 2)], v) + Math.sin(t * 1.1 + k) * 0.8).toFixed(2)}deg)`
  })
})
yappy.beat(show + 0.1, 0.06)
