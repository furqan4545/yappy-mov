const SHOP = L('shopify-logo')
const o = 420 // the camera has moved on to the right by this much
const [maya2, shop4, store, road] = ['maya2', 'shop4', 'store', 'road'].map(n => T.get(n))
const maya = (at, x, y, tall, feel) => maya2.to(at, { x: o + x, y, s: tall / maya2.p.w }, feel)
// six real articles; the place of the link is in the list of what stands on the page
const PAGES = ['hubspot', 'quickbooks', 'indeed', 'buffer', 'medium', 'neilpatel'].map(id => ({ id, states: R(id).states, logo: L(`${id}-logo`), boxes: R(id).states[0].spots.filter(s => s.tag === 'a' && /shopify/i.test(s.text)) }))

// ------------------------------------------------ 11. "And the tool keeps bringing in people like Maya."
store.go(34.72, { to: 'right' }); for (let k = 0; k < 4; k++) T.get(`sc${k}`).go(34.7 + k * 0.02, { to: 'right' })
T.get('yay').go(34.7, { to: 'above' }); T.get('stopA').go(34.72, { to: 'small' }); T.get('stopB').go(34.72, { to: 'small' })
for (let k = 0; k < 6; k++) T.get(`land${k}`).go(34.9 + k * 0.04, { to: k > 2 ? 'above' : k ? 'right' : 'left' })
shop4.to(34.76, { x: o + 540, y: 640, s: 1.25 }, [0.5, 0.74]); B.hear(34.74, 'swish-out', -2)
const gen = R('name-tool').states[0]
const tool2 = B.screen('tool2', { states: [gen], w: 620, h: 900, x: o + 540, y: 670, z: 150, rad: 56, float: 4, top: 66 })
tool2.come(35.04, { from: 'shop4', feel: [0.5, 0.66] }); B.hear(35.1, 'thud', -3); B.jolt(35.12, 6)
shop4.over(35.0, 152).to(35.06, { x: o + 815, y: 290, s: 0.56 }, [0.5, 0.66])
maya(34.8, 400, 1207, 330, 'glide'); maya2.over(34.8, 160)
const magnet = B.emoji('magnet', { src: E('magnet'), size: 380, x: o + 540, y: 170, z: 156, float: 6 })
magnet.come(35.24, { from: 'above', feel: [0.46, 0.56] }); B.hear(35.36, 'drop')
// ten around the tool, five more on the road below the words
const crowd = [['woman-blonde-hair', 110, 510], ['man-beard', 970, 520], ['older-person', 108, 830], ['woman-curly-hair', 972, 840], ['man', 140, 1190], ['person-curly-hair', 940, 1190], ['woman', 140, 190], ['woman-red-hair', 960, 170], ['man-blonde-hair', 140, 1680], ['woman-white-hair', 940, 1680],
  ['man-curly-hair', 405, 1750], ['person-red-hair', 675, 1750], ['woman-bald', 262, 1885], ['man-white-hair', 540, 1895], ['person-blonde-hair', 818, 1885]]
crowd.forEach(([n, x, y], k) => {
  const at = 35.42 + (k % 10) * 0.105
  const h = B.emoji(`h${k}`, { src: E(n), size: 265, x: o + x, y, z: 140 + Math.floor(y / 100), float: 7 })
  h.come(at, { from: { x: o + 540 + (x - 540) * 2.6, y: 900 + (y - 900) * 2.2 }, feel: [0.56, 0.72], s: 1 })
  B.hear(at + 0.2, `pop-${'abc'[k % 3]}`, k < 10 ? -4 : -8)
  magnet.kick(at + 0.18, 0, 8, k % 2 ? 4 : -4)
})
maya(36.5, 540, 1130, 480, [0.5, 0.6])
const me = B.tag('me', 'Maya', { size: 58, x: o + 540, y: 1310, z: 161 })
me.come(36.7, { from: 'maya2', feel: 'pop' }); B.hear(36.62, 'pop-a'); B.hear(36.74, 'pop-c')

