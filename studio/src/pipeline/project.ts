// Lays out the video as a HyperFrames project: one file per scene, the captions on top, and the drawing tools.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { KIT_DIR } from '../config.ts'
import type { Style } from '../types.ts'
import { captionChunks, isRtl } from './captions.ts'
import type { Cut, CutWord } from './cut.ts'
import type { Plan, PlannedScene } from './plan.ts'
import type { Real } from './real/types.ts'

export const FPS = 30

export interface TimedScene extends PlannedScene {
  start: number
  end: number
  words: CutWord[]
}

/** Each scene arrives just before its first word and holds until the next one. */
export function timeScenes(plan: Plan, cut: Cut): TimedScene[] {
  const frame = (t: number) => Math.round(t * FPS) / FPS
  const starts = plan.scenes.map((s, k) => {
    const w = cut.words.find(x => x.src >= s.from)
    return k === 0 ? 0 : frame(Math.max(0, (w?.start ?? cut.seconds) - 0.13))
  })
  return plan.scenes.map((s, k) => ({
    ...s,
    start: starts[k]!,
    end: k + 1 < starts.length ? starts[k + 1]! : frame(cut.seconds),
    words: cut.words.filter(w => w.src >= s.from && w.src <= s.to),
  }))
}

interface CaptionLook {
  font: string
  weight: number
  upper: boolean
  y: number
  /** Where the letters start inside a line of this font, as a share of its size. */
  ascent: number
}

const CAPTION: CaptionLook = { font: '"Montserrat", "Helvetica Neue", "Noto Sans", sans-serif', weight: 800, upper: true, y: 1440, ascent: 0.859 }

const require = createRequire(import.meta.url)

