# Style: pencil sketch

A real pencil drawing on real paper, filmed: graphite, hatching for shadow, one coloured pencil. The parts
below already draw this way. **Your job is the staging: who is on the page, how big, what they do on which word.** Two looks per scene are enough.

## The page
```js
Kit.page("scene2", tl, `…the drawing, back to front…`)   // first call, right after the timeline
```
The scene's markup is only the empty root div.

## The tall picture
**The drawing fills the sheet, 1080 x 1920, from edge to edge.** The person who ordered these films: "why always bottom half is
free and you are plotting everything in just upper top side, not using full vertical screen". The captions stand in front; there
(y 1360 to 1540) the pencil gets lighter by itself. Behind them goes something calm: legs, a jacket, a floor. Faces, hands and
lettering stay above y 1340.

| Picture | Where | Around it |
|---|---|---|
| Whole body | y 1700, height 1150 to 1300 | sign or window above, floor below |
| Sitting | y 1700, height 1300 to 1500 | window above, chair and floor |
| Two people | y 1690, height 1250, x 300 and 720 | tree above, bench, grass |
| In bed | x 1010, y 1230, height 880 | window above, floor below |
| Driving | x 400, y 1560, height 1150 | sky above, road below |
| To the thighs | head 300 to 350, y 520 to 580 | door or street behind |
| Close face | head 650 to 750, y 700 | window beside it |
| Big hand | wrist y 1250 to 1330, size 550 to 650 | what it reaches for above |
| Big thing | 700 to 950 wide, bottom at y 1300 | table, road or floor below |

## The look in numbers
- Paper: `--ground`, always light. Lines: `--ink`, 5 to 8 thick; never under 4. Nothing pure black, no gradients.
- Tones: skin and paper 0, light things 0.15, clothes 0.3 to 0.5, dark things 0.7 to 0.9. Every picture needs one dark, one mid tone and white paper.
- Colour goes on with `colour: "accent"` in a part, so the strokes show; never a plain `fill`. `--accent` on **one** thing per scene, the one that matters. `--second` at most once, quiet (a jumper, rain).
- Light comes from the top left and is paper left white: to make something shine, darken what is around it.

## People: `Kit.person({ id, … })`
- Whole body: `x, y` = feet, `height` in pixels. Closer: `head` (chin to top, pixels) and `x, y` = middle of the face; the body goes on below.
- **Go close**: at most one scene in three shows a whole standing body.
- `turn`: 0 faces us, 90 faces right, -90 left, 180 from behind. 30 to 60 looks best for faces, 90 for walking and sitting.
- `pose`: stand relaxed tired walk run sit slump scroll(sitting with a phone) despair(head in hands) floor(hugging knees) lounge type drive phone(standing) call think talk explain shrug point pointup wave cheer reach hips crossed hug heart(hand on chest) carry overhead rack(bar at the shoulders) deadlift hold crouch lie sleep
- `face`: neutral calm peaceful asleep happy laugh sad crying worried surprised angry determined tired smirk thinking
- `body`: man woman kid. `hair`: short crop messy curly bob long bun tail bald scarf. Also `hat: "cap"` or `"beanie"`, `beard: 1`, `glasses: 1`, `blush: 1`, `hairTone` 0.2 to 1. Fit them to the voice.
- `top`: tee tank shirt hoodie jacket coat dress, with `topTone` 0 to 0.8 or `topColour: "accent"`. `legs`: trousers shorts skirt, with `legTone`.
- `holds` (right hand of the picture) or `holdsLeft`: phone cup mug book letter umbrella bag heart plant mic dumbbell, or barbell with overhead, rack, deadlift, hold. A cup to drink from: pose phone.
- Small corrections: `nod` (+ down), `look` (+ right), `tilt`, `lean`, `bend`, `twist`.

**Acting**, on the words. Only write what changes:
```js
Kit.act(tl, "scene2-man", [
  { at: said("then"), pose: "stand", face: "worried", dur: 0.7 },
  { at: said("went"), pose: "walk", x: 700, dur: 1.8, ease: "none" },   // feet follow the ground
  { at: said("smiled"), face: "happy", look: -20, dur: 0.4 } ])
```
`{ talk: said }` as a last argument moves the mouth. `Kit.where("scene2-man", "handR", at)` gives `{x, y}` of head, handR, handL, chest or hips.

