# The moving stage: how every explainer looks

One sheet of light paper, and on it everything the sentence talks about: 2D people and things drawn from shapes, and the real pages, logos, photos
and clips, very big. Nothing is replaced by a new picture: a thing travels, opens, is pressed, falls into another one and makes room for the next.
The person who ordered these films said what they want and what they don't:
- "Just use 2D people. 2D shapes. That's it." No 3D, no emoji, no icons, no smileys.
- "Use real assets": the real page of the website that is talked about, used by a hand; the real logo; their own clips and photos over the whole picture.
- "Don't spam the whole video with one asset, such as this video had clock again and again." Every thought gets a thing of its own.

In numbers:
- Something lands, opens, is pressed, walks or changes its face every half to whole second, on the word that means it. Never 1.3 s without; while a person acts or a clip plays, 2.6 s.
- One hero per thought, 700 to 1500 dots. At most three things besides it. White paper around them is good, small things in the middle of a big wall are not.
- No thing is in the picture longer than about an eighth of the film, and none comes more than twice. Only the person may come back all the time, each time doing something else, sometimes whole, sometimes near.
- The camera hardly moves. The movement comes from the things.

## The picture is tall
1080 wide, 1920 high, filled from the upper edge to the lower one: "why always bottom half is free". A person stands with the feet at y 1860. What is
smaller stands on something (a table, a shelf, a parcel) or is stacked. A page is `w: 1000, h: 1780, x: 540, y: 1050`. Photos and clips are the whole picture.
The words are at y 1400 to 1510, or 1600 with a second line. They look after themselves: black on paper, white over a photo or clip, on a breath of paper over
anything else. So legs, tables and pages run on behind them. Keep faces, what is read and what is pressed above y 1370.

## An act
Plain code, run once, before the film starts. It says what happens at which second of the whole film. You have:
- `B` the stage, `T` all things by name: `T.get("box")`. `T.me = { ... }` keeps the looks of a person for the next acts.
- `R("name-tool")` a real thing: `.states` are its pictures (a page has one for each step), each with `w`, `h` and `spots` (`{ text, tag, x, y, w, h }`)
- `L("shopify-logo")` the file of a logo, a face or a photo
- `P("name-tool", 1, "Generate")` the place of a text, link, button or field on state 1 of a page. The field itself: `R(id).states[2].spots.find(s => s.tag === "input")`
Things are placed by their middle; the middle of the picture is x 540, y 960. Names (ids) are used once in the film. No clock, no chance, no internet.

## People
```js
T.me = { skin: "skin3", hair: "curly", top: "#2f6fe0", pants: "#2b3142", sleeves: "hood" }     // who tells it: the same looks in the whole film
const sam = B.person("sam1", { ...T.me, pose: "phone", holds: "phone", mood: "calm", size: 1560, x: 230, y: 1090, z: 24 }).come(7, { from: "left" })
sam.does(8.7, { pose: "shrug", mood: "awkward", holds: "" })        // glides into the next pose and face; as many as you like
sam.walks(9, 0.8, 2.4); sam.to(9, { x: 700 }, [0.8, 1])              // legs: at, seconds, steps; the way is made with .to
const near = B.closeup("near", { ...T.me, mood: "worried", look: [0.4, -0.9], size: 900, x: 540, y: 1235, z: 50 })   // head and shoulders, very big, for a feeling
near.does(26.8, { mood: "angry", flush: 0.7 })                      // look: [-1..1, -1..1], flush 0 to 1 goes red, tilt in degrees
```
- `skin` skin1 (light) to skin6 (dark); `hair` short long bun curly cap scarf bald; `beard: true`; `sleeves` long short hood; `top`, `pants` a colour. They look right, `flip: true` left. Two people never look alike.
- `pose` stand walk run sit slump sad think phone reach hold push lift cheer wave shrug hug facepalm chest flex type kneel crouch jump, or your own from angles: `{ from: "stand", tA: 62, sA: -30, lean: -10 }`
  (tA kA near thigh and knee, tB kB far, sA eA near arm, sB eB far; 0 hangs down, forward is positive). Sit and type need a chair or sofa behind them.
