# Style: cartoon

A person with a big readable face acts out what is said. Thick ink, flat colour, calm places, comic timing. The kit draws
and animates it. **You direct: who, where, what they do on which word, how close we are.**
**The drawing fills the whole tall picture.** The person said: "why always bottom half is free and you are plotting everything in just
upper top side, not using full vertical screen".

## A scene

The svg stays empty in the markup; `Kit.stage` fills it and makes the camera group `#scene1-cam`. Later means in front.

```js
Kit.stage("scene1", Kit.place("cafe") + `<g id="scene1-mia"></g>` + Kit.front("counter") + Kit.thing("mug", { id: "scene1-mug", x: 850, y: 1310, scale: 1.6 }))
const mia = Kit.actor(tl, "scene1-mia", Set_.mia, { x: 540, y: 1810, size: 1600, pose: "desk", face: "smile", look: "right" })
```

**The set is small**: the kit already has the people, things and places. Usually:

```js
/* shots: 1 whole body street, 2 same street + face, 3 table cafe, 4 in bed from above. cuts: 1>2 he looks right, 2>3 same face … */
window.Set_ = {
  me: { skin: "#8a5434", hair: "#231826", cut: "curly", top: "hoodie", topColour: "accent", legs: "jeans", legsColour: "#33507e" },
  guy: { skin: "#ffd7b8", hair: "#d9783a", cut: "short", beard: "full", top: "shirt", topColour: "second", legsColour: "#3d4260" },
}
```

Add a function only for a thing that is not in the lists below. Never redraw one that is.

People: `{ skin, hair, cut, top, topColour, legs, legsColour, shoes, face, build }`, colours as #rrggbb or "accent" / "second".
- cut: short swoop buzz curly afro bob long bun ponytail pigtails scarf none · top: tee hoodie sweater turtleneck shirt tank jacket coat dress · legs: pants jeans joggers shorts skirt · face: round long square heart full · build 0.9 to 1.3
- extras: pattern (stripes band dots) with trim, glasses (round square), beard (stubble full moustache), hat (cap beanie headband chef) with hatColour, apron: colour, tie_: colour, lashes, freckles, earrings, boots, tie (hair band colour)
- Only the hero wears the accent colour. The others differ in hair, top and height. When the words tell who is talking, draw that person.

**Acting.** Every call takes the second it happens and returns the actor, so calls chain. Eyes that lead, squash,
blinks and breath are built in: never animate them yourself.
- `.pose(name, at, { flip: true })` (mirrored) stand relaxed hips crossed shrug wave point pointup present stop think facepalm cheeks headgrab hide cheer armsout yes thumbsup slump hug heart beg carry offer drink hold phone call push pull reach crouch lift liftlow curl jump tada kick dance faint lie; seated: sit sitslump floor (side view), sitfront desk chin drive (from the front)
- `.face(name, at)` neutral smile happy excited laugh proud relief love smug determined think confused worried nervous scared gasp embarrassed cringe sad cry tired sleep angry furious disgust dead
- `.look("left" | "right" | "up" | "down" | "upleft" … | "camera" | { x, y }, at)` best is a point: look at a thing before touching it
- `.take(at, "gasp", { pose: "headgrab" })` the comic take, once or twice per video
- `.talk(at, until)` lips follow the real words. The hero tells the story; someone quoted talks on the quote.
- `.walk(x, at, seconds, { run: true })` real steps; `{ view: "away" }` or `{ view: "toward" }` with `{ x, y, size }` walks into or out of the picture; `{ tiptoe: true }` sneaks
- `.hold("mug", { hand: "left" | "right" | "both", at, until })` a thing below, or your own svg text with the grip at 0,0 (`width` for both hands); `until` before a pose that lets go · `.reach("right", x, y, at, { until })` puts a hand on a point
- `.emote(name, at, until)` sweat tears alarm question exclaim bulb hearts anger steam zzz sparkle stars gloom ghost music dots
- `.flush(at, seconds)` the skin goes red from the neck up · `.move({ x, y, size }, at, seconds)` `.hop(at, height)` `.shake(at)` `.back(true, at)` (from behind) `.show(at)` `.hide(at)`
- option `feel`: "snappy" (funny, angry), "soft" (calm, romantic), "heavy" (sad, tired)

