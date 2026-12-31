const o = 420
const gone = (ids, at, to) => ids.forEach((n, k) => T.get(n).go(at + (k % 4) * 0.02, { to }))
// a landscape as big as the picture
const land = (id, z, svg) => {
  const c = B.card(id, { w: 1120, h: 2600, x: o + 540, y: 660, z, rad: 0, color: 'transparent', float: 0 })
  c.box.style.boxShadow = 'none'
  c.layer(0, 99, l => (l.innerHTML = `<svg viewBox="-20 -640 1120 2600" fill="none">${svg}<image href="${E('cloud')}" x="730" y="50" width="340"/></svg>`))
  return c
}

// ------------------------------------------------ 15. "So how do you do this?"
gone(['t4', 'bl0', 'bl1', 'bl2', 'b2', ...[0, 1, 2, 3, 4, 5, 6, 7].map(k => `vb${k}`)], 48.2, 'right')
gone(['t3', 'b1', ...[0, 1, 2, 3].map(k => `va${k}`)], 48.2, 'left')
gone(['chart', 'study'], 48.2, 'above'); B.hear(48.22, 'swish-out')
// a workbench, the tools hang under the words
const bench = B.card('workbench', { w: 1200, h: 660, x: o + 540, y: 1660, z: 182, rad: 40, color: '#7d4f2f', float: 0 })
bench.layer(0, 99, l => (l.innerHTML = '<div style="height:70px;background:#b9814f"></div>' + ['hammer-and-wrench', 'paintbrush', 'gear', 'scissors'].map((n, k) => `<img src="${E(n)}" style="position:absolute;left:${92 + k * 260}px;top:316px;width:236px">`).join('')))
bench.come(48.2, { from: 'below', feel: [0.42, 0.9] }).go(50.34, { to: 'below' })
const you = B.tile('you', { src: E('shopping-bags'), size: 700, x: o + 540, y: 980, z: 180, fill: 0.66, float: 6 })
you.come(48.26, { from: 'below', feel: [0.52, 0.64] }); B.hear(48.4, 'thud', -3); B.jolt(48.42, 7)
const youTag = B.tag('youTag', 'You', { size: 72, x: o + 540, y: 1312, z: 183, look: 'green' })
youTag.come(48.7, { from: 'you', feel: 'pop' }); B.hear(48.74, 'pop-a')
B.badge('you', 'hmm', { src: E('thinking-face'), size: 360, at: 48.56, until: 49.5, corner: 'right:-140px;top:-200px' }); B.hear(48.6, 'pop-b', -2)
;[[190, 330, -12], [110, 740, 9], [900, 280, 12], [340, 530, -8], [540, 210, 5]].forEach(([x, y, r], k) => {
  B.tag(`w?${k}`, '?', { size: 112, weight: 700, look: k % 2 ? 'white' : 'red', x: o + x, y, r, z: 178, float: 9 }).come(48.8 + k * 0.08, { from: 'you', feel: [0.46, 0.56] }).go(49.5 + k * 0.02, { to: 'you', feel: [0.36, 1] })
  B.hear(48.88 + k * 0.08, `tick-${'abc'[k % 3]}`, 1)
})