export function writeProject(input: { dir: string; plan: Plan; cut: Cut; scenes: TimedScene[]; language: string; reals?: Real[] }): string {
  const { plan, cut, scenes } = input
  const root = join(input.dir, 'video')
  for (const d of ['compositions', 'lib', 'assets', 'fonts']) mkdirSync(join(root, d), { recursive: true })
  cpSync(join(KIT_DIR, 'lib'), join(root, 'lib'), { recursive: true })
  cpSync(join(KIT_DIR, 'fonts'), join(root, 'fonts'), { recursive: true })
  cpSync(join(dirname(require.resolve('gsap')), 'gsap.min.js'), join(root, 'lib', 'gsap.min.js'))
  if (plan.style === '3d') {
    // The real surfaces (cloth, wood, stone) lie next to the page, so the drawing can load them.
    cpSync(join(KIT_DIR, 'surfaces'), join(root, 'surfaces'), { recursive: true, filter: f => !/\.(py|json)$/.test(f) })
    // three.js comes as two modules. Every scene needs it before its own script runs, so it goes in front of the
    // drawing parts as one plain script (window.THREE).
    const three = join(dirname(require.resolve('three')), '..', 'build')
    const names = (list: string) => list.replace(/(\S+) as (\S+)/g, '$1: $2')
    const core = readFileSync(join(three, 'three.core.js'), 'utf8').replace(/^export \{([^}]*)\};$/gm, (_, l: string) => `return {${names(l)}};`)
    const main = readFileSync(join(three, 'three.module.js'), 'utf8')
      .replace(/^export \{[^}]*\} from .*$/gm, '')
      .replace(/^import \{([^}]*)\} from .*$/gm, (_, l: string) => `const {${names(l)}} = core;`)
      .replace(/^export \{([^}]*)\};$/gm, (_, l: string) => `return {${names(l)}};`)
    const parts = readFileSync(join(KIT_DIR, 'lib', '3d.js'), 'utf8')
    writeFileSync(join(root, 'lib', '3d.js'), `window.THREE = (function () {\nconst core = (function () {\n${core}\n})();\nreturn { ...core, ...(function () {\n${main}\n})() };\n})();\n${parts}`)
  }

  // When each word is said, in the seconds of its own scene.
  const table = Object.fromEntries(scenes.map(s => [s.id, { length: t(s.end - s.start), words: s.words.map(w => ({ s: w.text, t: t(Math.max(0, w.start - s.start)), e: t(w.end - s.start) })) }]))
  writeFileSync(join(root, 'lib', 'words.js'), `window.YAP_WORDS = ${JSON.stringify(table)}\n`)

  // The real things and the person's own files, by their id, for Kit.real().
  writeFileSync(join(root, 'lib', 'real-assets.js'), `window.REAL = ${JSON.stringify(Object.fromEntries((input.reals ?? []).map(r => [r.id, r]))).replace(/</g, '\\u003c')}\n`)

  if (!existsSync(join(root, 'lib', 'set.js'))) writeFileSync(join(root, 'lib', 'set.js'), 'window.Set_ = window.Set_ || {}\n')

  const seconds = Math.round(cut.seconds * FPS) / FPS
  const look = CAPTION
  // The picture runs on behind the words, down to the lower edge, so what counts is the picture and not its ground: white words with
  // a shadow of their own. Only pencil is drawn on light paper, and there they are dark.
  const onLight = plan.style === 'sketch' && luminance(plan.look.ground) > 0.4
  const chunks = captionChunks(cut.words, { language: input.language, upper: look.upper, end: seconds })
  const { ground, ink, accent, second } = plan.look

  writeFileSync(join(root, 'hyperframes.json'), JSON.stringify({ paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' }, media: { autoProxy: false } }, null, 2))
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'yapperboard-video', private: true, type: 'module' }, null, 2))
  writeFileSync(
    join(root, 'index.html'),
    `<!doctype html>
<html lang="${input.language}" data-resolution="portrait">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1080, height=1920" />
    <script src="lib/gsap.min.js"></script>
    <script src="lib/captions.js"></script>
    <script src="lib/words.js"></script>
    <script src="lib/kit.js"></script>
    <script src="lib/real-assets.js"></script>${existsSync(join(root, 'lib', `${plan.style}.js`)) ? `
    <script src="lib/${plan.style}.js"></script>` : ''}${plan.style === 'cartoon' || plan.style === 'sketch' ? `
    <script src="lib/real.js"></script>` : ''}
    <script src="lib/set.js"></script>
    <style>
      @font-face { font-family: "Montserrat"; src: url("fonts/Montserrat.ttf"); font-weight: 100 900; }
      :root { --ground: ${ground}; --ink: ${ink}; --accent: ${accent}; --second: ${second}; }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 1080px; height: 1920px; overflow: hidden; background: ${ground}; }
      #root { position: relative; width: 1080px; height: 1920px; overflow: hidden; background: ${ground}; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${seconds}" data-width="1080" data-height="1920" data-fps="${FPS}">
${scenes
  .map(
    (s, k) =>
      `      <div id="${s.id}" data-composition-id="${s.id}" data-composition-src="compositions/${s.id}.html" data-start="${sceneTimes(s).start}" data-duration="${sceneTimes(s).length}" data-track-index="1" data-track-kind="graphics" data-width="1080" data-height="1920" style="z-index:${k + 1}"></div>`,
  )
  .join('\n')}
      <div id="captions" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="${seconds}" data-track-index="3" data-track-kind="captions" data-width="1080" data-height="1920" data-layout-allow-overlap style="z-index:90"></div>
    </div>
    <script>
      window.__timelines = window.__timelines || {}
      window.__timelines["main"] = gsap.timeline({ paused: true })
    </script>
  </body>
</html>
`,
  )
  writeFileSync(
    join(root, 'compositions', 'captions.html'),
    `<template>
  <style>
    #root { position: absolute; inset: 0; }
  </style>
  <div id="root" data-composition-id="captions" data-width="1080" data-height="1920"><div id="cap-layer" data-layout-ignore style="position:absolute;inset:0"></div></div>
  <script>
    document.fonts.load('800 100px "Montserrat"').finally(function () {
      window.__timelines["captions"] = YapCaptions.build(document.getElementById("cap-layer"), ${JSON.stringify({ font: look.font, weight: look.weight, ascent: look.ascent, y: look.y, dark: onLight, rtl: isRtl(input.language), tall: /^(hi|ur|ar|fa|ps|sd|ug|mr|ne|sa|bn|as|gu|pa|ta|te|kn|ml|si|th|lo|km|my|bo)\b/.test(input.language), chunks })})
    })
  </script>
</template>
`,
  )
  for (const s of scenes) {
    const file = join(root, 'compositions', `${s.id}.html`)
    if (!existsSync(file)) writeFileSync(file, sceneShell(s, plan))
  }
  return root
}

