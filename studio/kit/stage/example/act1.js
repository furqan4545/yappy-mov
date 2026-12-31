const SHOP = L('shopify-logo')
// ------------------------------------------------ 1. "Shopify is for online stores."
// a wall of real stores, three wide and four high, that runs out of the lower edge
const stores = ['gymshark', 'allbirds', 'feastables', 'glossier', 'liquid-death', 'kylie', 'magic-spoon', 'olipop', 'colourpop', 'death-wish-coffee', 'steve-madden', 'mudwtr']
const W = 344, H = 464, GAP = 22
const cell = k => ({ x: 540 + ((k % 3) - 1) * (W + GAP), y: 240 + Math.floor(k / 3) * (H + GAP) })
const sides = ['left', 'above', 'above', 'left', 'in', 'right', 'left', 'in', 'right', 'left', 'below', 'right']
const late = [0.2, -0.22, -0.34, 0.1, 0, -0.5, -0.6, 0, 0.34, -0.06, -0.28, 0.26]
stores.forEach((n, k) => {
  const s = B.screen(`st${k}`, { states: R(n).states, w: W, h: H, rad: 34, ...cell(k), o: 0, z: 10, float: 4 })
  if (sides[k] === 'in') s.come(-0.9, { from: { x: 540, y: 726 } })
  else { s.come(late[k], { from: sides[k], r: 0 }); B.hear(late[k] + 0.22, `tick-${'abc'[k % 3]}`, -6) }
  s.view(0, { y: 140 + (k % 3) * 60 }, 3)
  if (k !== 2) B.badge(`st${k}`, `sb${k}`, { src: SHOP, plate: true, size: 98, at: 1.24 + ((k * 5) % 12) * 0.062, corner: 'right:14px;top:84px' })
})
B.plate(0, 2.2)
B.hear(0.05, 'swish-in', -4); B.hear(1.25, 'shimmer', -8)
const shop = B.tile('shop', { src: SHOP, size: 460, x: 540, y: 726, z: 40, float: 6, fill: 0.7 })
shop.come(-0.22, { from: 'big', feel: [0.5, 0.7] }).beat(0.36, 0.1)
B.hear(0.02, 'thud', -5)
B.cam.z.base = 1.24
B.look(0.05, { z: 1 }, [1.6, 1])

const hero = T.get('st2')
hero.over(1.66, 70).to(1.66, { x: 540, y: 745, s: 2.45 }, [0.5, 0.8])
B.hear(1.66, 'swish-in', -4)
stores.forEach((n, k) => k !== 2 && T.get(`st${k}`).fade(1.68, 0.42, 6))
shop.to(1.68, { x: 880, y: 210, s: 0.62 }, [0.5, 0.72]).over(1.68, 80)

// ------------------------------------------------ 2. "So why does it give away business names for free?"
stores.forEach((n, k) => {
  const c = cell(k)
  if (k === 2) return void hero.go(2.48, { to: 'below', feel: [0.6, 1] })
  T.get(`st${k}`).to(2.42 + (k % 5) * 0.03, { x: c.x + (c.x - 540) * 2.6 + (k % 2 ? 60 : -60), y: c.y + (c.y - 969) * 2.4 }, 'fly')
  T.get(`st${k}`).k.o.to(2.64 + (k % 5) * 0.03, 0, [0.2, 1])
})
B.hear(2.48, 'swish-out')
shop.to(2.5, { x: 540, s: 1.04, y: 700 }, [0.5, 0.7]).over(2.5, 40)
B.badge('shop', 'huh', { src: E('thinking-face'), size: 200, at: 2.68, until: 5.1, corner: 'right:-86px;top:-92px' })
B.hear(2.7, 'pop-b')
// everybody who wants one stands below and looks up
const people = ['man-white-hair', 'person-red-hair', 'woman-curly-hair', 'man-curly-hair', 'woman-blonde-hair', 'man-beard', 'older-person', 'woman-red-hair', 'person-curly-hair']
people.forEach((n, k) => {
  const back = k < 4
  B.emoji(`pp${k}`, { src: E(n), size: back ? 260 : 300, x: back ? 165 + k * 250 : 40 + (k - 4) * 250, y: back ? 1690 : 1830, z: back ? 60 : 62, float: 6 }).come(2.46 + ((k * 4) % 9) * 0.045, { from: 'below' })
  if (k % 2) B.hear(2.62 + k * 0.045, `tick-${'abc'[k % 3]}`, -7)
})
const names = [
  ['Happy Hearth Cookies', 340, 140], ['Batchly', 850, 125], ['Doughjoy', 890, 255], ['Crumbliss', 545, 365], ['Cookieva', 185, 385],
  ['Nibblish', 900, 650], ['Yummora', 175, 530], ['Whisk & Crumble', 810, 1000], ['Sweetoria', 180, 680], ['Hearthside Cookie Co', 730, 1185],
  ['Starlight Cookie Kitchen', 390, 255], ['Porchlight Cookie Co', 340, 1280], ['Sunday Oven Cookies', 320, 1095],
]
names.forEach(([n, x, y], k) => {
  B.tag(`n${k}`, n, { size: 50, x, y, z: 42 + k, float: 7, look: k % 4 === 1 ? 'pale' : 'white', r: ((k * 37) % 9) - 4 })
    .come(3.08 + k * 0.072, { from: 'shop', feel: [0.46, 0.68] })
  B.hear(3.14 + k * 0.072, `tick-${'abc'[k % 3]}`, -3)
  shop.beat(3.08 + k * 0.072, 0.02)
})
const free = B.tag('free', 'FREE', { size: 158, weight: 700, look: 'red', x: 560, y: 830, z: 60, r: -9, float: 2 })
free.come(4.56, { from: 'big', feel: 'drop' })
B.hear(4.62, 'thud'); B.jolt(4.63, 13)
names.forEach(([n, x, y], k) => { const d = Math.hypot(x - 540, y - 800) || 1; T.get(`n${k}`).kick(4.64 + d * 0.00012, ((x - 540) / d) * 46, ((y - 800) / d) * 46, (k % 2 ? 1 : -1) * 4) })
people.forEach((n, k) => T.get(`pp${k}`).hop(4.7 + (k % 4) * 0.05, 0.36, 60))
shop.kick(4.63, 0, 16)
B.look(4.5, { z: 1.05 }, [0.8, 1]); B.look(5.0, { z: 1 }, [0.9, 1])