// ------------------------------------------------ 16. "Ask yourself: what does my customer need right before they need me?"
B.hear(49.52, 'pull', -4)
you.beat(49.64, 0.12)
const ask = B.emoji('ask', { src: E('speech-balloon'), size: 800, x: o + 480, y: 370, z: 182, float: 6 })
ask.come(49.62, { from: 'you', feel: [0.46, 0.6] }).go(50.36, { to: 'you', feel: [0.4, 1] }); B.hear(49.7, 'pop-c', 1)
const askQ = B.tag('askQ', '?', { size: 190, weight: 700, look: 'red', x: o + 480, y: 345, z: 183, float: 6 })
askQ.come(49.9, { from: 'ask', feel: [0.42, 0.5] }).go(50.36, { to: 'you', feel: [0.4, 1] }); B.hear(49.96, 'pop-a')
// a road over the whole height: the customer below, you at its end, the question between them
const LOW = { x: o + 290, y: 1040 }, HALF = { x: o + 770, y: 760 }, TOP = { x: o + 320, y: 330 }
const WAY = 'M720 2000C720 1600 290 1480 290 1040C290 840 770 960 770 760C770 540 320 560 320 330C320 160 620 160 620 -60V-640'
const road = land('way', 0, `<path d="M-20 560Q500 300 1100 640V2000H-20" fill="#2b8a5e"/><path d="M-20 1080Q420 800 1100 1000V2000H-20" fill="#1f7550"/><path d="M-20 1420Q560 1240 1100 1480V2000H-20" fill="#155c3d"/><path d="${WAY}" stroke="#6bb48d" stroke-width="196"/><path d="${WAY}" stroke="#0c3a27" stroke-width="172"/>`)
road.come(50.3, { from: 'below', feel: [0.6, 0.9] }); B.emoji('hut', { src: E('house'), size: 460, x: o + 250, y: 1750, z: 176, float: 2 }).come(50.42, { from: 'below' }); B.hear(50.8, 'pop-c', -5)
you.to(50.34, { ...TOP, s: 0.6 }, [0.55, 0.72]); youTag.to(50.34, { x: TOP.x, y: 566 }, [0.55, 0.72]); B.hear(50.36, 'swish-in', -3)
const cust = B.emoji('cust', { src: E('man'), size: 480, ...LOW, z: 181, float: 6 })
cust.come(50.5, { from: 'left', feel: [0.5, 0.64] }); B.hear(50.62, 'pop-a')
const custTag = B.tag('custTag', 'Your customer', { size: 54, x: LOW.x, y: 1286, z: 189 })
custTag.come(50.98, { from: 'cust', feel: 'pop' }); B.hear(51.02, 'pop-b', -2)
const q = B.tag('q', '?', { size: 210, weight: 700, look: 'red', ...HALF, z: 184, float: 4 })
q.come(51.38, { from: 'big', feel: 'drop' }); B.hear(51.44, 'thud', 1); B.jolt(51.45, 9); cust.kick(51.46, -14, 10, -3); you.kick(51.46, -14, -10, 3)
B.link('cust', 'q', { at: 51.6, until: 55.0, bend: 0, draw: 0.24, speed: 1.2, wide: 9 }); B.link('q', 'you', { at: 52.0, until: 54.1, bend: 0, draw: 0.24, speed: 1.2, wide: 9 })
const here = B.emoji('here', { src: E('backhand-index-pointing-right'), size: 340, x: HALF.x, y: 330, z: 185, float: 4, r: 90 })
here.come(52.0, { from: 'above', feel: [0.46, 0.6] }).to(52.3, { y: 390 }, [0.26, 0.6]).to(52.46, { y: 330 }, [0.3, 0.8]).to(52.66, { y: 390 }, [0.26, 0.6]).go(53.5, { to: 'above' })
B.hear(52.1, 'pop-a', -2); B.hear(52.32, 'tick-a', 2); B.hear(52.68, 'tick-b', 2); q.beat(52.36, 0.1).beat(52.72, 0.1)
cust.hop(52.62, 0.4, 90); B.hear(53.0, 'drop', -4)
you.beat(53.14, 0.2); B.hear(53.14, 'shimmer', -1); youTag.beat(53.16, 0.14)
B.badge('you', 'nm', { src: E('sparkles'), size: 300, at: 53.14, until: 53.8, corner: 'right:-120px;top:-110px' })

