const SHOP = L('shopify-logo')
const [house, phone, cook, name, table] = ['house', 'phone', 'cook', 'name', 'table'].map(n => T.get(n))
// ------------------------------------------------ 5. "Soon she'll need a store. But first she needs a name."
const watch = B.emoji('watch', { src: E('stopwatch'), size: 380, x: 220, y: 440, z: 62, float: 6 })
watch.come(11.38, { from: 'above', feel: [0.5, 0.66] }); B.hear(11.5, 'pop-b')
house.go(11.34, { to: 'left' })
const shop2 = B.tile('shop2', { src: SHOP, size: 340, x: 750, y: 190, z: 80, fill: 0.7 })
shop2.come(12.1, { from: 'right', feel: [0.5, 0.64] }); B.hear(12.24, 'thud', -5); B.jolt(12.26, 6)
B.link('cook', 'shop2', { at: 11.95, until: 12.8, bend: -0.3, speed: 1.3 })
phone.kick(12.26, 0, 18)
// everything for later steps back
B.hear(12.74, 'swish-out', -2)
const later = ['phone', 'shop2', ...[0, 1, 2, 3, 4, 5].map(c => `ck${c}`)]
later.forEach(n => {
  const p = T.get(n).pose(12.7)
  T.get(n).to(12.74, { x: 750 + (p.x - 750) * 0.76 + 90, y: 740 + (p.y - 740) * 0.76 - 60, s: p.s * 0.76 }, 'glide').fade(12.76, 0.32, 7)
})
watch.go(12.76, { to: 'above' })
table.over(12.9, 91); [6, 7, 8].forEach(k => T.get(`ck${k}`).over(12.9, 92))
cook.to(12.76, { x: 470, y: 900, s: 1.1 }, 'glide').over(12.76, 90); name.go(12.76, { to: 'small' })
B.badge('cook', 'hm', { src: E('thinking-face'), size: 260, at: 13.02, until: 14.72, corner: 'right:0px;top:20px' }); B.hear(13.04, 'pop-a', -2)
// an empty name plate stands on the table
const plate = B.card('plate', { w: 960, h: 260, x: 540, y: 1210, z: 95, rad: 130, float: 3 })
plate.layer(0, 99, l => {
  l.innerHTML = '<div style="position:absolute;left:84px;top:0;height:260px;line-height:254px;font:400 italic 132px/254px &quot;Instrument Serif&quot;;color:#b9cbc1;letter-spacing:-.02em">her shop’s name</div>'
  const c = document.createElement('div'); c.style.cssText = 'position:absolute;left:76px;top:62px;width:7px;height:136px;border-radius:4px;background:#0a5a3a'; l.appendChild(c)
  plate.draws.push(t => (c.style.opacity = (t * 1.6) % 1 < 0.55 ? 1 : 0))
})
plate.come(13.6, { from: 'right', feel: [0.55, 0.7] }).beat(14.0, 0.05)
B.hear(13.76, 'thud', -3); B.jolt(13.8, 6)
B.look(12.8, { z: 1.06 }, [1.4, 1])

;[[140, 440, -12], [470, 220, 8], [900, 190, 10], [120, 850, -9]].forEach(([x, y, r], k) => {
  B.tag(`q${k}`, '?', { size: 110, weight: 700, look: 'red', x, y, r, z: 94, float: 8 }).come(14.02 + k * 0.11, { from: 'cook', feel: [0.46, 0.55] }).go(14.72 + k * 0.02, { to: 'small' })
  B.hear(14.1 + k * 0.11, `tick-${'abc'[k % 3]}`, -1)
})

