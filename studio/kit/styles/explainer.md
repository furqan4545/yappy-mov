# Style: explainer

Solid 2D illustration: big flat shapes, sprayed shade, soft shadows. One object whose working is the idea. Pictures change into each other; nothing is a slide.

**Rule one: build with `Kit`.** People, objects, machines and places are already drawn, better than you can now. A scene with its own phone, bed, person or room in SVG gets thrown away. No icons on blocks, plates or in circles.

**First recast every scene.** The brief's writer doesn't know these parts: keep what it means, not how it says to draw it. Blocks with icons become a `tower` of real things; a floor plan or a home becomes `Kit.home`, once, and then the room itself; a stick figure becomes a person. For each scene choose one `Kit.place` (`plain` for ideas), one hero part that fills the frame, the setting that changes on the strongest word, a framing. Never the same place and framing twice in a row, never one room for all scenes. Then write, look once, fix once.

## The look in numbers
- Four colours and their shades: ground, ink, accent, second. The subject wears `accent`, nothing else is as strong.
- Parts have their own shade, bright edge and shadow. No outlines, glows, gradients or blur.
- Things stand on **y 1180**. Below is floor and captions: no part or path below y 1250.
- **The subject fills 45 to 75 percent of the width.** A person is slim, so go to them: `zoom 1.7 to 2.4` at `y 560 to 700`; zoom 1 when the place matters.
- Text only on real screens, signs and clocks.

## How a scene is made
- `Kit.show("scene2", …parts)`, back to front, fills `<svg id="scene2-art">` and puts everything under one camera, `scene2-cam`.
- Every part takes `id, x, y` (middle of its foot, default 540, 1180), `scale` (1 is big: see the sizes), `flip`, `turn` (degrees), `lift` (above its shadow), `grow` (0 to 1, out of the floor), `show` (opacity), `shadow: 0`.
- **`Kit.go(tl, id, { at, duration, ease, ...any settings })` is how everything moves.** Any number, colour, pose, mood or shape glides to its new value. Several steps fit in one call. No GSAP tweens on parts.
- `Kit.enter(tl, id, { at, from })` hides it until `at`, from: `floor`, `above`, `left`, `right`, `pop`.
- `Kit.walk(tl, id, { at, x, run, then })` walks a person to x and takes the pose `then`.
- `Kit.camera(tl, "#scene2-cam", keys)`: `at, x, y, zoom, turn, ease`. Keep it drifting: `ease: "none"`, zoom +0.06.

## Parts (width x height at scale 1, own settings)
People. Same looks in every scene: `skin` (skin1 light to skin6 dark), `hair` (short long bun curly cap scarf bald), `beard`, `top`, `sleeves` (long short hood).
- `person` 260x905: `pose` stand walk run sit slump sad think phone reach hold push lift cheer wave shrug hug facepalm chest flex climb drive type kneel crouch jump lie; `mood` calm happy laugh sad cry tired worried angry surprised awkward proud sleep focus; `holds` phone book mug cup bag letter umbrella flower barbell; `flush` 0 to 1 goes red; `empty: true` only an outline. Faces right; `flip` for left. sit, slump, type need a seat: `chair` with the same x, y, scale drawn first, or bed, sofa.
- `face` 660x780, head and shoulders behind a table edge: `mood`, `look: [x, y]` -1 to 1, `flush`, `tilt`.
- `hand`: `does` point grip open pinch flex. x, y is the fingertip, the grip or the elbow; the arm comes from the left (`flip`, `turn`), for grip from below.
- `crowd` 900x380: `n`, `marked` (index in colour).

