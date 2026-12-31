# How a scene file works

You write one HTML file per scene. A renderer shows each scene at its own time and steps through your GSAP timeline
frame by frame, 30 frames a second, in any order. So everything on screen must be decided by timeline time alone.

```html
<template>
  <style>
    #root { position: absolute; inset: 0; overflow: hidden; background: var(--ground); }
    /* prefix every id and class with the scene id: all scenes share one page */
    #scene1-moon { position: absolute; left: 700px; top: 260px; }
  </style>
  <div id="root" data-composition-id="scene1" data-width="1080" data-height="1920">
    <svg id="scene1-art" width="1080" height="1920" viewBox="0 0 1080 1920">…</svg>
  </div>
  <script>
    (function () {
      const tl = gsap.timeline({ paused: true })
      const said = Kit.said("scene1")          // times of the words, in seconds from the start of this scene
      tl.fromTo("#scene1-moon", { y: 60, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7, ease: "power3.out" }, said("moon"))
      window.__timelines["scene1"] = tl         // always last
    })()
  </script>
</template>
```

Rules of the renderer
- The frame is 1080 x 1920 and **the picture fills all of it, from the upper edge to the lower one**. The person who ordered these videos about
  one that didn't: "why always bottom half is free, everything in just the upper side, not using the full vertical screen". Think of a tall
  poster: wide shots have sky, lamps or a wall above and floor, legs, road or water below; close shots run out of the lower edge.
- What has to be seen (faces, hands, the thing it is about) stays inside x 90 to 990 and y 120 to 1340.
- **The captions stand in front of the picture**, y 1350 to 1560, in letters with their own shadow. The scene goes on behind them: a jacket, legs, a table,
  a floor, grass. Not there: a face, hands that do something, other letters, small bright patterns.
- Below y 1640 apps lay their buttons over it: the scene goes on there too, down to the edge, but nothing in it has to be understood.
- Prefix every id and class with the scene id. Never reuse an id. Style `#root` only for the background.
- Place tweens at absolute seconds as the last argument. Use `fromTo` for entrances, so a frame can be drawn in any order.
- Nothing random and no clock: `Kit.random(seed)` gives a repeatable random function. No timers, no `requestAnimationFrame`.
- No endless repeats. Work out the number: `repeat: Math.ceil(length / 2) - 1`.
- Animate `x`, `y`, `scale`, `rotation`, `opacity`, `strokeDashoffset`, `clipPath`, SVG `attr`. Never `left`, `top`, `width`, `height`.
- A CSS `transform` on something GSAP also moves gets lost: set the start inside the tween instead. For SVG parts set
  `transformOrigin` (`"50% 100%"`) or `svgOrigin` (`"540 900"`, in drawing units) in the tween.
- Only files in `assets/` and `lib/`. Nothing from the internet. No text in fonts that were not named in the style guide.
- `Set_` holds the drawings shared by this video's scenes (lib/set.js). Put them in with `innerHTML` before you build the timeline, or write
  them straight into the markup from the script: `document.querySelector("#scene2-art").innerHTML = Set_.car({ id: "scene2-car", x: 300, y: 900 })`.
- Shared helpers in every scene (already loaded):
  - `Kit.said(id)` returns `at(word, n = 1)`: when the n-th time that word is said begins, in this scene's seconds. `at.length` is
    how long the scene lasts, `at.words` the list of `{ s, t, e }`.
  - `Kit.random(seed)` returns a function giving 0 to 1.
  - `Kit.draw(tl, selector, at, duration, options)` draws SVG strokes as if by hand, one after the other.
  - `Kit.camera(tl, selector, keys)` moves a wrapper like a camera: `keys = [{ at, x, y, zoom, ease }]`, where x, y is the point of
    the drawing (0 to 1080, 0 to 1920) that sits in the middle of the frame. Start the first key at 0.

What makes it good
- **Something changes on every spoken thought.** Put the change on the word that means it, using `said("word")`. A picture that
  appears and then sits still for four seconds is a slide, and slides are what we are trying not to make.
- **The first picture decides whether anybody stays.** At 0.0 s of scene1 the subject is already in the frame, big, and already
  moving. Never open on an empty place that somebody then walks into.
- **One subject, big.** It fills 45 to 75 percent of the width and is recognisable at a glance on a phone at arm's length.
- **Scenes hand over to each other.** The last picture of one scene shares something with the first picture of the next: the same
  object in the same place, the same direction of movement, the same shape. Say to yourself what carries over before you draw.
- **Vary the framing**: wide, close, from above, over a shoulder. Never the same centred object five times.
- **Rhythm.** Quick when the voice is quick, still when the voice stops. Hold the last picture of the video at least one second.
- Movement has a cause and weight: slow in, slow out for heavy things; a long soft landing for arrivals (`power3.out`, `expo.out`);
  overshoot only for living or bouncy things (`back.out(1.5)`).
- Avoid: everything fading and sliding up; loops that only bob; cards, icons in circles, bullet lists; glows; gradients as
  decoration; words repeated from the captions; empty top or bottom halves.