// ------------------------------------------------ 3. "The reason is clever, and you can copy it."
free.go(5.02, { to: 'small' })
names.forEach((n, k) => T.get(`n${k}`).go(5.04 + ((k * 5) % 13) * 0.022, { to: 'shop', feel: [0.42, 1], late: 0.2 }))
B.hear(5.04, 'pull')
shop.to(5.06, { y: 960, s: 1.24 }, 'pop').beat(5.42, 0.16)
const bulb = B.emoji('bulb', { src: E('light-bulb'), size: 600, x: 540, y: 390, z: 50, float: 7 })
bulb.come(5.5, { from: 'shop', feel: [0.5, 0.55] }).to(5.78, { r: 15 }, [0.4, 0.5]).to(6.02, { r: -9 }, [0.4, 0.5]).to(6.24, { r: 0 }, [0.4, 0.6])
B.hear(5.52, 'shimmer'); B.hear(5.56, 'pop-c')
// one above the other: the idea falls from the upper one onto the lower one
const labelA = B.tag('la', 'Shopify', { size: 80, x: 790, y: 290, z: 42 })
const labelB = B.tag('lb', 'You', { size: 80, x: 330, y: 1130, z: 42, look: 'green' })
shop.to(6.24, { x: 300, y: 480, s: 0.94 }, 'glide')
bulb.to(6.24, { x: 300, y: 150, s: 0.5 }, 'glide')
labelA.come(6.4, { from: 'pop' })
const mine = B.tile('mine', { src: E('shopping-bags'), size: 460, x: 760, y: 1130, s: 0.94, z: 41, fill: 0.66 })
mine.come(6.3, { from: 'shop', feel: [0.55, 0.72] })
labelB.come(6.52, { from: 'pop' })
B.hear(6.3, 'swish-in', -3); B.hear(6.42, 'pop-a'); B.hear(6.54, 'pop-b')
B.link('shop', 'mine', { at: 6.5, until: 7.42, bend: -0.24, speed: 1.6 })
bulb.to(6.7, { x: 760, y: 800 }, [0.62, 1]).hop(6.68, 0.42, 120)
mine.beat(7.08, 0.12); bulb.beat(7.1, 0.14)
B.hear(7.08, 'drop')

