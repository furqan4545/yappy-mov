const SHOP = L('shopify-logo')
const [box, pick, maya2] = ['box', 'm0', 'maya2'].map(n => T.get(n))
const GROUND = 1345 // what she stands on, right above the words
// she is as tall as it says, whatever size she came with
const maya = (at, x, tall, feel, y = GROUND - tall * 0.42) => maya2.to(at, { x, y, s: tall / maya2.p.w }, feel)

// ------------------------------------------------ 9. "And right under the names, Shopify says: it pays to sell with Shopify."
const list = R('name-tool').states[2]
// the name goes back to its line, and the page it came from opens behind it, down to the lower edge
B.plate(25.2, 27.3)
const page = B.screen('page', { states: [list], w: 1000, h: 1760, x: 540, y: 1040, z: 112, rad: 56, float: 3, top: 262 })
page.set(24.96, { y: 1240, s: 0.6, o: 0 }).to(24.97, { y: 1040, s: 1, o: 1 }, [0.6, 0.86])
box.go(24.98, { to: 'small' }); for (let k = 0; k < 5; k++) T.get(`cz${k}`).go(24.98 + k * 0.03, { to: k % 2 ? 'left' : 'below' })
maya(25.0, 655, 640, 'glide', 1800); maya2.over(25.0, 128)
B.hear(24.98, 'swish-in', -3)
const line = page.spot({ x: 32, y: 497, w: 155, h: 20 }, 25.6)
pick.to(25.02, { x: line.x + 72, y: line.y, s: 100 / pick.p.h, r: 0 }, [0.5, 0.8]); B.hear(25.4, 'tick-a')
pick.go(25.62, { to: { x: line.x, y: line.y }, feel: 'snap', late: 0 })
B.look(25.0, { y: 800, z: 1 }, [1, 1])
// down past all the names
page.view(25.62, { y: 925 }, [0.95, 1])
;[0, 1, 2, 3, 4].forEach(k => B.hear(25.72 + k * 0.1, `tick-${'abc'[k % 3]}`, -7))
const down = B.emoji('down', { src: E('backhand-index-pointing-right'), size: 330, x: 890, y: 480, z: 130, float: 6, r: 90 })
down.come(25.3, { from: 'right', feel: [0.45, 0.66] }).to(25.62, { y: 1060 }, [0.9, 0.9]).go(26.5, { to: 'right' }); B.hear(25.4, 'pop-b', -3)
const shop4 = B.tile('shop4', { src: SHOP, size: 320, x: 850, y: 240, z: 134, fill: 0.7 })
shop4.come(26.22, { from: 'above', feel: [0.46, 0.6] }); B.hear(26.34, 'thud', -3); B.jolt(26.36, 7); page.kick(26.36, 0, 16)
const talk = B.emoji('talk', { src: E('speech-balloon'), size: 380, x: 480, y: 240, z: 135, float: 7 })
talk.come(26.62, { from: 'shop4', feel: [0.46, 0.58] }).go(27.34, { to: 'shop4' }); B.hear(26.68, 'pop-c')
// the black part of the page becomes a banner of its own
page.to(27.02, { w: 1000, h: 560, x: 540, y: 690, rad: 70 }, [0.55, 1]).view(27.02, { y: 1316, x: 12, zoom: 1.6 }, [0.55, 1])
B.hear(27.04, 'swish-in', -2)
maya(27.1, 230, 520, [0.6, 0.8], 1150)
shop4.to(27.1, { x: 540, y: 260, s: 1 }, [0.6, 0.78])
// coins: five roll in along the lower edge, the others rain onto them
const rain = [[90, 1850], [330, 1880], [570, 1860], [800, 1880], [1020, 1850], [160, 300], [920, 200], [210, 1660], [470, 1645], [730, 1670], [960, 1640], [540, 1230], [965, 450]]
rain.forEach(([x, y], k) => {
  const at = k < 5 ? 27.14 + k * 0.06 : 27.62 + (k - 5) * 0.085
  B.emoji(`co${k}`, { src: E('coin'), size: y < 600 ? 210 : 330, x, y, z: 137 + (k * 5) % 13, float: 4, r: (k * 53) % 50 - 25 }).come(at, { from: k < 5 ? 'below' : 'above', feel: [0.5, 0.6] })
  B.hear(at + 0.16, `pop-${'abc'[k % 3]}`, k < 5 ? -8 : -6)
})
page.beat(27.66, 0.04)
const bags = B.emoji('bags', { src: E('shopping-bags'), size: 520, x: 830, y: 1150, z: 136, float: 6 })
bags.come(28.1, { from: 'below', feel: [0.5, 0.58] }); B.hear(28.2, 'pop-a')
shop4.beat(28.6, 0.16); B.hear(28.6, 'shimmer', -2); B.jolt(28.62, 6)
rain.forEach((p, k) => T.get(`co${k}`).kick(28.62 + k * 0.012, (p[0] - 540) * 0.05, -26, 9))
bags.kick(28.62, 0, -26, 6); maya2.kick(28.62, 0, -24, -5)

