// The film as files: one stage for the whole video, written in acts. An act is a piece of plain code; all acts together with the words
// become compositions/film.html, which the renderer draws. The film is put together again after every change.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { KIT_DIR } from '../../config.ts'
import { isRtl } from '../captions.ts'
import type { Cut, CutWord } from '../cut.ts'
import { isPacked } from '../listen.ts'
import type { Plan } from '../plan.ts'
import { FPS, luminance } from '../project.ts'
import type { Real } from '../real/types.ts'
import { getIcon, searchIcons } from './icons.ts'

/** The code of the film, in the order it runs. All of it is drawing: nothing here reaches the computer or the internet. */
const LIBS = ['gsap.min.js', 'words.js', 'real-assets.js', 'icons.js', 'kit.js', 'page.js', 'board.js']
/** On paper there are no icons: people and things are drawn from shapes, by our own 2D library (explainer.js, things.js). */
const PAPER = ['gsap.min.js', 'words.js', 'real-assets.js', 'kit.js', 'page.js', 'explainer.js', 'things.js', 'board.js']
/** The paper itself: the light in the middle, and the edge. */
const SHEET: [string, string] = ['#fbfaf7', '#e8e5de']
export const MOST_ACTS = 12

export interface Act { n: number; from: number; to: number }
interface ActFile { acts: Act[]; lines: string[]; clips: Clip[] }
export interface Clip { id: string; file: string; at: number; until: number; from: number }

const require = createRequire(import.meta.url)
const book = (root: string) => join(root, 'acts', 'acts.json')
const actFile = (root: string, n: number) => join(root, 'acts', `act${n}.js`)
export const readBook = (root: string): ActFile => (existsSync(book(root)) ? (JSON.parse(readFileSync(book(root), 'utf8')) as ActFile) : { acts: [], lines: [], clips: [] })
const saveBook = (root: string, b: ActFile) => writeFileSync(book(root), JSON.stringify(b, null, 1))
export const readAct = (root: string, n: number): string | null => (existsSync(actFile(root, n)) ? readFileSync(actFile(root, n), 'utf8') : null)

/** All acts as text. */
export const readActs = (root: string): string => readBook(root).acts.map(a => readAct(root, a.n) ?? '').join('\n')

const mix = (a: string, b: string, p: number): string => `#${[1, 3, 5].map(k => Math.round(parseInt(a.slice(k, k + 2), 16) * (1 - p) + parseInt(b.slice(k, k + 2), 16) * p).toString(16).padStart(2, '0')).join('')}`

/** The light in the middle and the dark at the edge, made from one colour. White words have to stand out on both. */
export function grounds(colour: string): [string, string] {
  let mid = colour
  for (let k = 0; k < 20 && luminance(mid) > 0.2; k++) mid = mix(mid, '#000000', 0.1)
  for (let k = 0; k < 20 && luminance(mid) < 0.03; k++) mid = mix(mid, '#ffffff', 0.06)
  let lit = mix(mid, '#ffffff', 0.1)
  if (luminance(lit) > 0.26) lit = mid
  return [lit, mix(mid, '#000000', 0.5)]
}