// ------------------------------------------------ 4. "This is Maya. She bakes cookies at home and wants to sell them online."
shop.go(7.36, { to: 'left' }); labelA.go(7.36, { to: 'right' }); labelB.go(7.4, { to: 'small' })
people.forEach((n, k) => T.get(`pp${k}`).go(7.36 + (k % 3) * 0.04, { to: 'below' }))
B.hear(7.36, 'swish-out', -3)
mine.to(7.38, { x: 540, y: 760, s: 1.15 }, 'glide')
bulb.go(7.44, { to: 'mine', feel: [0.36, 1] })
const maya = B.emoji('maya', { src: E('woman'), size: 860, x: 540, y: 660, z: 45, float: 6 })
maya.come(7.84, { from: 'mine', feel: [0.5, 0.58] })
mine.go(7.9, { to: 'small' })
const name = B.tag('name', 'Maya', { size: 96, x: 540, y: 1190, z: 50 })
name.come(8.0, { from: 'maya', feel: 'pop' })
B.look(7.5, { z: 1.14, y: 825 }, [1.2, 1]); B.look(8.7, { z: 1, y: 800 }, [1.1, 1])
B.hear(7.84, 'pop-a'); B.hear(8.02, 'pop-c', -3)
// her kitchen table, which stays until the search begins
const table = B.card('table', { w: 1300, h: 660, x: 540, y: 1630, z: 48, rad: 30, color: 'linear-gradient(#93613b, #6d4426)', float: 0 })
table.layer(0, 99, l => (l.innerHTML = '<div style="height:44px;background:#b98555"></div>'))
table.come(7.32, { from: 'below', feel: [0.6, 0.8] }); B.hear(7.58, 'thud', -6)
// the hat goes on
const cook = B.emoji('cook', { src: E('woman-cook'), size: 820, x: 540, y: 910, z: 46, float: 6 })
maya.go(8.6, { to: 'small' }); cook.come(8.6, { from: 'pop', feel: [0.42, 0.55], y: 860, s: 1.18 }); name.to(8.6, { y: 1300, s: 0.8 }, 'pop')
B.hear(8.62, 'pop-b')
const jar = [[120, 330], [960, 310], [105, 690], [975, 670], [120, 1050], [960, 1040], [190, 1780], [540, 1800], [890, 1780]]
// what she bakes with stands on the table until it has become cookies
;['butter', 'bowl-with-spoon', 'egg'].forEach((n, k) => {
  B.emoji(n, { src: E(n), size: 300, x: jar[6 + k][0], y: 1735, z: 50 }).come(7.62 + k * 0.08, { from: 'below' }).go(9.26 + k * 0.06, { to: 'small' }); B.hear(7.8 + k * 0.08, `tick-${'abc'[k]}`, -5)
})
const cookies = jar.map(([x, y], k) => {
  const c = B.emoji(`ck${k}`, { src: E('cookie'), size: 230, s: k > 5 ? 1.35 : 1, x, y, z: 51 + k, float: 8, r: (k * 47) % 60 - 30 })
  c.come(8.86 + k * 0.058, { from: 'cook', feel: [0.52, 0.66] }).hop(8.86 + k * 0.058, 0.4, 130)
  B.hear(9.0 + k * 0.058, `pop-${'abc'[k % 3]}`, -7)
  return c
})
const house = B.emoji('house', { src: E('house-with-garden'), size: 540, x: 540, y: 270, z: 44, float: 3 })
house.come(9.4, { from: 'above', feel: [0.5, 0.62] })
cook.to(9.52, { y: 960, s: 1 }, 'drop'); B.hear(9.56, 'thud', -5); B.jolt(9.58, 8)
jar.forEach((p, k) => cookies[k].kick(9.6, 0, 20, 5))

// her shop window: a phone as high as the picture, with six empty places
const phone = B.card('phone', { w: 600, h: 1240, x: 750, y: 740, z: 43, rad: 64, float: 4 })
phone.layer(0, 99, l => {
  const box = (x, y, w, h, r, c) => `<div style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-radius:${r}px;background:${c}"></div>`
  l.innerHTML = box(0, 0, 600, 140, 0, '#f1f6f3') + box(40, 54, 200, 34, 17, '#cfded6') + box(506, 44, 54, 54, 27, '#cfded6')
    + [0, 1, 2, 3, 4, 5].map(k => box(34 + (k % 2) * 276, 176 + Math.floor(k / 2) * 344, 256, 250, 34, '#eef4f0') + box(34 + (k % 2) * 276, 446 + Math.floor(k / 2) * 344, 140, 24, 12, '#d8e5de')).join('')
})
phone.come(9.78, { from: 'right', feel: [0.6, 0.86] })
B.hear(9.78, 'swish-in')
cook.to(9.78, { x: 226, y: 1060, s: 0.72 }, 'glide'); name.to(9.78, { x: 226 }, 'glide')
house.to(9.78, { x: 220, y: 420, s: 0.76 }, 'glide')
const slot = k => ({ x: 750 - 300 + 34 + (k % 2) * 276 + 128, y: 740 - 620 + 176 + Math.floor(k / 2) * 344 + 125 })
;[0, 2, 4, 1, 3, 5].forEach((c, k) => {
  const at = 10.06 + k * 0.105
  cookies[c].to(at, { ...slot(k), s: 0.98, r: 0 }, [0.44, 0.74]).hop(at, 0.34, 90)
  cookies[c].over(at, 60 + k)
  cookies[c].float = 1.5
  B.badge(`ck${c}`, `pr${k}`, { text: '$4', size: 76, color: '#95bf47', ink: '#0b2415', at: at + 0.3, corner: 'right:-22px;bottom:-16px' })
  B.hear(at + 0.26, `pop-${'abc'[k % 3]}`, -4)
})

;[0, 1].forEach(k => {
  const t = B.tag(`or${k}`, 'New order', { size: 60, x: 720 + k * 40, y: 275 - k * 140, z: 75 + k, src: E('shopping-bags'), float: 3 })
  t.come(10.74 + k * 0.24, { from: 'above', feel: [0.46, 0.66] }).go(11.92 + k * 0.06, { to: 'right' })
  B.hear(10.9 + k * 0.24, `pop-${'bc'[k]}`, -1)
})