// ------------------------------------------------ 6. "So she types business name generator into Google."
// the plate opens into the page, and the page runs out of the lower edge
const google = B.screen('google', { states: R('google-search').states, w: 960, h: 260, x: 540, y: 1210, z: 96, rad: 130, float: 3, top: 150 })
google.set(14.74, { o: 0 }); google.k.o.to(14.76, 1, [0.14, 1]); plate.k.o.to(14.84, 0, [0.12, 1])
google.to(14.78, { w: 1000, h: 1650, y: 1096, rad: 52 }, [0.6, 0.88]).view(14.78, { y: 0 }, [0.6, 1])
later.forEach(n => T.get(n).go(14.7, { to: 'right' }))
;['table', 'ck6', 'ck7', 'ck8'].forEach(n => T.get(n).to(14.76, { y: 2600 }, 'glide'))
cook.to(14.76, { x: 214, y: 184, s: 0.42 }, 'glide').over(14.86, 92)
B.hear(14.76, 'swish-long'); B.plate(14.76, 23.1)
B.look(14.8, { z: 1 }, [1, 1])
// her keyboard at the lower edge, whenever she types
const keys = B.emoji('keys', { src: E('keyboard'), size: 1240, x: 540, y: 1830, z: 104, float: 2 })
keys.come(14.92, { from: 'below' }).to(17.74, { y: 2600 }).to(20.0, { y: 1880 }).to(21.6, { y: 2600 }); B.hear(15.06, 'drop', -4); B.hear(20.16, 'drop', -6)
const field = { x: 54, y: 4, w: 322, h: 48 }
google.type(15.46, 16.8, 'business name generator', 2, field, { below: 60, hold: 0.7 }).view(15.3, { x: 12, zoom: 1.36 }, [1, 1])
B.look(15.2, { z: 1.02 }, [1.6, 1]); B.look(17.0, { z: 1 }, [1, 1])
const gee = B.tile('gee', { src: L('google-logo'), size: 260, x: 860, y: 180, z: 95, fill: 0.6 })
gee.come(17.16, { from: 'below', y: 176, feel: [0.5, 0.6] }); B.hear(17.2, 'pop-c'); google.kick(17.24, 0, 12)

// ------------------------------------------------ 7. "She finds Shopify's free tool, types homemade cookies, and gets a list of names."
const row = { x: 14, y: 113, w: 300, h: 47 }
google.press(17.74, row)
const r1 = google.spot(row, 17.78)
const tool = B.screen('tool', { states: R('name-tool').states, w: 1000, h: 1650, x: 540, y: 1096, z: 101, rad: 52, float: 3 })
tool.set(17.79, { x: r1.x, y: r1.y, w: r1.w, h: r1.h, rad: 24, o: 0 })
tool.k.o.to(17.8, 1, [0.12, 1])
tool.to(17.8, { x: 540, y: 1096, w: 1000, h: 1650, rad: 52 }, [0.62, 0.86])
B.hear(17.82, 'swish-long')
google.to(17.9, { s: 0.9 }, 'glide').fade(17.9, 0, 8); gee.go(17.86, { to: 'right' })
cook.to(17.9, { x: 206, y: 188 }, 'pop')
const shop3 = B.tile('shop3', { src: SHOP, size: 270, x: 860, y: 180, z: 100, fill: 0.7 })
shop3.come(18.32, { from: 'above', feel: [0.5, 0.6] }); B.hear(18.44, 'thud', -5); B.jolt(18.46, 6); tool.kick(18.46, 0, 12)
const free2 = B.tag('free2', 'FREE', { size: 150, weight: 700, look: 'red', x: 570, y: 1060, z: 106, r: -7, float: 2 })
free2.come(19.1, { from: 'big', feel: 'drop' }).go(19.72, { to: 'small' }); B.hear(19.16, 'thud'); B.jolt(19.18, 10); tool.kick(19.18, 0, 14); shop3.kick(19.18, 10, -14, 5)
tool.view(19.62, { y: 262, x: 8, zoom: 1.04 }, [0.8, 1])
shop3.to(19.7, { s: 0.9 }, 'glide')
B.look(19.7, { z: 1.02 }, [1.2, 1])
tool.type(20.28, 21.14, 'homemade cookies', 1, { x: 16, y: 371, w: 398, h: 56 }, { hold: 0.3 })
const ck = B.emoji('ckx', { src: E('cookie'), size: 260, x: 850, y: 600, z: 107, float: 5, r: 14 })
ck.come(20.98, { from: 'above', feel: [0.5, 0.52] }); B.hear(21.12, 'drop')
const gen = { x: 16, y: 435, w: 398, h: 44 }
tool.press(21.5, gen); tool.kick(21.52, 0, 9)
tool.turn(21.62, 2, 0.05).view(21.62, { y: 262 }, 'jump').view(21.68, { y: 334 }, [0.6, 1])
ck.go(21.56, { to: 'tool', feel: [0.4, 1] })
B.look(21.5, { z: 1 }, [0.8, 1])
B.hear(21.64, 'shimmer')