// ------------------------------------------------ 12. "People share it, and websites link to it."
magnet.go(37.2, { to: 'above' }); me.go(37.26, { to: 'small' })
crowd.forEach((n, k) => {
  const at = 37.46 + (k % 10) * 0.045
  B.badge(`h${k}`, `sh${k}`, { src: E('link'), plate: true, size: 116, at, corner: 'right:-14px;top:-20px' })
  T.get(`h${k}`).beat(at, 0.14)
  if (k % 2 === 0) B.hear(at + 0.02, `tick-${'abc'[(k / 2) % 3]}`, 0)
})
;[[6, 0], [0, 2], [2, 4], [4, 8], [7, 1], [1, 3], [3, 5], [5, 9]].forEach(([a, b], k) => B.link(`h${a}`, `h${b}`, { at: 37.56 + (k % 4) * 0.08, until: 38.24, bend: k < 4 ? -0.3 : 0.3, draw: 0.24, speed: 1.6 }))
maya2.go(38.26, { to: 'below' }); road.go(38.3, { to: 'below' })
crowd.forEach(([n, x, y], k) => T.get(`h${k}`).to(38.24 + (k % 5) * 0.02, { x: o + 540 + (x - 540) * 2.7, y: 900 + (y - 900) * 2.4 }, 'fly').k.o.to(38.46, 0, [0.2, 1]))
B.hear(38.26, 'swish-out', -2)
// the six pages are a wall, as high as the picture. In each row the link has its own height: under Google, beside the tool, above the words
B.plate(38.6, 48.2)
const walls = PAGES.map((p, k) => {
  const [above, logo] = [[200, 470], [100, 470], [24, 250]][Math.floor(k / 2)]
  const side = k % 2 ? 'right' : 'left'
  const s = B.screen(`w${k}`, { states: p.states, w: 528, h: 626, x: o + 270 + (k % 2) * 540, y: 320 + Math.floor(k / 2) * 640, z: 0, rad: 30, float: 3, zoom: 1.5, across: Math.min(143, p.boxes[0].x - 14), top: p.boxes[0].y - above })
  p.boxes.forEach((b, n) => s.mark(38.98 + k * 0.07 + n * 0.12, b, { color: '#ffd83d' }))
  s.come(38.32 + (5 - k) * 0.075, { from: side, feel: [0.5, 0.72] }); B.hear(38.48 + k * 0.075, `tick-${'abc'[k % 3]}`, 0)
  B.badge(`w${k}`, `wl${k}`, { src: p.logo, plate: true, size: 136, at: 38.6 + (5 - k) * 0.075, corner: `${side}:16px;top:${logo}px` })
  const link = s.spot(p.boxes[0], 40.4)
  B.card(`at${k}`, { w: 2, h: 2, x: link.x + (k % 2 ? -0.5 : 0.5) * link.w, y: link.y, z: 1, color: 'transparent', float: 0 }).set(38.9, { o: 1 }).set(41.6, { o: 0 }) // the line starts at the link itself
  B.link(`at${k}`, 'tool2', { at: 38.98 + k * 0.07, until: 41.36, bend: k % 2 ? 0.16 : -0.16, draw: 0.3, speed: 1.1, color: '#0a7a50', wide: 9 })
  tool2.beat(39.24 + k * 0.07, 0.03); B.hear(39.2 + k * 0.07, `pop-${'abc'[k % 3]}`, -4)
  return { s, side, logo, link }
})
tool2.to(38.4, { y: 960, s: 0.6 }, 'glide'); shop4.to(38.36, { x: o + 540, y: 645, s: 0.74 }, [0.5, 0.74])
const frame = B.card('frame', { w: 410, h: 578, x: o + 540, y: 960, z: 149, rad: 48, float: 0, color: '#95bf47' }).come(38.7, { from: 'tool2' }).go(41.5, { to: 'small' })
const chain = B.emoji('chain', { src: E('link'), size: 260, x: o + 730, y: 680, z: 157, float: 6 })
chain.come(39.0, { from: 'tool2', feel: [0.46, 0.56] }).go(39.9, { to: 'tool2' })

