// "Right now, I'm just talking to my phone. No camera. No editing."
const F = B.first
const { at, YELLOW } = F
const said = F.words

// ------------------------------------------------ the phone, with their own voice running out of it to both sides
B.cam.z.base = 1.1
const MIDDLE = 925, WAVE = 1090
B.look(-0.4, { z: 1 }, [2.2, 1])
// As tall as the picture, and from the first word on: this is their voice, and it is the first colour of the film.
const wave = F.wave(F.free('wave', { w: 1240, h: 1900, x: 540, y: 960, z: 20 }), 1240, 1900, { color: YELLOW, grows: true, pitch: 38, wide: 21, behind: 9 })
wave.set(-2, { o: 1 })
const phone = F.phone('phone', { x: 540, y: MIDDLE, z: 30, turn: -42, tip: 10 })
phone.set(-2, { o: 1, y: 1500, s: 0.8 }).to(-0.42, { y: MIDDLE, s: 1 }, [0.85, 0.84])
phone.turn.to(-0.42, -17, [1, 0.9]).to(at(3), -9, [1.6, 1])
phone.tip.to(-0.42, 0, [0.9, 0.9])

// On its screen the story lights up word by word, the way they read it a minute ago.
const lines = F.div(phone.screen, `left:46px;top:226px;width:${phone.inside.w - 60}px;font:600 106px/1.13 ${F.SANS};letter-spacing:-.035em;color:#fff`)
const spans = ['Right', 'now,', 'I’m', 'just', 'talking', 'to', 'my', 'phone.'].map((text, k) => {
  const e = document.createElement('span')
  e.textContent = text
  e.style.cssText = 'display:inline-block'
  lines.appendChild(e)
  lines.appendChild(k === 1 || k === 4 ? document.createElement('br') : document.createTextNode(' '))
  return e
})
const ring = F.div(phone.screen, 'left:50%;bottom:34px;width:142px;height:142px;margin-left:-71px;border-radius:50%;border:8px solid rgba(255,255,255,.95)')
const dot = F.div(ring, 'inset:11px;border-radius:50%;background:#ff3b30')
const clock = F.div(phone.screen, `left:0;top:34px;width:180px;text-align:center;font:600 38px/54px ${F.SANS};color:#fff;letter-spacing:-.01em;font-variant-numeric:tabular-nums`)
const inner = F.free('inner', { w: 10, h: 10, x: -4000, y: 0, z: 1 })
F.wave(inner, phone.inside.w, 400, { color: '#fff' })
F.div(phone.screen, `left:0;top:${WAVE - MIDDLE + 1590 / 2 - 24 - 200}px;width:${phone.inside.w}px;height:400px`).appendChild(inner.clip.firstChild)
inner.set(-2, { o: 1 })
phone.draws.push(t => {
  spans.forEach((e, k) => {
    const p = said[k].quiet ? 0 : F.soft((t - said[k].t + 0.06) / 0.14)
    e.style.color = `rgb(255,${Math.round(255 - 30 * p)},${Math.round(255 - 181 * p)})`
    e.style.opacity = (0.66 + 0.34 * p).toFixed(3)
    e.style.transform = `translateY(${(-7 * Math.sin(Math.PI * F.clamp((t - said[k].t + 0.05) / 0.3))).toFixed(2)}px)`
  })
  lines.style.opacity = (1 - F.soft((t - at(8)) / 0.25)).toFixed(3)
  dot.style.transform = `scale(${(0.86 + 0.2 * F.loud(t)).toFixed(3)})`
  const s = Math.floor(Math.max(0, t) / FIRST.speed)
  clock.textContent = `0:${String(s).padStart(2, '0')}`
})