// ------------------------------------------------ 10. "See what happened? Shopify helped with the name, so it was already there when she needed the store."
// the coins fly up, and what comes out under them is a road
const road = B.card('road', { w: 2400, h: 640, x: 750, y: GROUND + 310, z: 0, rad: 0, float: 0, color: '#0d2620' })
road.layer(0, 99, l => (l.innerHTML = '<div style="position:absolute;left:0;top:0;width:100%;height:34px;background:#95bf47"></div><div style="position:absolute;left:0;top:394px;width:100%;height:22px;background:repeating-linear-gradient(90deg,#f3e9c8 0 150px,transparent 150px 270px)"></div>'))
road.come(29.36, { from: 'below', feel: [0.5, 1] })
rain.forEach((p, k) => T.get(`co${k}`).go(29.34 + k * 0.022, { to: 'shop4', feel: [0.42, 1], late: 0.18 }))
bags.go(29.4, { to: 'shop4', feel: [0.42, 1] }); B.hear(29.36, 'pull', -1)
page.go(29.62, { to: 'shop4', feel: [0.46, 1] })
shop4.to(29.6, { y: 880, s: 1.05 }, 'glide')
// a quick look back: the search, the tool, the name
const G3 = R('google-search').states[2]
const back1 = B.screen('back1', { states: [G3], w: 510, h: 800, x: 270, y: 450, z: 100, rad: 44, r: -4, float: 7 })
const back2 = B.screen('back2', { states: [list], w: 510, h: 800, x: 810, y: 450, z: 100, rad: 44, r: 4, float: 7, top: 280 })
const back3 = B.tag('back3', 'Happy Hearth Cookies', { size: 64, x: 670, y: 1210, z: 138, r: -3 })
back1.come(29.68, { from: 'shop4', feel: [0.46, 0.66] }); back2.come(29.84, { from: 'shop4', feel: [0.46, 0.66] }); back3.come(30.02, { from: 'shop4', feel: [0.46, 0.66] })
;[29.76, 29.92, 30.1].forEach((t, k) => B.hear(t, `pop-${'abc'[k]}`, -1))
const eyes = B.emoji('eyes', { src: E('eyes'), size: 420, x: 540, y: 600, z: 139, float: 6 })
eyes.come(29.9, { from: 'shop4', feel: [0.46, 0.55] }).to(30.1, { r: -10 }, [0.4, 0.5]).to(30.3, { r: 8 }, [0.4, 0.5]).go(30.5, { to: 'small' })
;[back1, back2, back3].forEach((b, k) => b.go(30.44 + k * 0.04, { to: 'shop4', feel: [0.4, 1], late: 0.18 })); B.hear(30.44, 'pull', -3)
maya(29.66, 170, 430, 'glide')

