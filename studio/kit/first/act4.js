// "They even write themselves on the screen."
const F = B.first
const { at } = F
const T0 = at(28)
const own = FIRST.pictures[1].own

// ------------------------------------------------ the record goes down to the lower edge and plays on, and behind it the next picture is there
const sky = F.free('sky', { w: 1124, h: 1990, x: 540, y: 960, z: 6 })
sky.set(T0 - 0.3, { o: 1 })
// Their own one lies as a print on the lights of the city: whole, and nothing of it is behind the words.
const p2 = FIRST.pictures[1]
const look = F.picture(sky.clip, own ? { file: F.art('city.jpg'), w: 1080, h: 1920 } : p2)
sky.draws.push(t => look.fill(1124, 1990, 1.02 + 0.03 * F.clamp((t - T0) / 4)))
F.div(sky.clip, 'inset:0;background:linear-gradient(rgba(0,6,30,.34),rgba(0,6,30,.2) 60%,rgba(0,6,30,.5))')
if (own) F.print('print', p2, { w: 880, h: 800, x: 540, y: 546, z: 9, r: -2, float: 4, clip: 'clip-first-b' }).come(T0 + 0.06, { from: 'above', feel: [0.6, 0.72] })
// Theirs has the words further down, so only the light around the record is still seen there.
const down = own ? 2345 : 1880
const feel = [0.72, 0.92]
T.get('deck').to(T0, { y: 960 + 2100 }, [0.8, 1])
for (const n of ['disc', 'hero', 'pin', 'rays']) T.get(n).to(T0, { y: down, x: 540 }, feel)
T.get('arm').to(T0, { x: 1900, y: 1100 }, [0.7, 1]).k.o.to(T0 + 0.4, 0, [0.15, 1])
// The notes are gone before the first word is written, the one in the upper middle first.
for (let k = 0; k < 6; k++) T.get(`note${k}`).go(T0 - 0.26 + (5 - k) * 0.03, { to: k === 5 ? 'above' : k % 2 ? 'right' : 'left', feel: [0.6, 1], late: 0.12 })

// ------------------------------------------------ and the words write themselves over it, as big as the screen
const script = F.free('script', { w: 1080, h: 1920, x: 540, y: 960, z: 60 })
script.set(T0 - 0.1, { o: 1 })
const rows = own
  ? [
      { k: 28, text: 'They', size: 108, y: 1100 }, { k: 29, text: 'even', size: 108, y: 1100 },
      { k: 30, text: 'write', size: 310, y: 1326, serif: 1 },
      { k: 31, text: 'themselves', size: 222, y: 1510, serif: 1, color: F.YELLOW },
      { k: 32, text: 'on', size: 96, y: 1638 }, { k: 33, text: 'the', size: 96, y: 1638 }, { k: 34, text: 'screen', size: 96, y: 1638 },
    ]
  : [
      { k: 28, text: 'They', size: 132, y: 252 }, { k: 29, text: 'even', size: 132, y: 252 },
      { k: 30, text: 'write', size: 440, y: 612, serif: 1 },
      { k: 31, text: 'themselves', size: 262, y: 864, serif: 1, color: F.YELLOW },
      { k: 32, text: 'on', size: 124, y: 1048 }, { k: 33, text: 'the', size: 124, y: 1048 }, { k: 34, text: 'screen', size: 124, y: 1048 },
    ]
script.draws.push(F.write(script.clip, rows))
script.beat(at(34) + 0.16, 0.03)
script.k.s.to(at(30), 1.03, 3)
