const SHOP = L('shopify-logo')
const o = 420
const gone = (ids, at, to) => ids.forEach((n, k) => T.get(n).go(at + (k % 4) * 0.02, { to }))
const [pack, bench] = ['pack', 'workbench'].map(n => T.get(n))

// ------------------------------------------------ 19. "Just like Shopify, you help one step early, then lead people to your offer."
gone(['home', 'pb0', 'pb3'], 65.5, 'left'); gone(['truck', 'pb1', 'pb2'], 65.5, 'right'); B.hear(65.5, 'swish-out')
gone(['drive', ...Array.from({ length: 16 }, (_, k) => `bx${k}`)], 65.76, 'below')
// three free tools on the workbench: two of yours, and the one from Shopify in front
bench.over(65.5, 229).come(65.6, { from: 'below' }); B.hear(65.94, 'thud', -6)
pack.over(65.7, 227).turn(65.62, 1).view(65.62, { y: 0 }, 'jump').to(65.56, { w: 470, h: 860, x: o + 825, y: 930, rad: 44 }, [0.6, 0.86])
const calc2 = B.screen('calc2', { states: [R('wedding-calculator').states[0]], w: 470, h: 860, x: o + 255, y: 930, z: 227, rad: 44, float: 4, top: 94 })
calc2.come(65.54, { from: 'left', feel: [0.5, 0.7] }); B.hear(65.68, 'pop-a')
const cut = { corner: 'left:-6px;top:-112px', text: 'FREE', size: 116 }
B.badge('calc2', 'cf', { ...cut, at: 65.86 }); B.badge('pack', 'pf', { ...cut, at: 65.98, corner: 'right:-6px;top:-112px' }); B.hear(65.92, 'tick-a', 2); B.hear(66.04, 'tick-b', 2)
const shop5 = B.tile('shop5', { src: SHOP, size: 480, x: o + 540, y: 620, z: 230, fill: 0.7, float: 6 })
shop5.come(66.18, { from: 'above', feel: [0.46, 0.58] }); B.hear(66.32, 'thud'); B.jolt(66.34, 9); pack.kick(66.34, 0, 18, 2); calc2.kick(66.34, 0, 18, -2)
const same = B.screen('same', { states: [R('name-tool').states[0]], w: 540, h: 940, x: o + 540, y: 900, z: 228, rad: 44, float: 4, top: 100 })
same.come(66.46, { from: 'shop5', feel: [0.5, 0.66] }); shop5.to(66.46, { y: 240, s: 0.7 }, [0.5, 0.66]); B.hear(66.54, 'pop-b')
B.badge('same', 'sf', { ...cut, size: 144, at: 66.7, corner: 'left:98px;top:762px' }); B.hear(66.74, 'pop-c', -1)