// ------------------------------------------------ 13. "Google looks at those links to decide who to show first."
const gee2 = B.tile('gee2', { src: L('google-logo'), size: 310, x: o + 540, y: 205, z: 170, fill: 0.6 })
shop4.go(39.86, { to: 'tool2' })
gee2.come(39.92, { from: 'above', feel: [0.48, 0.58] }); B.hear(40.04, 'thud'); B.jolt(40.06, 9)
walls.forEach(({ s }, k) => s.kick(40.06, 0, 18, k % 2 ? 1 : -1)); tool2.kick(40.06, 0, 22); frame.kick(40.06, 0, 22)
const glass = B.emoji('glass', { src: E('magnifying-glass-tilted-left'), size: 330, x: o + 540, y: 300, z: 172, float: 3 })
glass.come(40.3, { from: 'gee2', feel: [0.44, 0.7] })
;[0, 2, 4, 5, 3, 1].forEach((w, k) => {
  const { s, side, logo, link } = walls[w]
  glass.to(40.42 + k * 0.155, { x: link.x + 40, y: link.y + 40 }, [0.3, 0.9])
  B.badge(`w${w}`, `ok${w}`, { src: E('check-mark-button'), size: 120, at: 40.56 + k * 0.155, corner: `${side}:164px;top:${logo + 8}px` })
  s.beat(40.56 + k * 0.155, 0.04); B.hear(40.56 + k * 0.155, `pop-${'abc'[k % 3]}`, -2)
})
glass.go(41.4, { to: 'gee2', feel: [0.36, 1] })
walls.forEach(({ s }, k) => s.over(41.34, 140).go(41.34 + k * 0.03, { to: 'gee2', feel: [0.42, 1], late: 0.2 })); B.hear(41.36, 'pull', -1)
gee2.beat(41.62, 0.14)
// four places over the whole height, the last one under the words. The tool climbs from there to the first
const Y = n => [570, 870, 1170, 1700][n]
const row = (id, at, n, inside) => {
  const c = B.card(id, { w: 830, h: 270, x: o + 600, y: Y(n), z: 151, rad: 70, float: 2 })
  c.layer(0, 99, l => (l.innerHTML = inside))
  c.come(at, { from: n % 2 ? 'left' : 'right', feel: [0.5, 0.74] }); B.hear(at + 0.16, `tick-${'abc'[n % 3]}`, 0)
  return c
}
const grey = (a, b) => `<div style="position:absolute;left:44px;top:66px;width:138px;height:138px;border-radius:50%;background:#dfe9e3"></div><div style="position:absolute;left:224px;top:80px;width:${a}px;height:44px;border-radius:22px;background:#cbdad1"></div><div style="position:absolute;left:224px;top:154px;width:${b}px;height:34px;border-radius:17px;background:#e4ece7"></div>`
const rest = [[430, 540], [500, 450], [380, 520]].map(([a, b], k) => row(`g${k}`, 41.42 + k * 0.06, k, grey(a, b)))
const mineRow = row('g3', 41.6, 3, `<img src="${SHOP}" style="position:absolute;left:44px;top:66px;width:138px;height:138px;object-fit:contain"><div style="position:absolute;left:224px;top:34px;font:600 66px/70px &quot;Instrument Sans&quot;;color:#10291d;letter-spacing:-.025em;white-space:nowrap">Business name<br>generator</div><div style="position:absolute;left:224px;top:184px;font:500 42px/50px &quot;Instrument Sans&quot;;color:#0a7a50">shopify.com</div>`)
tool2.go(41.56, { to: { x: o + 600, y: Y(3) }, feel: [0.4, 1] })
mineRow.over(41.6, 158)
;[1, 2, 3, 4].forEach((n, k) => {
  B.tag(`no${n}`, String(n), { size: 64, weight: 700, x: o + 94, y: Y(k), z: 150, look: n === 1 ? 'green' : 'pale', float: 2 }).come(41.5 + k * 0.05, { from: 'left', feel: [0.46, 0.7] })
})
;[[41.98, 2], [42.34, 1], [42.76, 0]].forEach(([at, n], k) => {
  mineRow.to(at, { y: Y(n), s: 1.02 + k * 0.02 }, [0.36, 0.7])
  rest[n].to(at + 0.02, { y: Y(n + 1) }, [0.4, 0.78])
  B.hear(at + 0.08, k < 2 ? 'swish-in' : 'swish-long', -4); B.hear(at + 0.16, `pop-${'abc'[k]}`, 0)
})
B.badge('g3', 'gold', { src: E('1st-place-medal'), size: 250, at: 42.92, corner: 'right:-44px;top:-146px' })
B.hear(42.96, 'thud', -1); B.hear(43.0, 'shimmer'); B.jolt(42.97, 9)
rest.forEach((r, k) => r.kick(42.98 + k * 0.03, 0, 22, k % 2 ? 1.2 : -1.2)); gee2.kick(42.98, 0, -22, 4)
;[[130, 370], [890, 170], [940, 740], [230, 140]].forEach(([x, y], k) => B.emoji(`st${k}x`, { src: E(k % 2 ? 'sparkles' : 'star'), size: 200, x: o + x, y, z: 159, float: 8, r: k * 20 }).come(43.0 + k * 0.05, { from: 'g3', feel: [0.5, 0.6] }).go(43.62 + k * 0.02, { to: 'small' }))
mineRow.beat(43.36, 0.05)