// ------------------------------------------------ 17. "If you take wedding photos, your customer plans a budget first. So give them a free budget calculator."
youTag.go(53.86, { to: 'small' })
const cam = B.emoji('cam', { src: E('camera'), size: 560, ...TOP, z: 186, float: 6 })
cam.come(54.0, { from: 'you', feel: [0.46, 0.56] }); you.go(54.04, { to: 'small' }); B.hear(54.04, 'pop-a')
B.badge('cam', 'fl', { src: E('high-voltage'), size: 260, at: 54.5, until: 54.86, corner: 'right:-40px;top:-20px', feel: 'snap' }); B.hear(54.52, 'click', 3); B.hear(54.54, 'shimmer', -1); cam.beat(54.52, 0.14)
;[['wedding', 830, 260, 8], ['ring', 230, 1760, -8], ['bouquet', 800, 1780, 6]].forEach(([n, x, y, r], k) => {
  const p = B.card(`ph${k}`, { w: 390, h: 450, x: o + x, y, z: 187 + k, rad: 26, r, float: 7 })
  p.layer(0, 99, l => (l.innerHTML = `<div style="position:absolute;inset:26px 26px 94px;border-radius:16px;background:${['#ffc9d6', '#bcdcf7', '#f8dc9c'][k]}"></div><img src="${E(n)}" style="position:absolute;left:60px;top:56px;width:270px">`))
  p.come(54.58 + k * 0.1, { from: 'cam', feel: [0.5, 0.64] }).go(56.0 + k * 0.03, { to: k ? 'below' : 'above' }); B.hear(54.68 + k * 0.1, `pop-${'abc'[k]}`, -1)
})
const bride = B.emoji('woman-with-veil', { src: E('woman-with-veil'), size: 500, ...LOW, z: 188, float: 6 })
const groom = B.emoji('groom', { src: E('man-in-tuxedo'), size: 470, ...LOW, z: 187, float: 6 })
cust.go(55.2, { to: 'small' }); bride.come(55.2, { from: 'pop', feel: [0.44, 0.56] }); groom.come(55.42, { from: 'woman-with-veil', x: o + 460, y: 1050, feel: [0.5, 0.64] })
bride.to(55.42, { x: o + 210 }, [0.5, 0.7]); custTag.to(55.42, { x: o + 340 }, [0.5, 0.7]); B.hear(55.26, 'pop-b'); B.hear(55.5, 'pop-c')
const money = B.tile('money', { src: E('money-bag'), size: 440, ...HALF, z: 190, fill: 0.74, float: 4 })
q.go(55.94, { to: 'small' }); money.come(55.94, { from: 'big', feel: 'drop' }); B.hear(56.02, 'thud'); B.jolt(56.03, 8); cam.kick(56.04, -14, -8, -4)
const bud = B.tag('bud', 'Budget', { size: 72, x: HALF.x, y: 1004, z: 191, look: 'green' })
bud.come(56.22, { from: 'money', feel: 'pop' }); B.hear(56.28, 'pop-a', -2)
B.badge('money', 'one', { src: E('1st-place-medal'), size: 220, at: 56.58, until: 57.5, corner: 'left:-90px;top:-100px' }); B.hear(56.62, 'pop-c', 1); money.beat(56.6, 0.1)
;[[640, 400], [830, 290], [1000, 440]].forEach(([x, y], k) => { B.emoji(`mc${k}`, { src: E('coin'), size: 220, x: o + x, y, z: 189, float: 7, r: k * 25 }).come(56.3 + k * 0.08, { from: 'money', feel: [0.5, 0.6] }).go(57.3 + k * 0.03, { to: 'money', feel: [0.36, 1] }); B.hear(56.4 + k * 0.08, `tick-${'abc'[k]}`, 1) })
// the money bag opens into the real calculator, everybody looks over its edge
const calc = B.screen('calc', { states: R('wedding-calculator').states, w: 440, h: 440, ...HALF, z: 192, rad: 104, float: 3, top: 91 })
calc.set(57.4, { o: 0 }); calc.k.o.to(57.42, 1, [0.12, 1]); B.plate(57.3, 59.7)
calc.to(57.42, { x: o + 540, y: 1300, w: 1000, h: 1940, rad: 52 }, [0.6, 0.84]); B.hear(57.44, 'swish-long')
money.go(57.46, { to: 'small' }); bud.go(57.4, { to: 'small' }); custTag.go(57.36, { to: 'left' })
bride.to(57.4, { x: o + 200, y: 215, s: 0.8 }, 'glide'); groom.to(57.4, { x: o + 460, y: 225, s: 0.8 }, 'glide'); cam.to(57.4, { x: o + 850, y: 220, s: 0.7 }, 'glide')
const free3 = B.tag('free3', 'FREE', { size: 150, weight: 700, look: 'red', x: o + 730, y: 1170, z: 200, r: -8, float: 2 })
free3.come(58.04, { from: 'big', feel: 'drop' }); B.hear(58.1, 'thud'); B.jolt(58.11, 11); calc.kick(58.12, 0, 18); bride.kick(58.12, 0, 14); cam.kick(58.12, 0, 14, 4)
// the budget goes in, and the page works it out
calc.type(58.16, 58.62, '20,000.00', 1, { x: 26, y: 282, w: 300, h: 38 }, { hold: 0.1 })
free3.go(58.72, { to: 'small' })
calc.turn(58.7, 2, 0.08).view(58.74, { y: 797 }, [0.62, 1]); B.hear(58.76, 'swish-in', -3); [0, 1, 2, 3].forEach(k => B.hear(58.84 + k * 0.07, `tick-${'abc'[k % 3]}`, -4))
calc.mark(59.14, { x: 40, y: 1171, w: 104, h: 26 }); B.hear(59.16, 'pop-c', 1); calc.beat(59.16, 0.03)
;[[120, 1760], [960, 1720], [400, 1820], [690, 1800]].forEach(([x, y], k) => { B.emoji(`cc${k}`, { src: E('coin'), size: 330, x: o + x, y, z: 197, float: 8, r: k * 30 }).come(58.86 + k * 0.07, { from: 'calc', feel: [0.5, 0.6] }); B.hear(58.96 + k * 0.07, `pop-${'abc'[k % 3]}`, -2) })