// a stair over the whole height: the free tool one step before the offer
gone(['shop5'], 67.0, 'above'); gone(['calc2', 'same'], 67.0, 'left'); bench.go(67.0, { to: 'below' }); B.hear(67.02, 'swish-out', -3)
const YA = 1180, YB = 860
const step = (id, x, top, z, color, from) => {
  const c = B.card(id, { w: 600, h: 2000 - top, x: o + x, y: 1000 + top / 2, z, rad: 40, float: 0, color })
  c.layer(0, 99, l => (l.innerHTML = '<div style="height:26px;background:#8fd0ac"></div><div style="height:100%;background:repeating-linear-gradient(#0000 0 124px,#0b2a1c33 124px 132px)"></div>'))
  return c.come(from === 'left' ? 66.9 : 66.96, { from, feel: [0.5, 0.8] })
}
step('s1', 240, YA, 226, '#1d7450', 'left'); step('s2', 840, YB, 225, '#2b8a5e', 'right'); B.hear(67.14, 'thud', -4)
const you2 = B.tile('you2', { src: E('shopping-bags'), size: 540, x: o + 810, y: YB - 270, z: 231, fill: 0.66, float: 2 })
you2.come(67.08, { from: 'above', feel: [0.5, 0.62] }); B.hear(67.24, 'pop-a')
const offer = B.tag('offer', 'Your offer', { size: 68, x: o + 810, y: YB + 130, z: 232, look: 'green' })
pack.to(67.06, { x: o + 265, y: YA - 310, w: 440, h: 620, rad: 40 }, [0.52, 0.72])
const tw = B.tag('tw', 'Your free tool', { size: 58, x: o + 265, y: YA + 120, z: 232 })
tw.come(67.5, { from: 'pack', feel: 'pop' }); B.hear(67.54, 'pop-b')
B.badge('tw', 'st1', { text: '1', size: 124, color: '#95bf47', ink: '#0b2415', at: 67.7, corner: 'left:-24px;top:-98px' }); pack.beat(67.72, 0.12); B.hear(67.72, 'tick-a', 3)
const early = B.emoji('early2', { src: E('stopwatch'), size: 370, x: o + 260, y: 265, z: 230, float: 6 })
early.come(67.66, { from: 'pack', feel: [0.5, 0.6] }); B.hear(67.8, 'pop-a', -2)
pack.hop(67.94, 0.36, 90); B.hear(68.28, 'drop', -3)
// people wait below, look up, and come up the stair, one after the other
const folk = ['woman-blonde-hair', 'man-beard', 'woman-curly-hair', 'older-person', 'man', 'person-curly-hair']
folk.forEach((n, k) => {
  const at = 68.46 + k * 0.17
  const h = B.emoji(`f${k}`, { src: E(n), size: 270, x: o + 90 + k * 180, y: 1690, z: 233 + k, float: 0 }).come(67.2 + k * 0.05, { from: 'below' })
  h.to(at, { x: o + 262, y: YA - 125 }, [0.42, 0.9]).hop(at, 0.3, 80)
  h.to(at + 0.34, { x: o + 560, y: YB - 125 }, [0.42, 0.9]).hop(at + 0.34, 0.3, 150)
  const [x, y] = [[540, 250], [700, 225], [865, 225], [1020, 260], [620, 100], [945, 95]][k]
  h.to(at + 0.68, { x: o + x, y, s: 0.8 }, [0.5, 0.66])
  B.hear(at + 0.28, `tick-${'abc'[k % 3]}`, 2); B.hear(at + 0.62, `pop-${'abc'[k % 3]}`, -2)
})
const more = ['woman-red-hair', 'boy', 'person-raising-hand', 'girl', 'man-construction-worker'].map((n, k) => B.emoji(`mo${k}`, { src: E(n), size: 330, x: o + 80 + k * 230, y: 1840, z: 239, float: 5 }).come(67.3 + k * 0.05, { from: 'below' }))
;[0, 1, 2].forEach(k => B.hear(67.4 + k * 0.1, `tick-${'abc'[k]}`, -3))
B.badge('offer', 'st2', { text: '2', size: 124, color: '#95bf47', ink: '#0b2415', at: 69.3, corner: 'left:-24px;top:-98px' })
offer.come(69.4, { from: 'you2', feel: 'pop' }); B.hear(69.46, 'pop-c', 1)
you2.beat(69.6, 0.2); B.hear(69.6, 'shimmer'); B.jolt(69.62, 6)

// ------------------------------------------------ 20. "That's how you get new clients."
gone(['s1', 'pack', 'tw', 'early2'], 69.96, 'left'); gone(['s2', 'offer'], 69.96, 'below'); B.hear(69.98, 'swish-out', -2)
you2.to(70.0, { x: o + 540, y: 710, s: 1.3 }, [0.55, 0.7])
const round = [[180, 230], [540, 200], [900, 230], [130, 730], [950, 730], [540, 1210]]
folk.forEach((n, k) => T.get(`f${k}`).to(70.04 + k * 0.04, { x: o + round[k][0], y: round[k][1], s: 1.16 }, [0.55, 0.7]))
;[[270, 1040], [810, 1040], [270, 440], [810, 440]].forEach(([x, y], k) => {
  B.tag(`nc${k}`, 'New client', { size: 56, x: o + x, y, z: 245 + k, src: E(['party-popper', 'handshake', 'red-heart', 'dollar-banknote'][k]), float: 4, r: k % 2 ? 3 : -3 }).come(70.5 + k * 0.17, { from: 'you2', feel: [0.46, 0.6] })
  B.hear(70.56 + k * 0.17, `pop-${'abca'[k]}`, 2); you2.beat(70.5 + k * 0.17, 0.05)
})
folk.forEach((n, k) => T.get(`f${k}`).hop(71.02 + (k % 3) * 0.06, 0.36, 70)); more.forEach((h, k) => h.hop(71.0 + k * 0.06, 0.36, 90)); B.hear(71.04, 'shimmer', 1); B.jolt(71.38, 5)