**A big hand**: `Kit.hand({ id, x, y, size, do, turn, rot, left })`: x, y = wrist, size = wrist to fingertip. The arm goes on until it leaves the page. `do`: rest open flat fist grip point hold cup pinch. turn 0 = back of the hand, 180 = palm. rot 90 = pointing right. `sleeveTone`, `sleeveColour`.

## Things: `Kit.prop(name, { id, x, y, h, flip: 1, colour })`
x = middle, y = bottom (1700 if left out), h = height.
phone laptop book letter mug cup(coffee to go) clock or alarm(`time: 9.5`) bulb(`on`) heart plant seedling(`grow`) tree house(`on`) city(`on`) cloud(`dark: 1`) sun moon mountain umbrella streetlamp(`on`) lamp(`on`) window(`sky: "night"` or `"rain"`) stairs road speech thought box bag mic dumbbell barbell coins(`count`) key wheel(steering wheel, from the front) dog cat bird(`flap`) door(`open` 0 to 1, `glass: 1`) car

**Furniture** fits a person: give it the same x and y as the person and `h` = the person's height. Behind them: chair bench sofa(they face us) bed(person: pose lie or sleep; x is the foot end, the head lies one height to the left) desk cabin(car seat and wheel; person: pose drive, turn 90). In front: blanket cabindoor.

`Kit.change(tl, "scene2-door", [{ at: said("open"), open: 1, dur: 0.8 }])` changes any number of a prop, glow or dark over time.

## Your own shapes
- `Kit.shape({ id, d, tone, shade, colour, w })`: any closed SVG path. Gets paper fill and hatched shadow. `shade` 0 to 0.7 = how far the shadow reaches in.
- `Kit.parts({ id, x, y, k, parts: [["M0 0 …Z", { tone: 0.4 }], …] })`: one thing from several paths; k = pixels per unit. Add `line: 1` for open strokes.
- `Kit.line({ d, w, colour })`, `Kit.arrow({ d })`, `Kit.text({ x, y, size, text })` hand lettering, only for signs, screens and labels.
- Plain `<path>` and `<circle>` also turn into pencil. Wrap things that move together in `<g id="scene2-…">`.
- `Kit.photo({ src: "assets/…", x, y, w, h, rot: -3 })`: the person's own photo, taped to the page. Their video: a `<video id="scene2-clip" class="clip" src="assets/…" muted playsinline data-start="0" data-duration="…" data-track-index="0">` in the root div with `z-index: 2; mix-blend-mode: multiply`, over a `Kit.shape` of the same size.

## Light, dark, weather
- `Kit.dark({ id, tone: 0.55, holes: [{ x, y, r }] })`: the whole page scribbled dark, open around the light. Put it behind the person, over wall and floor.
- `Kit.glow({ id, x, y, r, follow: ["scene2-man", "handR"] })`: coloured light around a lamp, screen or door. `Kit.beam({ d })`: light on a floor or wall.
- `Kit.rain({ id })` over the whole page (`snow: 1`), `Kit.ripples({ id, x, y, r })` on a puddle (x 860, y 1780), `Kit.scribble({ id, x, y, r })`: a tangle for worry.
- `Kit.ground({ id, y, kind })`: the floor from y, where the wall ends (1560), to the lower edge. `kind`: boards tiles grass street(`puddles: 1`) water, or none. Feet stand 100 to 150 below its y. **Every scene but a close-up has one.**
- `Kit.tone({ d: "M0 0H1080V1560H0Z", tone })`: the wall, shade without a line; for a close-up to V1920.

## Drawing and moving
- `Kit.draw(tl, "#scene2-door", at, 0.7)` draws anything: outline, then shading. 0.5 to 1.1 s. `{ from: 0.4 }` starts half done.
- `Kit.rub(tl, "#scene2-door", at)` rubs it out. GSAP moves any `<g>` or part by id.
- `Kit.camera(tl, "#scene2-cam", keys)`: one slow push of 1.05 to 1.4 per scene, towards a face, a hand or the light.