// ------------------------------------------------ 14. "One study found this tool got about half as many visits as Shopify's whole blog."
// the others fall down and lie there in a heap until the bars come
rest.forEach((r, k) => { r.to(43.62 + k * 0.05, { x: o + 540, y: 1700 + k * 80, r: k % 2 ? 4 : -5 }, [0.6, 0.75]).go(44.6 + k * 0.03, { to: 'below' }); B.hear(43.94 + k * 0.06, 'thud', -8) })
;[1, 2, 3, 4].forEach((n, k) => T.get(`no${n}`).go(43.6 + k * 0.03, { to: 'left' }))
B.hear(43.62, 'swish-out', -1)
gee2.go(43.7, { to: 'above' })
mineRow.to(43.72, { x: o + 540, y: 960, s: 1.12 }, [0.6, 0.8])
const chart = B.emoji('chart', { src: E('bar-chart'), size: 460, x: o + 540, y: 290, z: 160, float: 6 })
chart.come(43.94, { from: 'above', feel: [0.5, 0.58] }); B.hear(44.08, 'pop-a')
const study = B.tag('study', 'One study', { size: 80, x: o + 540, y: 590, z: 161 })
study.come(44.14, { from: 'chart', feel: 'pop' }); B.hear(44.18, 'pop-b', -3)
const found = B.emoji('found', { src: E('magnifying-glass-tilted-left'), size: 440, x: o + 850, y: 1180, z: 162, float: 6 })
found.come(44.3, { from: 'right', feel: [0.46, 0.62] }).go(44.82, { to: 'right' }); B.hear(44.38, 'pop-c', -2); mineRow.kick(44.44, -14, 6, -2)
// two bars grow out of the lower edge, one twice as high as the other. `h` is what is seen of them
const top = h => 1920 - h
const bar = (id, x, color, at) => B.card(id, { w: 480, h: 300, x: o + x, y: top(240) + 150, z: 152, rad: 50, float: 0, color }).come(at, { from: 'below', feel: [0.4, 0.8] })
const grow = (c, page, at, h, feel) => { c.to(at, { h: h + 60, y: top(h) + h / 2 + 30 }, feel); page.to(at, { y: top(h) - 190 }, feel) }
const onTop = { w: 400, h: 400, y: top(240) - 190, rad: 48, float: 0 }
const b1 = bar('b1', 275, '#95bf47', 44.62); const b2 = bar('b2', 805, '#ffffff', 45.98)
const t3 = B.screen('t3', { states: [gen], x: o + 275, z: 153, top: 110, ...onTop })
mineRow.go(44.56, { to: { x: o + 275, y: onTop.y }, feel: [0.42, 1] })
t3.come(44.68, { from: { x: o + 540, y: 960 }, feel: [0.5, 0.7] }); B.hear(44.74, 'swish-in', -3); B.hear(44.9, 'thud', -4)
B.badge('t3', 't3l', { src: SHOP, plate: true, size: 130, at: 44.94, corner: 'left:-22px;top:-40px' })
// an empty place for the other one: twice as high
B.card('place', { w: 480, h: 1540, x: o + 805, y: top(1480) + 770, z: 150, rad: 50, float: 0, color: 'rgba(255,255,255,.13)' }).come(44.98, { from: 'below' }).go(48.2, { to: 'right' }); B.hear(45.1, 'swish-in', -8)
grow(b1, t3, 45.1, 740, [0.6, 0.78]); B.hear(45.12, 'swish-in', -2)
// heads fill them from below, two in a row, and leave room for the words
const head = (id, k, x, at, out) => {
  const r = Math.floor(k / 2)
  const h = B.emoji(id + k, { src: E(crowd[k][0]), size: 190, x: o + x + (k % 2 ? 108 : -108), y: r < 2 ? 1835 - r * 185 : 1695 - r * 205, z: 154, float: 2 }).come(at, { from: 'pop', feel: [0.42, 0.58] })
  B.hear(at + 0.06, `tick-${'abc'[k % 3]}`, 1)
  if (out) h.go(48.2, { to: out }) // the others leave in the next act
}
;[0, 1, 2, 3, 4, 5].forEach(k => head('va', k, 275, 45.34 + k * 0.06, k > 3 && 'left'))
const half = B.tag('half', '½', { size: 215, weight: 700, look: 'red', x: o + 700, y: 960, z: 165, r: -8, float: 2 })
half.come(45.56, { from: 'big', feel: 'drop' }); B.hear(45.64, 'thud'); B.jolt(45.65, 11); t3.kick(45.65, 0, 16, 2); b1.kick(45.65, 0, 8); study.kick(45.65, 0, -14); chart.kick(45.65, 0, -18, 5)
half.go(46.6, { to: 'small' })
const blog = R('shopify-blog').states[0]
const t4 = B.screen('t4', { states: [blog], x: o + 805, z: 156, top: 150, ...onTop })
t4.come(46.04, { from: 'right', feel: [0.5, 0.72] }); B.hear(46.06, 'swish-in', -3)
B.badge('t4', 't4l', { src: SHOP, plate: true, size: 130, at: 46.3, corner: 'right:-14px;top:-40px' })
grow(b2, t4, 46.46, 740, [0.55, 0.8])
grow(b2, t4, 47.36, 1480, [0.6, 0.72]); B.hear(47.36, 'swish-long', 1)
chart.to(46.4, { x: o + 260, y: 240, s: 0.78 }, 'glide'); study.to(46.4, { x: o + 260, y: 490, s: 0.84 }, 'glide')
crowd.slice(0, 12).forEach((n, k) => head('vb', k, 805, k < 6 ? 46.66 + k * 0.06 : 47.5 + (k - 6) * 0.06, k > 7 && 'right'))
// the whole blog is many pages
;[[-12, -56], [10, 58], [-5, -24]].forEach(([r, dx], k) => {
  const c = B.screen(`bl${k}`, { states: [blog], w: 370, h: 400, x: o + 805, y: top(1480) - 190, z: 155 - k, rad: 46, float: 2, top: 150, r })
  c.come(47.62 + k * 0.07, { from: 't4', x: o + 805 + dx * 1.3, y: top(1480) - 216 - k * 8, feel: [0.5, 0.64] }); B.hear(47.68 + k * 0.07, `pop-${'abc'[k]}`, -1)
})
t4.kick(47.84, 0, 18); B.hear(47.9, 'thud', -3); B.jolt(47.92, 7)