/** 0 black, 1 white. */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(k => {
    const c = parseInt(hex.slice(k, k + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const t = (n: number) => Number(n.toFixed(4))

/**
 * When a scene is on. Rounded down on both sides, so that a scene is there before the first picture that belongs to it and stays
 * until the next one is: with plain rounding there was sometimes one empty picture between two scenes.
 */
export function sceneTimes(s: { start: number; end: number }): { start: number; length: number } {
  const down = (n: number) => Math.floor(n * 1e4 + 1e-3)
  return { start: down(s.start) / 1e4, length: (down(s.end) - down(s.start)) / 1e4 }
}

/** An empty scene that already follows every rule of the renderer. Claude fills it in. */
export function sceneShell(s: TimedScene, plan: Plan): string {
  return `<template>
  <style>
    #root { position: absolute; inset: 0; overflow: hidden; background: ${plan.look.ground}; }
  </style>
  <div id="root" data-composition-id="${s.id}" data-width="1080" data-height="1920">
  </div>
  <script>
    (function () {
      const tl = gsap.timeline({ paused: true })
      window.__timelines["${s.id}"] = tl
    })()
  </script>
</template>
`
}

/** A scene made of one clip or photo that fills the frame, moving very slowly. */
export function mediaScene(s: TimedScene, m: { file: string; kind: 'image' | 'video'; from: number; still?: boolean }, k: number, ground: string): string {
  const d = t(s.end - s.start)
  // Push in on one, pull out on the next, so two shots in a row never move the same way.
  const [a, b] = k % 2 ? [1.06, 1.0] : [1.0, 1.06]
  const media =
    m.kind === 'video'
      ? `<video id="${s.id}-clip" class="clip" src="assets/${m.file}" muted playsinline data-start="0" data-duration="${d}" data-media-start="${t(m.from)}" data-track-index="0"></video>`
      : `<img id="${s.id}-clip" class="clip" src="assets/${m.file}" data-start="0" data-duration="${d}" data-track-index="0" />`
  return `<template>
  <style>
    #root { position: absolute; inset: 0; overflow: hidden; background: ${ground}; }
    #${s.id}-move { position: absolute; inset: 0; }
    #${s.id}-clip { position: absolute; left: 0; top: 0; width: 1080px; height: 1920px; object-fit: cover; }
  </style>
  <div id="root" data-composition-id="${s.id}" data-width="1080" data-height="1920">
    <div id="${s.id}-move">${media}</div>
  </div>
  <script>
    (function () {
      const tl = gsap.timeline({ paused: true })
      tl.fromTo("#${s.id}-move", { scale: ${a} }, { scale: ${b}, duration: ${d}, ease: "none" }, 0)
      window.__timelines["${s.id}"] = tl
    })()
  </script>
</template>
`
}

export function readScene(root: string, id: string): string {
  return readFileSync(join(root, 'compositions', `${id}.html`), 'utf8')
}

export const styleGuideFile = (style: Style): string => join(KIT_DIR, 'styles', `${style}.md`)