// ------------------------------------------------ 18. "If you run a moving company, your customer packs boxes first. So give them a free box calculator."
gone(['woman-with-veil', 'groom', 'hut'], 59.6, 'left'); road.to(59.62, { x: o - 580 }, [0.6, 1]).set(60.4, { o: 0 }); cam.go(59.6, { to: 'right' }); [0, 1, 2, 3].forEach(k => T.get(`cc${k}`).go(59.52 + k * 0.02, { to: 'calc' }))
calc.go(59.64, { to: 'small' }); B.hear(59.62, 'swish-out')
const street = land('drive', 0, '<path d="M-20 640Q560 480 1100 720V2000H-20" fill="#2b8a5e"/><path d="M-40 1130H1120V2000H-40" fill="#0c3a27" stroke="#6bb48d" stroke-width="16"/><path d="M-20 1700H1100" stroke="#cfe6da" stroke-width="24" stroke-dasharray="170 110"/>')
street.set(59.61, { x: o + 1640, o: 1 }).to(59.62, { x: o + 540 }, [0.6, 1]) // it pushes the meadow out
const truck = B.emoji('truck', { src: E('delivery-truck'), size: 900, x: o + 610, y: 890, z: 201, float: 3 })
truck.come(59.7, { from: 'right', feel: [0.8, 0.8] }); B.hear(59.76, 'swish-long', 1); B.hear(60.2, 'thud', -3); B.jolt(60.22, 6)
const mov = B.tag('mov', 'Moving company', { size: 50, x: o + 800, y: 800, z: 202, look: 'green' })
mov.come(60.46, { from: 'truck', feel: 'pop' }); B.hear(60.52, 'pop-a', -2)
// it brakes, and boxes tumble out of the back
;[[190, 300], [530, 220], [200, 1720], [840, 1740]].forEach(([x, y], k) => {
  B.emoji(`tb${k}`, { src: E('package'), size: 340, x: o + x, y, z: 199 + (k > 1) * 4, float: 6, r: k * 13 - 16 }).come(60.14 + k * 0.08, { from: 'truck', feel: [0.52, 0.64] }).hop(60.14 + k * 0.08, 0.42, 170).go(60.92 + k * 0.03, { to: 'truck', feel: [0.42, 1], late: 0.2 })
  B.hear(60.36 + k * 0.08, `pop-${'abc'[k % 3]}`, -1)
})
truck.kick(60.2, 16, 0, 3)
const home = B.emoji('home', { src: E('house-with-garden'), size: 700, x: o + 340, y: 420, z: 200, float: 4 })
home.come(60.96, { from: 'above', feel: [0.5, 0.62] }); B.hear(61.12, 'thud', -2); B.jolt(61.14, 7); truck.to(60.96, { x: o + 690, y: 940, s: 0.84 }).kick(61.14, 0, 14, 1); mov.to(60.96, { x: o + 850, y: 865, s: 0.84 })
const fam = B.emoji('fam', { src: E('person-curly-hair'), size: 360, x: o + 170, y: 1010, z: 204, float: 5 })
fam.come(61.28, { from: 'home', feel: [0.46, 0.6] }); B.hear(61.34, 'pop-b')
const fam2 = B.emoji('fam2', { src: E('man-beard'), size: 350, x: o + 440, y: 1060, z: 203, float: 5 })
fam2.come(61.44, { from: 'home', feel: [0.46, 0.6] }); B.hear(61.5, 'pop-c', -2)
// what is in the house flies into boxes, and the boxes pile up from the lower edge
;['couch-and-lamp', 'teddy-bear', 'potted-plant', 'laptop'].forEach((n, k) => { B.emoji(`it${k}`, { src: E(n), size: 290, x: o + [720, 940, 560, 830][k], y: [190, 330, 420, 560][k], z: 205, float: 6 }).come(61.7 + k * 0.08, { from: 'home', feel: [0.5, 0.64] }).to(62.24 + k * 0.05, { x: o + 540, y: 900, s: 0.3 }, [0.4, 1]).k.o.to(62.44 + k * 0.05, 0, [0.16, 1]); B.hear(61.8 + k * 0.08, `pop-${'abc'[k % 3]}`, -2) })
truck.to(61.7, { x: o + 800, y: 600, s: 0.66 }, 'glide'); mov.to(61.7, { x: o + 850, y: 545, s: 0.72 }, 'glide')
const pile = [5, 6, 5, 4, 2, 1].flatMap((n, row) => Array.from({ length: n }, (_, k) => [540 + (k - (n - 1) / 2) * 240, 1850 - row * 185]))
pile.forEach(([x, y], k) => B.emoji(`bx${k}`, { src: E('package'), size: 330, x: o + x, y, z: 206 + k, float: 1 }).come(62.0 + k * 0.022, { from: 'above', feel: [0.42, 0.62] }))
;[0, 1, 2, 3, 4, 5].forEach(k => B.hear(62.16 + k * 0.09, 'thud', -8 + k))
gone(['fam', 'fam2'], 61.96, 'left'); home.to(61.96, { x: o + 280, y: 390, s: 0.8 }, 'glide')
B.badge('bx22', 'one2', { src: E('1st-place-medal'), size: 220, at: 62.66, until: 63.4, corner: 'right:-90px;top:-80px' }); B.hear(62.7, 'pop-c', 2); T.get('bx22').beat(62.68, 0.14)
pile.forEach((p, k) => T.get(`bx${k}`).kick(62.72, 0, -14 - k, k % 2 ? 2 : -2))
// the upper ones become the page, the rest holds it
const pack = B.screen('pack', { states: R('box-calculator').states, w: 330, h: 330, x: o + 540, y: 1100, z: 205, rad: 60, float: 3, top: 0 })
pack.set(63.36, { o: 0 }); pack.k.o.to(63.38, 1, [0.12, 1])
pile.slice(16).forEach((p, k) => T.get(`bx${16 + k}`).go(63.3 + (6 - k) * 0.02, { to: { x: o + 540, y: 1100 }, feel: [0.3, 1], late: 0.1 })); B.hear(63.3, 'pull')
pack.to(63.4, { y: 845, w: 880, h: 1150, rad: 52 }, [0.6, 0.82]); B.hear(63.42, 'swish-long')
home.to(63.4, { x: o + 190, y: 160, s: 0.52 }, 'glide').over(63.4, 204); truck.to(63.4, { x: o + 850, y: 170, s: 0.44 }, 'glide').over(63.4, 204); mov.go(63.36, { to: 'right' })
const free4 = B.tag('free4', 'FREE', { size: 150, weight: 700, look: 'red', x: o + 750, y: 730, z: 232, r: 7, float: 2 })
free4.come(64.0, { from: 'big', feel: 'drop' }); B.hear(64.09, 'thud'); B.jolt(64.1, 11); pack.kick(64.11, 0, 18); truck.kick(64.11, 0, 14, 3); home.kick(64.11, 0, 14, -3)
// four rooms, press, it counts the boxes
pack.turn(63.86, 1, 0.06); B.hear(63.86, 'key-1', 2); B.hear(63.96, 'key-2', 2)
B.pointer([{ at: 63.8, x: o + 980, y: 1330 }, { at: 63.92, x: o + 590, y: 1160, press: 64.36 }, { at: 64.6, x: o + 940, y: 1330, gone: 64.9 }])
pack.press(64.36, { x: 41, y: 406, w: 348, h: 49, rad: 8 }); pack.kick(64.38, 0, 10)
free4.go(64.42, { to: 'small' })
pack.turn(64.46, 2, 0.05).view(64.46, { y: 675 }, [0.66, 1]); B.hear(64.48, 'swish-in', -3); B.hear(64.52, 'shimmer', -1)
;[[701, 64.86], [930, 64.98], [1158, 65.1]].forEach(([y, at], k) => { pack.mark(at, { x: 160, y: y + 4, w: 108, h: 24 }, { until: 65.5 }); B.hear(at + 0.02, `pop-${'abc'[k]}`, 1) })
;[[110, 560], [980, 620], [960, 1060], [120, 990]].forEach(([x, y], k) => { B.emoji(`pb${k}`, { src: E('package'), size: 280, x: o + x, y, z: 221, float: 8, r: k * 14 - 20 }).come(64.76 + k * 0.08, { from: 'pack', feel: [0.5, 0.6] }); B.hear(64.86 + k * 0.08, `pop-${'abc'[k % 3]}`, -1) })