## A whole scene
Said: "I kept staring at my phone, and then it lit up."
```html
<template>
  <style>#root { position: absolute; inset: 0; overflow: hidden; background: var(--ground); }</style>
  <div id="root" data-composition-id="scene2" data-width="1080" data-height="1920"></div>
  <script>
    (function () {
      const tl = gsap.timeline({ paused: true }), said = Kit.said("scene2")
      const lit = said("lit")
      Kit.page("scene2", tl, `
        ${Kit.ground({ id: "scene2-floor", y: 1560, kind: "boards" })}
        ${Kit.dark({ id: "scene2-dark", tone: 0.55, holes: [{ x: 470, y: 1000, r: 470 }] })}
        ${Kit.prop("window", { id: "scene2-window", x: 800, y: 700, h: 520, sky: "night" })}
        ${Kit.prop("chair", { id: "scene2-chair", x: 400, y: 1700, h: 1500 })}
        ${Kit.glow({ id: "scene2-light", follow: ["scene2-her", "handR"], r: 30, amount: 0 })}
        ${Set_.her({ id: "scene2-her", x: 400, y: 1700, height: 1500, turn: 62, pose: "scroll", face: "tired", holds: "phone" })}`)
      Kit.draw(tl, "#scene2-dark", 0.1, 1.2)
      Kit.draw(tl, "#scene2-window", said("staring"), 0.8)
      Kit.act(tl, "scene2-her", [
        { at: said("then"), nod: 10, face: "worried", dur: 0.5 },
        { at: lit + 0.15, nod: 2, bend: 8, face: "happy", dur: 0.7 }])
      Kit.change(tl, "scene2-light", [{ at: lit, r: 400, amount: 1, dur: 0.5, ease: "out" }])
      Kit.camera(tl, "#scene2-cam", [{ at: 0, x: 540, y: 960, zoom: 1 }, { at: said.length, x: 560, y: 880, zoom: 1.3 }])
      window.__timelines["scene2"] = tl
    })()
  </script>
</template>
```

## The shared set
The cast and the places, as settings, not new drawings.
```js
window.Set_ = {
  her: o => Kit.person({ body: "woman", hair: "bun", top: "hoodie", topColour: "second", ...o }),
  gymdoor: o => Kit.prop("door", { glass: 1, y: 1600, h: 1250, ...o }) }
```
Decide the framing of all scenes here, and make neighbours differ.

## From scene to scene
The first frame shows the last scene's main thing already on the page, same place and size; what is new draws itself around it. For a jump, rub the old picture
out in the last 0.4 s. Never open on empty paper; in scene 1 the subject starts with `{ from: 0.4 }`.

## Real things
The real page, logo, face or photo of what is talked about, drawn from life with the same pencil. Somebody uses it, holds it, looks at it.
`Kit.real(id, { id: "scene2-page", x, y, w, as, rot })` returns SVG for `Kit.page`; x, y is its middle, w its whole width.
- pages: `as: "phone"` (620 wide fills the sheet), `"laptop"`, `"sheet"` (a page of paper) · logos: `"plain"` (drawn straight on the paper), `"board"` (a sign) · faces and photos: `"plain"` (the drawing itself, big, 700 to 900 wide), `"print"`, `"frame"` · clips: `"print"` (a flip book)
- `Kit.realDraw(tl, "#scene2-face", at, 1.6)` lets a face, photo or logo draw itself, lines first, then the shading
- `Kit.realGo(tl, "#scene2-page", at, { state: 1 })` the page after its next step; `{ to: "Generate names" }` moves to these words on it
- `Kit.realSpot("#scene2-page", "Generate names")` gives `{ x, y, w, h }` in the picture: put a ring or an underline there with the coloured pencil (`Kit.line({ id, d, colour: "accent", w: 9 })` and `Kit.draw`). The page has to be on the sheet first, so add the ring with `insertAdjacentHTML` into `#scene2-cam`
- `Kit.realPlay(tl, "#scene2-clip", at, seconds)` lets the flip book run

## How it goes wrong
1. **Small people in empty paper, or an empty lower third.** Use the table above. A face under 130 pixels says nothing.
2. **A pale picture without darks.** Night: `Kit.dark`. Day: `Kit.tone` 0.3 on the whole wall, dark hair and trousers, so faces shine white.
3. **A still person.** Give every person at least two `Kit.act` keys on words: a look, a breath out, a step.
4. **Loose body parts.** A hand comes in from the edge with its sleeve; never legs or arms alone. Who tells their own story is seen in most scenes.
5. **Things that don't meet.** Use `holds`, `follow`, `Kit.where` and matching furniture numbers.