// ------------------------------------------------ 21. "Follow for more SEO tips like this."
folk.forEach((n, k) => T.get(`f${k}`).go(71.62 + k * 0.025, { to: 'you2', feel: [0.42, 1], late: 0.18 })); [0, 1, 2, 3].forEach(k => T.get(`nc${k}`).go(71.6 + k * 0.03, { to: 'you2', feel: [0.42, 1], late: 0.18 })); B.hear(71.62, 'pull')
const btn = B.card('btn', { w: 900, h: 260, x: o + 540, y: 720, z: 250, rad: 130, float: 3 })
const word = (l, s) => (l.innerHTML = `<div style="position:absolute;inset:0;text-align:center;font:600 128px/254px &quot;Instrument Sans&quot;;letter-spacing:-.03em;color:#0b2415">${s}</div>`)
btn.layer(0, 72.56, l => word(l, 'Follow'))
btn.layer(72.56, 99, l => { l.style.background = '#95bf47'; word(l, 'Following') })
btn.set(71.84, { w: 440, h: 440, y: 710, rad: 104, o: 0 }); btn.k.o.to(71.86, 1, [0.12, 1]); btn.to(71.86, { w: 900, h: 260, y: 720, rad: 130 }, [0.5, 0.7]); you2.go(71.88, { to: 'small' }); B.hear(71.9, 'swish-in')
B.pointer([{ at: 71.98, x: o + 980, y: 1300 }, { at: 72.06, x: o + 700, y: 760, press: 72.52 }, { at: 73.0, x: o + 900, y: 940, gone: 73.9 }])
B.hear(72.52, 'click', 3); btn.beat(72.54, 0.12); B.hear(72.6, 'shimmer', 1); B.jolt(72.56, 6)
more.forEach((h, k) => h.hop(72.56 + k * 0.04, 0.34, 90).go(72.92 + k * 0.03, { to: 'below' }))
// the whole cast once more, in a ring over the whole height
const cast = [
  ['emoji', E('camera'), 400, 200, 280], ['emoji', E('woman-cook'), 420, 560, 250], ['tile', L('google-logo'), 280, 900, 270], ['tile', SHOP, 320, 850, 1130],
  ['emoji', E('delivery-truck'), 400, 890, 1740], ['emoji', E('chart-increasing'), 340, 560, 1770], ['emoji', E('cookie'), 330, 180, 1730], ['emoji', E('light-bulb'), 340, 230, 1130],
]
cast.forEach(([kind, src, size, x, y], k) => {
  const n = (k * 5 + 3) % 8, at = (n < 3 ? 72.04 : 72.4) + n * 0.12
  B[kind](`z${k}`, { src, size, x: o + x, y, z: 240 + k, float: 9, r: (k * 37) % 16 - 8 }).come(at, { from: y > 1500 ? 'below' : 'btn', feel: [0.52, 0.62] })
  B.hear(at + 0.1, `pop-${'abc'[n % 3]}`, -1)
})
cast.forEach((c, k) => T.get(`z${k}`).kick(73.62 + k * 0.02, (c[3] - 540) * 0.05, (c[4] - 960) * 0.03, 5)); btn.beat(73.6, 0.07); B.hear(73.62, 'drop')
// the ring turns on by one place, so it never stands still
cast.forEach((c, k) => { const to = cast[(k + 7) % 8]; T.get(`z${k}`).to(74.12 + k * 0.03, { x: o + to[3], y: to[4] }, [1.5, 1]).hop(74.14 + k * 0.03, 0.7, 26) })
B.hear(74.2, 'swish-long', -4)