Things
- `phone` 430x880: `screen` lock alarm messages (`count`) feed (`scroll`) call record map (`level`) list (`count`) charging (`level`) write off blank; `time` 7.5 is 7:30, `text`, `held: true` in a hand, `cable: true` plugged in, `buzz` 0 to 1 shakes it, `draw`: your own SVG, 394x844. `laptop` 900x510, same screens.
- `clock` 540x570: `time`, `from`, `to` colour the hours between, `bells: true` alarm clock. `calendar` 524x590: `done` days filled, or `day: 12`, `name`.
- `book` 310x430: `open` 0 to 1, `flip` turns a page, `flat: true` lies closed, 430x84. `bed` 890x430: `sleeper`, `mood`, `pillow`: a small part at x -300, y -300. `pillow` 780x300. `door` 464x900: `open`, `beyond` colour of the light. `window` 720x690: `day` 0 to 1, `rain`, `fall`.
- `table` 860x340 (`w`), `counter` 900x430 (`w`, `h`), `chair` 290x520, `sofa` 860x420, `lamp` 260x860: `on`. `mug` 330x260: `steam`. `cup` to go 290x480. `letter` 600x400: `open`. `shoe` 550x280.
- `car` 900x440, faces right: `driver: "tired"` (a mood) sits in it, `lights`; the wheels turn when x moves. `shop` 700x1030, a building front: `sign` dumbbell cup cross book heart house coin or a word, `open` door (at x + 140, 540 high).
- `stone` 520x390, a weight: `crack`. `heart` 500x450: `beat`, `crack`. `brain` 600x500: `lit` 0 to 1. `bulb` 350x560: `on`. `key`. `lock` 400x700: `open`. `coin` 300x300: `spin`, or `n` for a stack. `barbell` 960x260: `plates`, bar 130 above y. `dumbbell`.
- `plant` 330x700: `grown`, `wilt`. `tree` 540x780. `cloud`, `sun` (`moon`), `rain` (`fall`: +1 a second), `bubble` (`text: "two|lines"` or `draw`: a small part at 0,0; tail tip at x, y; `side: -1`).

Machines that explain
- `tower` 420x850, a pile that can fall: `items: ["shoe", "book", "mug", "clock"]` from the bottom (or books cup phone laptop stone letter coin heart brain house pillow calendar plant dumbbell), `sway` -1 to 1, `fall` 0 to 1, `up`: how many so far.
- `home` 980x1230, a house cut open: bedroom upstairs, kitchen downstairs. `up`, `down` 0 to 1 light in each, `sleeper`, `day`. Put things on the pillow (-280, -620) or the worktop (-190, -196), times its scale, from its foot.
- `balance` 924x600: `tilt` -1 to 1, `left`, `right`: parts at 0,0 on each pan. `gauge` 740x430: `value`. `gears` 640x530: `spin`. `jar` 440x640: `level`, `wave`. `battery` 360x680: `level`. `hourglass` 390x570: `level`. `dominoes` 860x360: `n`, `fall`, `big`. `stairs` 860x600: `n`, `done` (top of step k is at y - 600k/n). `bars` 760x700: `values: [0.2, 0.9]`, `on`.
- `path`: `points` in frame coordinates, `draw` 0 to 1, `width`, `arrow`, `dash: "1 34"` dots, `bed` (colour of the empty track).
- **`thing`: one solid object that turns into another**, about 560 wide. `shape`: circle square bar plank clock phone bed house heart coin book door cloud drop bulb star mountain speech brain cup battery flame pencil, or your own closed path around 0,0. `Kit.go(tl, id, { at, shape: "clock", fill: "second", duration: 0.7 })`.

Places, `Kit.place({ kind, day, window: "left" | "none" })`: plain (`shape` arch circle half none), room, bedroom, street, hills, sea (`wave`), road (`move`), sky, gym, table; kitchen, office, cafe show a worktop to stand things on, `floor: true` when a person stands there; car is the driver's seat (`rain, fall, wiper` 0 to 1, `clock: "9:12"`, `mirror: "tired"` shows the eyes, `view` a place outside).

Your own: `Kit.form(d, color, { inside })` gives any closed path the material. Paths: `Kit.box(x, y, w, h, r)`, `Kit.oval(x, y, rx, ry)`, `Kit.blob([[x, y], …])` smooth, `Kit.poly(points, r)`. Also `Kit.tube(points, widths, color)`, `Kit.line(points, width, color)`, `Kit.flat(d, color)`, `Kit.words(x, y, size, text, color)`. A color is a name (accent second ink light dark wood metal leaf), `["accent", -20]` darker, or a hex. **Anything of your own that moves or appears twice is made with `Kit.make(o, { level: 0 }, s => svgText)`**, drawn around 0,0 (its foot): then `x`, `y`, `scale`, `Kit.go` and `Kit.enter` work as for every part.