**Places** `Kit.place(name, { night, rain, wall: "#…" })`: room bedroom kitchen gym street office cafe park roof stage plain burst (rings, for shouting or winning; never sun rays), inbed (sitting up), bed (from above), car (through the windscreen), entrance (two glass doors from outside; sign: "GYM", open: 0 to 1, doors #id-left and #id-right). With an `id` its windows hold a day and a night sky: fade `#id-night`.
**In front** `Kit.front(name)`, down to the lower edge: counter (`stools: false`) desk (`bag: false`) blanket dashboard (with the bonnet) hedge ledge (a low wall, y 1620).
**Things** `Kit.thing(name, { id, x, y, scale, flip, rot, colour })`, x, y is the middle of its foot, scale 1.3 (the default) fits a person of size 1300: phone mug cup (both take steam: true) glass bottle book openbook dumbbell barbell bag box gift laptop letter paper microphone umbrella flower balloon money key alarm (hour, minute) clock (hour, minute; hands are #id-hour, #id-minute) trophy pillow heart bulb headphones pizza icecream toaster wheel stool chair sofa table nightstand lamp floorlamp plant door (open: 0 to 1) window mirror picture shelf fridge tv bed bench counter register espresso car bus bike tree bush streetlamp sign (text) cloud sun moon. phone, laptop and tv take `screen: "#…"` or svg.
**More** `Kit.person(Set_.boss, { x, y, size, pose, face, look, hold, fade: 0.4 })` a still person, `flat: "#…"` a silhouette · `Kit.weather("rain" | "snow" | "confetti", { id })` in the stage, then `Kit.fall(tl, "#id")` · `Kit.bubble({ id, x, y, w, h, tail: [x, y], kind: "say" | "think", art, text })` · `Kit.bang({ id, x, y, size, text })` · `Kit.beam({ id, from: "window" | "top" | "left" })` flat light · `Kit.letters("CLOSED", { x, y, size })` for signs · `Kit.ink(d, { id, fill, x, y, scale })` your own closed shape, `Kit.line(d, { w })` · `Kit.mix(a, b, t)` `Kit.lighter(c)` `Kit.darker(c)`
**Arrivals** `Kit.pop(tl, "#scene1-mug", at)`, `{ how: "drop" }` or `{ how: "slide" }`, `Kit.gone(tl, "#scene1-mug", at)`.

## Real things
The real page, logo, face or photo of what is talked about, in the cartoon's own flat look. Somebody uses it, holds it, points at it, reacts to it: never only a picture on its own.
`Kit.real(id, { id: "scene2-page", x, y, w, as, rot })` returns SVG like `Kit.thing`; x, y is its middle, w its whole width.
- pages: `as: "phone"` (620 wide fills the picture), `"laptop"`, `"screen"` (on a wall), `"sheet"` · logos: `"sticker"` (white rim, cut out), `"board"` (a shop sign, a box) · faces: `"cutout"` (cut out along its edge), `"frame"`, `"poster"` · photos: `"print"`, `"frame"`, `"poster"` · clips: `"screen"`, `"phone"`
- `Kit.realGo(tl, "#scene2-page", at, { state: 1 })` the page after its next step; `{ to: "Generate names" }` moves to these words on it. Both together work too.
- `Kit.realSpot("#scene2-page", "Generate names")` gives `{ x, y, w, h }` in the picture, for `.look()`, `.reach("right", x, y, at)` or a ring drawn with `Kit.line`
- `Kit.realPlay(tl, "#scene2-clip", at, seconds)` lets a clip run · `Kit.pop` and `Kit.gone` work on all of them
```js
Kit.stage("scene2", Kit.place("office") + Kit.real("name-tool", { id: "scene2-page", x: 700, y: 760, w: 520, rot: 4 }) + `<g id="scene2-mia"></g>` + Kit.real("shopify-logo", { id: "scene2-logo", x: 270, y: 330, w: 300 }))
const mia = Kit.actor(tl, "scene2-mia", Set_.mia, { x: 260, y: 1810, size: 1500, look: { x: 700, y: 700 } })
Kit.pop(tl, "#scene2-logo", said("Shopify"), { how: "drop" })
Kit.realGo(tl, "#scene2-page", said("types"), { state: 1, to: "Generate names" })
const button = Kit.realSpot("#scene2-page", "Generate names")
mia.reach("right", button.x, button.y, said("press"))
Kit.realGo(tl, "#scene2-page", said("press") + 0.2, { state: 2, y: 0 })
```

## Framing

| Shot | Person | Lower edge |
|---|---|---|
| whole body | size 1200 to 1350, y 1660 | floor |
| at a table, from the front | size 1600, y 1810, pose desk or chin | `front("counter")` or `"desk"`, things on it at y 1310, scale 1.6 |
| face | size 2100 to 2300, y 2300 to 2450 | chest and arms |
| sitting up in bed | size 1450, x 440, y 1745, pose sitfront, `shadow: false` | `place("inbed")`, `front("blanket")`; nightstand top at 960, 1180 |
| in bed, from above | size 1350, y 1770, pose lie, `shadow: false` | `place("bed")`, `front("blanket")` |
| driving or parked | size 1650, y 1800, pose drive, `.hold("wheel")` | `place("car")`, `front("dashboard")` |
| two people | sizes 1050 to 1150, x 320 and 770, facing each other | floor |
| a big thing | 600 to 900 high, foot at y 1310 | `front("desk")` |
| only a hand | size 4800, x -1000, y 3950, `.reach("right", x - 200, y)` | the big thing it touches |

A head is as wide as a third of the size; its middle is at y - 0.78 x size, seated y - 0.65 x size. Floors begin at y 1560; people further back stand at
y 1590, size 700 to 900. `Kit.camera(tl, "#scene1-cam", keys)` pushes in on the feeling: zoom 1.4 to 1.7, x, y of the head plus 200. Nothing covers a face.
**The captions stand in front of the drawing, y 1350 to 1560**: before legs, a counter, the lower wall. No face there, no busy hands, letters, white or
striped top. What you draw yourself goes down to y 1920 too.
**Give every scene another distance or angle than the one before**, and the strongest feeling a face shot.

## Timing

The action comes just before its word, the feeling just after it. Before the punch, freeze for 0.4 to 0.7 s. Then the take, then a hold on
the face, looking at the camera. The others watch, and react 0.2 s later. Sad: one pose per scene, `feel: "heavy"`, long holds.

## Handing over
- **On a look**: they look at something; the next scene opens on it.
- **Same spot, same size**: the last pose is the first pose of the next scene, in a new place.
- **Carried**: they walk out on the right, `Kit.exit(tl, "scene1", "right")`; next scene `Kit.enter(tl, "scene2", "right")`. Also left, up, down.
- **Into the feeling**: `Kit.exit(…, "zoom", { x, y })` into an eye, a phone, a bubble; next is what is inside.
- **Closing circle**: `Kit.exit(…, "iris", { x, y })` only ends a joke. As the last picture, `{ y: 960, rest: 860 }` stays open.
At most two of these in a video; the default is a plain cut on a strong word.

## A whole scene

"This guy waves at me, and I wave back. And he was waving at the person behind me."

```html
<template>
  <style>#root { position: absolute; inset: 0; overflow: hidden; background: var(--ground); }</style>
  <div id="root" data-composition-id="scene2" data-width="1080" data-height="1920">
    <svg id="scene2-art" width="1080" height="1920" viewBox="0 0 1080 1920"></svg>
  </div>
  <script>
    (function () {
      const tl = gsap.timeline({ paused: true })
      const said = Kit.said("scene2")
      Kit.stage("scene2", Kit.place("street") + `<g id="scene2-girl"></g><g id="scene2-guy"></g><g id="scene2-me"></g>`)
      const me = Kit.actor(tl, "scene2-me", Set_.me, { x: 490, y: 1665, size: 1250, pose: "relaxed", look: "right" })
      const guy = Kit.actor(tl, "scene2-guy", Set_.guy, { x: 935, y: 1590, size: 720, face: "happy", look: "left" })
      const girl = Kit.actor(tl, "scene2-girl", Set_.girl, { x: -120, y: 1590, size: 700, face: "happy", look: "right", hidden: true })
      guy.pose("wave", said("waves"), { flip: true }).face("excited", said("waves"))
      me.look({ x: 935, y: 1030 }, 0.3).face("smile", said("waves") + 0.2)
        .pose("wave", said("wave")).face("excited", said("wave"))
        .look("camera", said("waving")).face("neutral", said("waving"))
      girl.show(said("person")).move({ x: 150 }, said("person"), 0.35).pose("wave", said("behind")).hop(said("behind"), 80)
      me.look({ x: 150, y: 1040 }, said("behind"))  // then nothing, for half a second
      const punch = said("me", 2) + 0.3
      me.take(punch, "gasp", { pose: "stand" })
        .pose("cheeks", punch + 0.7).face("embarrassed", punch + 0.7).look("camera", punch + 0.7).emote("steam", punch + 0.9, said.length)
      Kit.camera(tl, "#scene2-cam", [{ at: 0 }, { at: punch + 0.7 }, { at: punch + 1.2, x: 500, y: 880, zoom: 1.6, ease: "power3.inOut" }])
      window.__timelines["scene2"] = tl
    })()
  </script>
</template>
```

## Five ways it goes wrong
1. **Nobody acts.** Fix: at least three changes of face, gaze or pose in every scene, each on a word.
2. **Everybody acts at once.** Fix: one mover.
3. **Small people in a big room, an empty lower half.** Fix: go closer, with a front piece.
4. **Home-made drawings next to the kit** (thin lines, glows). Fix: the things above, or `Kit.ink` with one bold shape.
5. **Words drawn again** in labels or bubbles. Fix: a picture in the bubble, or let the face say it.