- `mood` calm happy laugh sad cry tired worried angry surprised awkward proud sleep focus. `holds` phone book mug cup bag letter umbrella flower.
- A whole person is 1400 to 1650 tall, at one side, and does something with the thing at the other side. A close-up when the sentence is a feeling. In every act they act: never two seconds in one pose.

## Things
`B.thing("box", { is: "parcel", logo: L("coupang-logo"), size: 620, x: 730, y: 1180, z: 30 })`; `size` is the longer side. `.does(at, { open: 1 }, 0.3)` changes any setting.
- parcel (`logo`, `open` 0 to 1, `fill`), tub (yogurt; `empty: 1` only a dashed outline), cash (a bundle of notes; stack them 104 apart at size 620), coin (`n` for a stack), folder (`label`), bookshelf, bin (what is thrown away goes in behind it: lower z), letter (`open`), lock (`open`), key
- clock (`time` 9.5 is 9:30, `from`, `to` colour the hours between), hourglass (`level` 1 to 0), calendar (`done` days, or `day`, `name`), phone and laptop (`screen` lock alarm messages feed call record map list charging write blank), book (`open`), mug (`steam`), cup, bulb (`on`), brain (`lit`), heart (`beat`, `crack`), battery (`level`), jar (`level`)
- table, counter, chair, sofa, lamp (`on`), bed, door (`open`), window, plant, tree, car, shop (`sign`), stone (`crack`), barbell, dumbbell, shoe, crowd (`n`)
- machines: balance (`tilt` -1 to 1), gauge (`value`), stairs (`n`, `done`), dominoes (`fall`), tower (`items`, `fall`), bars (`values`), gears (`spin`)
Colours: accent second ink light dark wood metal leaf, or a #hex. What isn't there you draw in a card: `B.card("x", { w, h, color: "transparent" })` with SVG in its layer from `Kit.form(path, colour)`, `Kit.box(x, y, w, h, r)`, `Kit.oval(x, y, rx, ry)`, `Kit.blob([[x, y], ...])`, `Kit.poly(points, r)`: solid flat shapes, never outlines.
```js
B.price("cost", "$60", { size: 760, x: 610, y: 600, r: -7, z: 40, color: "#ffd84d" })                              // a price tag on a string, only with a number that was said; "$?" when none was
B.tag("four", "4 of 8", { size: 74, x: 790, y: 180, z: 34, look: "red" })                                         // look: white dark blue green red pale; one to three words
B.card("logo", { w: 860, h: 440, x: 540, y: 560, z: 18, rad: 48 })                                                // .layer(at, until, l => l.innerHTML = "..."): the real logo on a white card
B.photo("sea", { src: "assets/own-2.jpg", w: 1080, h: 1920, x: 540, y: 960, rad: 0, edge: 0, z: 40, float: 0 })    // their photo, the whole picture; later .to(at, { w: 830, h: 1170, y: 715, r: -3 })
B.clip("mine", { file: "assets/own-1.mp4", w: 1080, h: 1920, x: 540, y: 960, rad: 0, z: 40, float: 0, at: 12.2, until: 16, from: 0 })   // let it go before until
B.frame("gold", { w: 760, h: 1080, x: 540, y: 680, z: 48, look: "gold", wide: 80 })                               // a picture frame in front of a photo or clip of the same w, h, x, y. look: oak walnut gold black
B.screen("faq", { states: R("coupang-help").states, w: 1000, h: 1780, x: 540, y: 1050, z: 42, rad: 56 })          // a real page
B.face("elon", { src: L("elon-musk"), size: 420, x: 540, y: 520 })                                                // the real face of somebody who is named
B.badge("box", "new", { text: "$4", size: 110, at: 0.2, corner: "right:-40px;bottom:-10px" })                     // sits on a thing and travels along; or src for a logo
B.hand = { skin: T.me.skin, top: T.me.top }; B.pointer([{ at: 21.5, x: 900, y: 1500 }, { at: 21.8, x: 420, y: 480, press: 22.2 }, { at: 22.6, x: 900, y: 1500, gone: 22.9 }])   // their hand, the finger tip is x, y
```
What everything does, one after the other, each at its second:
```js
.come(at, { from, feel })   // from: "pop" "big" "left" "right" "above" "below", another thing's name, or { x, y }
.to(at, { x, y, s, r, w, h, rad, o }, feel)   // travels, grows, turns; w and h open a card, page, photo or clip
.go(at, { to, feel })       // to: "small" "left" "right" "above" "below", or into another thing
.hop(at, long, high)  .kick(at, dx, dy, dr)  .beat(at, 0.12)  .over(at, z)  .fade(at, 0.35, 6)
```
`feel` is a name (snap, pop, glide, slow, drop, fly) or `[seconds, bounce]`: `[0.5, 0.6]` lands with a swing, `[0.5, 1]` without one.
`B.look(at, { x, y, z }, [1.6, 1])` moves the camera, which rests at x 540, y 800: z 1 to 1.08, x and y by a few dozen dots, back before the next thought. `B.jolt(at, 7)` when something heavy lands.