// the road has two stops: first the name, later the store
const o = 420
;[['deciduous-tree', 760, 0, 500], ['evergreen-tree', 1000, 0, 420], ['deciduous-tree', 1500, 0, 560], ['cloud', 200, 170, 380], ['cloud', 1010, 130, 330], ['cloud', 1330, 260, 400]].forEach(([n, x, y, size], k) => {
  B.emoji(`land${k}`, { src: E(n), size, x, y: y || GROUND + 10 - size / 2, z: 90 + k, float: y ? 9 : 1 }).come(30.5 + k * 0.07, { from: y ? 'above' : { x, y: GROUND } })
  B.hear(30.64 + k * 0.07, `tick-${'abc'[k % 3]}`, -6)
})
const stopA = B.tile('stopA', { src: E('label'), size: 250, x: 330, y: 1740, z: 100, float: 0 })
const stopB = B.tile('stopB', { src: E('shopping-cart'), size: 250, x: 240 + o, y: 1740, z: 100, float: 0 })
stopA.come(30.5, { from: 'below' }); stopB.come(31.7, { from: 'pop' })
maya(30.56, 300, 580, [0.55, 0.7])
shop4.to(30.6, { x: 760, y: 420, s: 1.2 }, [0.55, 0.72]); B.hear(30.62, 'swish-in', -3)
const helped = B.tag('helped', 'Happy Hearth Cookies', { size: 60, x: 385, y: 690, z: 139 })
helped.come(31.0, { from: 'shop4', feel: [0.46, 0.64] }).to(31.4, { y: 705, r: -4 }, [0.5, 0.7]).hop(31.4, 0.36, 120)
B.hear(31.04, 'pop-a'); B.hear(31.68, 'drop'); maya2.kick(31.68, 0, 22); stopA.kick(31.7, 0, 14); B.jolt(31.7, 6)
B.badge('helped', 'okh', { src: E('check-mark-button'), size: 100, at: 31.78, corner: 'right:-32px;top:-50px' }); B.hear(31.8, 'pop-c', -2)
B.link('stopA', 'stopB', { at: 32.0, until: 34.55, bend: 0, draw: 0.7, speed: 0.9 })
// Shopify is there before she is
shop4.to(32.2, { x: 780 + o, y: 400, s: 1.35 }, [0.72, 0.9]); B.hear(32.22, 'swish-long')
B.look(32.06, { x: 540 + o }, [1.65, 1])
B.badge('shop4', 'spark', { src: E('sparkles'), size: 160, at: 32.86, until: 33.7, corner: 'right:-30px;top:-70px' })
const early = B.emoji('early', { src: E('stopwatch'), size: 420, x: 780 + o, y: 1090, z: 137, float: 6 })
early.come(32.52, { from: 'shop4', feel: [0.46, 0.58] }).go(33.6, { to: 'below' }); B.hear(32.6, 'pop-b', -2)
shop4.beat(32.86, 0.14).kick(32.84, 0, 20); B.hear(32.84, 'thud', -3); B.jolt(32.86, 6)
maya2.to(33.0, { x: 220 + o }, [0.95, 1]); helped.to(33.0, { x: 345 + o }, [0.9, 1])
;[0, 1, 2].forEach(k => { maya2.hop(33.0 + k * 0.24, 0.24, 90 - k * 16); helped.hop(33.02 + k * 0.24, 0.24, 90 - k * 16); B.hear(33.2 + k * 0.24, `tick-${'abc'[k]}`, -1) })

const store = B.card('store', { w: 600, h: 960, x: 740 + o, y: 880, z: 118, rad: 60, float: 3 })
store.layer(0, 99, l => {
  l.innerHTML = '<div style="position:absolute;left:0;top:0;right:0;height:250px;background:#0a5a3a"></div><div style="position:absolute;left:0;right:0;top:66px;text-align:center;font:italic 400 74px/80px &quot;Instrument Serif&quot;;color:#fff;letter-spacing:-.01em">Happy Hearth<br>Cookies</div>'
    + [0, 1, 2, 3].map(k => `<div style="position:absolute;left:${36 + (k % 2) * 270}px;top:${286 + Math.floor(k / 2) * 330}px;width:258px;height:240px;border-radius:32px;background:#eef4f0"></div><div style="position:absolute;left:${36 + (k % 2) * 270}px;top:${546 + Math.floor(k / 2) * 330}px;width:150px;height:24px;border-radius:12px;background:#d8e5de"></div>`).join('')
})
store.set(33.74, { x: 780 + o, y: 400, w: 300, h: 300, rad: 70, o: 0 })
store.k.o.to(33.76, 1, [0.12, 1])
store.to(33.76, { x: 740 + o, y: 880, w: 600, h: 960, rad: 60 }, [0.5, 0.74])
shop4.over(33.7, 140).to(33.76, { x: 960 + o, y: 330, s: 0.7 }, [0.5, 0.66])
helped.go(33.78, { to: { x: 740 + o, y: 500 }, feel: [0.4, 1] })
B.hear(33.78, 'swish-in', -2); B.hear(33.96, 'thud', -2); B.jolt(33.98, 8)
;[0, 1, 2, 3].forEach(k => {
  B.emoji(`sc${k}`, { src: E('cookie'), size: 215, x: 605 + o + (k % 2) * 270, y: 806 + Math.floor(k / 2) * 330, z: 119 + k, float: 1.5 }).come(34.0 + k * 0.07, { from: 'maya2', feel: [0.46, 0.66] }).hop(34.0 + k * 0.07, 0.36, 130)
  B.badge(`sc${k}`, `sp${k}`, { text: '$4', size: 70, color: '#95bf47', ink: '#0b2415', at: 34.28 + k * 0.05, corner: 'right:-24px;bottom:-16px' })
  B.hear(34.24 + k * 0.07, `pop-${'abc'[k % 3]}`, -4)
})
const yay = B.emoji('yay', { src: E('party-popper'), size: 360, x: 220 + o, y: 580, z: 141, float: 6 })
yay.come(34.2, { from: 'maya2', feel: [0.44, 0.56] }); B.hear(34.24, 'shimmer', -3)