**write_set is short here, under 50 lines**: your choice for every scene, the cuts, the looks of the people, one machine of your own at most. Inside it use consts, never `Set_.x`.
```js
/* 1 bedroom, bed with sleeper, whole. alarm phone comes in, mood to surprised on "seven"
   2 plain circle, clock, huge. time 7 to 8, the hour coloured, on "hour"
   cut 1>2: phone { x: 540, y: 1100, scale: 0.9, time: 7 }, camera { x: 540, y: 700, zoom: 1.6 } … */
window.Set_ = {
  me: o => Kit.person({ skin: "skin4", hair: "bun", ...o }),
}
```

## A complete scene
Said: "One coffee is four dollars. Every day, that is a whole month of rent."
```html
<template>
  <style>
    #root { position: absolute; inset: 0; overflow: hidden; background: var(--ground); }
  </style>
  <div id="root" data-composition-id="scene1" data-width="1080" data-height="1920">
    <svg id="scene1-art" width="1080" height="1920" viewBox="0 0 1080 1920"></svg>
  </div>
  <script>
    (function () {
      const tl = gsap.timeline({ paused: true })
      const said = Kit.said("scene1")
      // One machine is the whole idea: what you buy on one pan, the rent on the other.
      const scales = o => Kit.make(o, { shape: "cup", fill: "accent", coins: 1, tilt: 1 }, s =>
        Kit.balance({
          x: 0, y: 0, tilt: s.tilt, fill: "second",
          left: s.coins > 1 ? Kit.coin({ x: 0, y: 0, scale: 0.62, n: s.coins }) : Kit.thing({ x: 0, y: 0, scale: 0.4, shape: s.shape, fill: s.fill }),
          right: Kit.thing({ x: 0, y: 0, scale: 0.42, shape: "house", fill: "accent" }),
        }))
      Kit.show("scene1", Kit.place({ kind: "plain" }), scales({ id: "scene1-scales", y: 1170, scale: 0.95 }))
      Kit.camera(tl, "#scene1-cam", [
        { at: 0, x: 248, y: 740, zoom: 2.8 },                             // so close it is only a cup
        { at: said("every"), x: 252, y: 740, zoom: 3, ease: "none" },
        { at: said("day") + 0.7, x: 540, y: 900, zoom: 1, ease: "power3.inOut" },  // pull out: it stood on scales
        { at: said.length, x: 540, y: 880, zoom: 1.07, ease: "none" },
      ])
      Kit.go(tl, "scene1-scales",
        { at: said("four"), shape: "coin", fill: "#e8b23c", duration: 0.6 },       // the cup becomes its price
        { at: said("day"), coins: 8, tilt: -0.06, duration: 1.7, ease: "power1.inOut" },
        { at: said("rent"), tilt: 0.05, duration: 0.5, ease: "back.out(3)" })      // and it balances
      window.__timelines["scene1"] = tl
    })()
  </script>
</template>
```

## How scenes hand over
The same call gives exactly the same picture. So the part and camera key that end one scene also start the next. Good cuts: **same thing, new place** (the phone keeps its spot); **dive** (zoom 5 to 7 into a screen or an open door until one colour fills the frame); **turn into** (a `thing` ends as a clock, the next scene opens on `Kit.clock`).

## What goes wrong, and the fix
1. *Small things in a row, the top half empty.* One thing, big, or the camera close to it: the face, the hand, the phone.
2. *Objects with nothing between them.* One machine or `thing`; its setting moves on the word.
3. *Arrives, then stands still.* Two or three `Kit.go` steps a scene, on words.
4. *Floating.* Things stand on y 1180, on a table (y - 340 x its scale) or in a hand; in the air `shadow: 0`.
5. *Too much.* One place, one person, one or two things.