// ------------------------------------------------ everything one would need for a film comes to the phone, uninvited
const cam = B.emoji('cam', { src: F.art('camera.webp'), size: 1240, x: 880, y: 1290, z: 44, float: 5, s: 0.62 })
cam.come(at(2), { from: 'right', feel: [0.62, 0.74], r: 4 })
const clap = B.emoji('clap', { src: E('clapper-board'), size: 470, x: 160, y: 1330, z: 46, float: 6, r: -14 })
clap.come(at(3) + 0.02, { from: 'left', feel: [0.55, 0.68] })
const horn = B.emoji('horn', { src: E('megaphone'), size: 430, x: 905, y: 235, z: 45, float: 6, r: 8 })
horn.come(at(5), { from: 'above', feel: [0.55, 0.66] })
phone.turn.to(at(7) - 0.04, 5, [0.5, 0.62])
phone.beat(at(7) + 0.02, 0.035)

// "No camera": it pushes itself to the front, and the phone knocks it out of the picture
const shot = at(8) - 0.04
cam.over(shot, 60).to(shot, { x: 545, y: 735, s: 1.0, r: 0 }, [0.4, 0.7])
clap.to(shot, { x: 190, y: 1190, r: -4 }, [0.45, 0.7])
const hit = F.in(9, 0.5)
F.hit = hit
phone.turn.to(hit - 0.13, 46, [0.26, 0.8]).to(hit + 0.1, -12, [0.7, 0.66])
phone.over(hit - 0.16, 62).over(hit + 0.34, 30)
phone.to(hit - 0.13, { x: 420, s: 1.05 }, [0.26, 0.8]).to(hit + 0.12, { x: 540, s: 1 }, [0.6, 0.7])
cam.to(hit, { x: 1720, y: -420, r: 170 }, [0.75, 1]).k.o.to(hit + 0.36, 0, [0.14, 1])
clap.to(hit + 0.05, { x: -620, y: 260, r: -190 }, [0.75, 1]).k.o.to(hit + 0.4, 0, [0.14, 1])
horn.to(hit + 0.03, { x: 1620, y: -260, r: 150 }, [0.7, 1]).k.o.to(hit + 0.36, 0, [0.14, 1])
B.jolt(hit + 0.02, 9)