export function writeFilm(o: { dir: string; plan: Plan; cut: Cut; language: string; reals: Real[]; /** Light paper with people and things drawn in 2D. Without it: the coloured board with 3D icons of the prepared first video. */ paper?: boolean }): string {
  const root = join(o.dir, 'video')
  for (const d of ['compositions', 'lib', 'assets', 'fonts', 'acts']) mkdirSync(join(root, d), { recursive: true })
  for (const f of ['kit.js', 'page.js', 'board.js']) cpSync(join(KIT_DIR, 'lib', f), join(root, 'lib', f))
  cpSync(join(KIT_DIR, 'stage', 'fonts'), join(root, 'fonts'), { recursive: true })
  cpSync(join(dirname(require.resolve('gsap')), 'gsap.min.js'), join(root, 'lib', 'gsap.min.js'))
  const seconds = Math.round(o.cut.seconds * FPS) / FPS
  const t = (n: number) => Number(n.toFixed(3))
  const words = { film: { length: seconds, words: o.cut.words.map(w => ({ s: w.text, t: t(w.start), e: t(w.end) })), rtl: isRtl(o.language), packed: isPacked(o.language) } }
  writeFileSync(join(root, 'lib', 'words.js'), `window.YAP_WORDS = ${JSON.stringify(words)}\n`)
  writeFileSync(join(root, 'lib', 'real-assets.js'), realAssets(o.reals))
  if (o.paper) {
    for (const f of ['explainer.js', 'things.js', 'explainer']) cpSync(join(KIT_DIR, 'lib', f), join(root, 'lib', f), { recursive: true })
    cpSync(join(KIT_DIR, 'fonts'), join(root, 'fonts'), { recursive: true })
  } else if (!existsSync(join(root, 'lib', 'icons.js'))) writeFileSync(join(root, 'lib', 'icons.js'), 'window.ICONS = {}\n')
  writeFileSync(join(root, 'hyperframes.json'), JSON.stringify({ paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' }, media: { autoProxy: false } }, null, 2))
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'yapperboard-video', private: true, type: 'module' }, null, 2))
  const ground = o.paper ? SHEET : grounds(o.plan.look.ground)
  const deep = ground[1]
  writeFileSync(
    join(root, 'index.html'),
    `<!doctype html>
<html lang="${o.language}" data-resolution="portrait">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1080, height=1920" />
${(o.paper ? PAPER : LIBS).map(f => `    <script src="lib/${f}"></script>`).join('\n')}
    <style>
      @font-face { font-family: "Instrument Sans"; src: url("fonts/InstrumentSans.ttf"); font-weight: 400 700; }
      @font-face { font-family: "Instrument Serif"; src: url("fonts/InstrumentSerif-Italic.ttf"); font-style: italic; }
${o.paper ? `      @font-face { font-family: "Montserrat"; src: url("fonts/Montserrat.ttf"); font-weight: 100 900; }
      :root { --ground: #f3f0ea; --ink: #262a38; --accent: ${onPaper(o.plan.look.accent)}; --second: #e07a4b; }
` : ''}      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 1080px; height: 1920px; overflow: hidden; background: ${deep}; }
      #root { position: relative; width: 1080px; height: 1920px; overflow: hidden; background: ${deep}; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${seconds}" data-width="1080" data-height="1920" data-fps="${FPS}">
      <div id="film" data-composition-id="film" data-composition-src="compositions/film.html" data-start="0" data-duration="${seconds}" data-track-index="1" data-track-kind="graphics" data-width="1080" data-height="1920"></div>
    </div>
    <script>
      window.__timelines = window.__timelines || {}
      window.__timelines["main"] = gsap.timeline({ paused: true })
    </script>
  </body>
</html>
`,
  )
  writeFileSync(join(root, 'acts', 'stage.json'), JSON.stringify({ seconds, ground, ...(o.paper ? { paper: { accent: onPaper(o.plan.look.accent) } } : {}) }))
  buildFilm(root)
  return root
}

const realAssets = (reals: Real[]) => `window.REAL = ${JSON.stringify(Object.fromEntries(reals.map(r => [r.id, r]))).replace(/</g, '\\u003c')}\n`
/** After something was fetched on top. */
export const saveReals = (root: string, reals: Real[]): void => writeFileSync(join(root, 'lib', 'real-assets.js'), realAssets(reals))

export const stageOf = (root: string) => JSON.parse(readFileSync(join(root, 'acts', 'stage.json'), 'utf8')) as { seconds: number; ground: [string, string]; /** Made on light paper: the one strong colour, for the key words. */ paper?: { accent: string } }

/** Puts acts and words together into the one file the renderer draws. */
export function buildFilm(root: string): void {
  const { seconds, ground, paper } = stageOf(root)
  const { acts, lines, clips } = readBook(root)
  const code = acts.map(a => `      // act ${a.n}\n      ;(function () {\n${readAct(root, a.n) ?? ''}\n      })()`).join('\n')
  // The renderer finds clips by reading the page, so each has its line here. B.clip takes it to its place.
  const media = clips.map(c => `<video id="${c.id}" class="clip" src="${c.file}" muted playsinline data-start="${c.at}" data-duration="${Number((c.until - c.at).toFixed(3))}" data-media-start="${c.from}" data-track-index="0"></video>`).join('')
  writeFileSync(
    join(root, 'compositions', 'film.html'),
    `<template>
  <style>#root { position: absolute; inset: 0; overflow: hidden; }</style>
  <div id="root" data-composition-id="film" data-width="1080" data-height="1920">${media}<div id="film-art"></div></div>
  <script>
    ;(function (make) {
      const letters = ['600 80px "Instrument Sans"', 'italic 400 90px "Instrument Serif"']
      // Tags are as wide as their words, so the letters have to be there before the film is built.
      if (letters.every(f => document.fonts.check(f))) make()
      else Promise.all(letters.map(f => document.fonts.load(f))).finally(make)
    })(function () {
      const tl = gsap.timeline({ paused: true })
      const B = Board.stage(tl, "film-art", { length: ${seconds}, ground: ${JSON.stringify(ground)}${paper ? `, paper: true, accent: ${JSON.stringify(paper.accent)}` : ''} })
      const T = B.things
${paper ? '' : `      const E = name => { if (!ICONS[name]) throw new Error('There is no icon "' + name + '". Look for one with find_icons.'); return ICONS[name] }\n`}      const R = id => { if (!REAL[id]) throw new Error('Nothing real is called "' + id + '". There is: ' + Object.keys(REAL).join(', ')); return REAL[id] }
      const L = id => R(id).states[0].file
      const P = (id, n, text, nth) => Page.spot(R(id), n, text, nth)
${code}
${lines.length ? `      B.tell(${JSON.stringify(lines)})\n` : ''}      B.play()
      window.__timelines["film"] = tl
    })
  </script>
</template>
`,
  )
}

const bare = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')

/** The words on screen are what is said, all of it, in order. Null when they fit, otherwise what is wrong. */
export function linesProblem(lines: string[], said: CutWord[] | { text: string }[]): string | null {
  let n = 0
  for (const line of lines) {
    if ((line.match(/\*/g)?.length ?? 0) % 2) return `"${line}" has a star without a partner. Strong words stand between two stars.`
    for (const raw of line.trim().split(/\s+/)) {
      const word = raw.replace(/\*/g, '')
      if (!bare(word) && !said[n]) continue
      if (!said[n]) return `"${line}" goes on after the voice has ended.`
      if (bare(word) !== bare(said[n]!.text)) return `In "${line}" stands "${word}", but the voice says "${said[n]!.text}" there. Every word once, in order.`
      n++
    }
  }
  if (n < said.length) return `The voice goes on after the last line: "${said.slice(n, n + 8).map(w => w.text).join(' ')} …". All words need a line.`
  return null
}

export function saveLines(root: string, lines: string[]): void {
  saveBook(root, { ...readBook(root), lines })
  buildFilm(root)
}

export function saveAct(root: string, act: Act, js: string): void {
  writeFileSync(actFile(root, act.n), js)
  const b = readBook(root)
  saveBook(root, { ...b, acts: [...b.acts.filter(a => a.n !== act.n), act].sort((x, y) => x.n - y.n) })
  buildFilm(root)
}

/** Which clips the film plays, and when. Known only after it has run once. */
export function saveClips(root: string, clips: Clip[]): boolean {
  const b = readBook(root)
  const good = clips.filter(c => /^clip-[\w-]+$/.test(c.id) && /^assets\/[\w./-]+$/.test(c.file) && !c.file.includes('..') && c.until > c.at).map(c => ({ ...c, at: Number(c.at.toFixed(3)), until: Number(c.until.toFixed(3)) }))
  if (JSON.stringify(good) === JSON.stringify(b.clips)) return false
  saveBook(root, { ...b, clips: good })
  buildFilm(root)
  return true
}

/** Gets every icon the acts ask for. Names are taken from the text: E("cookie"), and also ["ring", "wedding"].map(E). */
export async function fetchIcons(root: string, signal?: AbortSignal): Promise<void> {
  if (stageOf(root).paper) return
  const file = join(root, 'lib', 'icons.js')
  const have = JSON.parse(readFileSync(file, 'utf8').replace(/^window\.ICONS = /, '')) as Record<string, string>
  const code = readdirSync(join(root, 'acts')).filter(f => /^act\d+\.js$/.test(f)).map(f => readFileSync(join(root, 'acts', f), 'utf8')).join('\n')
  const asked = new Set([...code.matchAll(/["'`]([a-z0-9][a-z0-9-]{1,60})["'`]/g)].map(m => m[1]!))
  const want = [...asked].filter(n => !have[n] && searchIcons(n.replaceAll('-', ' '), 40).some(i => i.name === n))
  await Promise.all(want.map(async n => {
    try {
      have[n] = await getIcon(n, root, signal)
    } catch (err) {
      signal?.throwIfAborted()
      console.error(`No icon ${n}: ${(err as Error).message}`)
    }
  }))
  if (want.length) writeFileSync(file, `window.ICONS = ${JSON.stringify(have)}\n`)
}

/** A key word in this colour is easy to read on light paper. Pale colours become the house blue. */
const onPaper = (colour: string): string => (luminance(colour) > 0.22 || luminance(colour) < 0.03 ? '#1f6fe5' : colour)

/** "Line 214" of the film as a place in one of the acts: that is what can be edited. */
export function inActs(root: string, message: string): string {
  const line = Number(/ Line (\d+):/.exec(message)?.[1])
  if (!line) return message
  const rows = readFileSync(join(root, 'compositions', 'film.html'), 'utf8').split('\n').slice(0, line)
  const at = rows.findLastIndex(r => /^ {6}\/\/ act \d+$/.test(r))
  if (at < 0) return message
  return message.replace(/ Line \d+:/, ` Act ${/\d+/.exec(rows[at]!)![0]}, line ${line - at - 2}:`)
}