// the names come out of the page, one above the other, and she stands below and looks up
const list = [
  ['Happy Hearth Cookies', 420, 140], ['Batchly', 220, 300], ['Whisk & Crumble', 720, 295], ['Starlight Cookie Kitchen', 580, 450], ['Cookieva', 250, 605],
  ['Nibblish', 800, 600], ['Hearthside Cookie Co', 450, 760], ['Yummora', 810, 910], ['Crumbliss', 280, 920], ['Doughjoy', 800, 1070],
  ['Sweetoria', 270, 1080], ['Porchlight Cookie Co', 550, 1235],
]
tool.to(22.0, { s: 0.86 }, 'glide').fade(22.05, 0.3, 9)
shop3.go(22.3, { to: 'right' }); cook.over(22.0, 108).to(22.0, { x: 540, y: 1910, s: 0.95 }, 'glide')
list.forEach(([n, x, y], k) => {
  B.tag(`m${k}`, n, { size: 63, x, y, z: 110 + k, float: 6, r: ((k * 31) % 7) - 3 })
    .come(21.92 + k * 0.066, { from: { x: 340, y: 520 + k * 60 }, feel: [0.48, 0.68] })
  B.hear(21.98 + k * 0.066, `tick-${'abc'[k % 3]}`, -3)
})

// ------------------------------------------------ 8. "She picks Happy Hearth Cookies."
const pick = T.get('m0')
B.hear(23.72, 'click')
pick.beat(23.74, 0.12)
list.forEach(([n, x, y], k) => {
  if (!k) return
  const d = Math.hypot(x - 540, y - 1300)
  T.get(`m${k}`).to(23.8 + (k % 4) * 0.025, { x: x + ((x - 540) / d) * 1100, y: y + ((y - 1300) / d) * 1100 }, 'fly').k.o.to(23.98, 0, [0.2, 1])
})
tool.go(23.8, { to: 'small' }); cook.go(23.8, { to: 'below' })
B.hear(23.8, 'swish-out')
// the box lands on her table
table.over(23.7, 102).to(23.8, { y: 1630 }, [0.5, 0.8]).to(24.98, { y: 2600 })
const box = B.emoji('box', { src: E('package'), size: 860, x: 590, y: 930, z: 105, float: 4 })
box.come(23.94, { from: 'below', feel: [0.55, 0.66] }); B.hear(24.1, 'thud', -2); B.jolt(24.12, 9)
pick.over(23.8, 130).to(23.9, { x: 540, y: 250, s: 1.2, r: 0 }, [0.5, 0.75]).to(24.3, { y: 990, x: 540, r: -4, s: 1.25 }, 'drop')
B.hear(24.42, 'drop'); box.kick(24.42, 0, 26, 2); B.jolt(24.42, 7)
const maya2 = B.emoji('maya2', { src: E('woman-cook'), size: 640, x: 590, y: 430, z: 104, float: 6 })
maya2.come(24.16, { from: 'box', feel: [0.5, 0.64] })
B.badge('m0', 'ok', { src: E('check-mark-button'), size: 120, at: 24.56, corner: 'right:-20px;top:-70px' }); B.hear(24.58, 'pop-c')
;[[930, 230], [150, 420], [190, 1770], [540, 1800], [890, 1770]].forEach(([x, y], k) => {
  B.emoji(`cz${k}`, { src: E('cookie'), size: k < 2 ? 240 : 310, x, y, z: 103, float: 8, r: k * 40 }).come(24.5 + k * 0.055, { from: 'box', feel: [0.52, 0.62] }).hop(24.5 + k * 0.055, 0.4, 160)
  B.hear(24.62 + k * 0.055, `pop-${'abc'[k % 3]}`, -7)
})
B.look(23.8, { z: 1.05 }, [1.6, 1])
const a1 = google.spot({ x: 200, y: 134, w: 1, h: 1 }, 17.7)
const a2 = tool.spot({ x: 250, y: 455, w: 1, h: 1 }, 21.45)
const a3 = pick.pose(23.6)
B.pointer([{ at: 16.95, x: 980, y: 1190 }, { at: 17.26, x: a1.x, y: a1.y, press: 17.74 }, { at: 18.0, x: 940, y: 1260 }, { at: 21.02, x: a2.x, y: a2.y, press: 21.5 }, { at: 21.8, x: 960, y: 1300 }, { at: 23.24, x: a3.x + 90, y: a3.y + 8, press: 23.72, gone: 24.0 }])