// "No editing": a whole editing desk comes in, and bursts
const come = at(10) - 0.2
const desk = B.card('desk', { w: 1010, h: 900, x: 540, y: 690, z: 50, rad: 44, float: 0, color: '#171a2e' })
desk.layer(-1, 99, l => {
  const box = (x, y, w, h, css) => `<div style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;${css}"></div>`
  l.innerHTML = box(0, 0, 1010, 62, 'background:#22263f') + ['#ff5f57', '#febc2e', '#28c840'].map((c, k) => box(28 + k * 34, 22, 20, 20, `border-radius:50%;background:${c}`)).join('')
    + box(34, 92, 610, 330, `border-radius:16px;background:url(${F.art('clouds.jpg')}) 50% 66%/cover`) + box(34, 92, 610, 330, 'border-radius:16px;border:4px solid #ffe14a')
    + [0, 1, 2, 3].map(k => box(676, 100 + k * 84, 300, 18, 'border-radius:9px;background:#343a5c') + box(676, 100 + k * 84, [190, 240, 90, 160][k], 18, 'border-radius:9px;background:#6f7bff') + box(660 + [190, 240, 90, 160][k], 91 + k * 84, 36, 36, 'border-radius:50%;background:#fff')).join('')
    + box(0, 452, 1010, 4, 'background:#2b3050') + Array.from({ length: 34 }, (_, k) => box(20 + k * 30, 470, 3, k % 5 ? 12 : 24, 'background:#59608a')).join('') + [0, 1, 2, 3].map(k => box(24, 512 + k * 94, 962, 82, 'border-radius:14px;background:#1f2340')).join('')
})
const parts = [
  [24, 512, 330, '#6f7bff', 'sunset'], [364, 512, 240, '#6f7bff', 'city'], [614, 512, 372, '#6f7bff', 'clouds'], [120, 606, 280, '#ff8a5c'], [470, 606, 190, '#ffcf2e'],
  [700, 606, 240, '#ff8a5c'], [24, 700, 560, '#2fbf8f', 0], [594, 700, 392, '#2fbf8f', 0], [210, 794, 430, '#e0569b'], [650, 794, 250, '#e0569b'],
]
const beatOf = Kit.random('parts')
const clips = parts.map(([x, y, w, c, pic], k) => {
  const th = B.card(`part${k}`, { w, h: 82, x: 35 + x + w / 2, y: 240 + y + 41, z: 54 + (k % 3), rad: 14, float: 0, color: c })
  if (pic) F.div(th.clip, `inset:6px;border-radius:9px;background:url(${F.art(`${pic}.jpg`)}) 0 45%/76px auto repeat-x`)
  if (pic === 0) F.div(th.clip, 'inset:0', Array.from({ length: Math.floor(w / 11) }, (_, n) => { const h = 10 + beatOf() * 52; return `<div style="position:absolute;left:${8 + n * 11}px;top:${41 - h / 2}px;width:5px;height:${h}px;border-radius:3px;background:rgba(255,255,255,.75)"></div>` }).join(''))
  if (pic === undefined) F.div(th.clip, `left:16px;top:35px;width:${w * 0.45}px;height:12px;border-radius:6px;background:rgba(0,0,0,.28)`)
  return th
})
;[desk, ...clips].forEach(th => th.come(come, { from: 'left', feel: [0.42, 0.8] }))
const head = B.card('head', { w: 6, h: 420, x: 330, y: 930, z: 58, rad: 3, float: 0, color: '#ff3b30' })
F.div(head.clip.parentNode, 'left:-13px;top:-16px;width:32px;height:32px;border-radius:9px;background:#ff3b30')
head.come(come, { from: 'left', feel: [0.42, 0.8] }).to(come + 0.2, { x: 760 }, 0.9)
const snip = B.emoji('snip', { src: E('scissors'), size: 430, x: 900, y: 250, z: 59, float: 5, r: 10 })
snip.come(at(10) + 0.06, { from: 'above', feel: [0.42, 0.62] })
const burst = F.in(11, 0.8)
F.burst = burst
phone.turn.to(burst - 0.14, -44, [0.26, 0.8]).to(burst + 0.12, 0, [0.7, 0.7])
phone.over(burst - 0.16, 62).over(burst + 0.36, 30)
phone.to(burst - 0.14, { x: 660, s: 1.05 }, [0.26, 0.8]).to(burst + 0.12, { x: 540, s: 1 }, [0.6, 0.72])
clips.forEach((th, k) => {
  const p = th.p
  const [dx, dy] = [p.x - 540, p.y - 760]
  th.to(burst, { x: 540 + dx * 4 + (k % 2 ? 300 : -300), y: p.y + dy * 3.4 + (k % 3 - 1.6) * 420, r: (k % 2 ? 1 : -1) * (70 + k * 17) }, [0.8, 1]).k.o.to(burst + 0.4, 0, [0.14, 1])
})
desk.to(burst, { x: 40, y: 2500, r: -38 }, [0.8, 1]).k.o.to(burst + 0.42, 0, [0.14, 1])
head.to(burst, { x: 1500, y: 300, r: 120 }, [0.7, 1]).k.o.to(burst + 0.35, 0, [0.14, 1])
snip.to(burst, { x: 1600, y: -300, r: 200 }, [0.75, 1]).k.o.to(burst + 0.38, 0, [0.14, 1])
B.jolt(burst + 0.02, 9)

// ------------------------------------------------ what they say to that stands on the phone, and turns with it
const low = `left:0;top:${1372 - MIDDLE + 1590 / 2 - 24}px;width:${phone.inside.w}px;font-size:100px`
F.line(phone.draws, phone.screen, low, [[8, 'No'], [9, 'camera', 1]], at(10) - 0.12)
F.line(phone.draws, phone.screen, low, [[10, 'No'], [11, 'editing', 1]], at(12) - 0.1)