Real pages are used, not shown:
```js
page.view(at, { y: 262, x: 8, zoom: 1.04 }, [0.8, 1])          // which part is seen: top edge, left edge, zoom
page.type(at, until, "coupang customer service", 2, field)      // the letters come one by one, in the state in which they are typed
page.press(at, { ...P(id, 2, "..."), rad: 8 })                  // gives way under the finger; page.turn(at, 2): the page after that step
page.mark(at, box)                                              // a marker pen over words on the page
page.spot(box, at)                                              // where a place of the page is on the stage: for the hand
```

## How it is told
- **Every sentence is done, not decorated.** "They sent me only four": eight tubs stand on the shelf, and four turn into dashed outlines. "That website is rubbish": its real logo drops into the bin. "I don't care":
  he kicks the parcel out of the picture. Ask of every sentence: who does what with which thing? Then let exactly that happen.
- **Take turns**: a person with a thing, a real page, their own clip as big as the picture, a close-up, a big number, a pile. Never the same kind twice in a row.
- **Their own files are shown like films**: the whole picture, two seconds or more, then maybe shrunk into a print or a frame. All of them where the script has them.
- **One thing becomes the next.** The photo shrinks into a print and flies off, the pressed line opens into the page, the folder lands on it, the prints land on the folder. Old things leave while the new ones come. Never an empty paper.
- **Nothing made up.** Every number, price, date, name and quote on the stage was said by the voice or stands on a page that was found.
- **The end** is a big calm picture: their own photo or clip, or the person with what they won.

## How it moves
Things come about 0.05 s before the word, so they land in it; the heavy one lands exactly on the strong word. 0.06 to 0.1 s between one and the next of a group, from different sides. When something lands, its neighbours feel it (`kick`, `jolt`).
A thing that is asked to `come` while it is still there jumps: let it `go` first. Text on a page is only readable when a line is 40 dots high: zoom in, and mark what counts.

## Words on screen (write_words)
All words of the voice in order, 2 to 5 a line, never more than 34 letters. The strong part of a line, one or two words, between *stars*. Most lines have one. A line ends where the voice would breathe.

## Sound
Somebody else makes the sound, and can't see the film. Mark the moments at which something COULD be heard, in plain words: `B.hear(10.3, "a heavy cardboard box is put down on the floor")`. One mark every two or three seconds:
what makes a sound in real life, and the two or three moments that carry the film. What only appears, floats or leaves gets none. Typing and pressing on a page mark themselves.
