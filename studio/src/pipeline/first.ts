// Somebody's first video. Everybody reads the same short story, so its film is prepared (kit/first, docs/first-video.md), and here it is only
// fitted to the voice: the words that were heard are lined up with the story, the acts hang on them, and the music comes in with the word that
// says so. No model is asked and nothing is fetched, so it works before anybody has signed in to anything, and it takes about a minute.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus, totalmem } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { chosenBrain } from '../brain.ts'
import { KIT_DIR } from '../config.ts'
import { ffmpeg } from '../exec.ts'
import { STEP_AT, readJsonFile } from '../runner.ts'
import { setup } from '../setup.ts'
import type { SceneState, Video, Word } from '../types.ts'
import { envelope, quantile, readWav, HOP } from './audio.ts'
import { claudeSignedIn, findClaude } from './claude.ts'
import { codexAccount } from './codex.ts'
import { planCut, renderCut, type Cut, type CutWord } from './cut.ts'
import { hasKey } from './deepseek.ts'
import { SPEED, checkVideo, fasterVoice, poster, renderVideo } from './finish.ts'
import type { Made, MakeInput } from './index.ts'
import { listen, type Heard } from './listen.ts'
import { measure, mixFilm, type Laid, type MusicChoice } from './mix.ts'
import { keepOwnVoice } from './own-voice.ts'
import type { Pace } from './own-cut.ts'
import type { OwnFile, Plan } from './plan.ts'
import { FPS } from './project.ts'
import type { Role } from './sound/rules.ts'
import { RATE, db, readStereo, writeStereo } from './sound/samples.ts'
import { saveAct, saveClips, writeFilm, type Clip } from './stage/film.ts'
import { getIcon } from './stage/icons.ts'

const FOLDER = join(KIT_DIR, 'first')

/** When something happens: at a word of the story, by its number, at its beginning, its end or some way through it, and so many seconds later. */
export interface Moment { word: number; edge?: 'end'; part?: number; plus?: number }
interface PreparedSound { file: string; role: Role; at: Moment; until?: Moment; level: number; side?: number; what: string; from: string; licence: string }
interface PreparedFilm {
  title: string
  ground: string
  story: string[]
  scenes: { id: string; from: number; to: number; picture: number | null }[]
  icons: string[]
  pictures: { file: string; focus: number }[]
  /** `drums`: where in the file the drums come in. That moment lies on the word "music". `loop`: a piece of the quiet beginning that can go round. */
  music: { file: string; title: string; author: string; licence: string; source: string; drums: number; beat: number; loop: [number, number]; rate: number; bands: string }
  sounds: PreparedSound[]
}
let film_: PreparedFilm | undefined
export const preparedFilm = (): PreparedFilm => (film_ ??= JSON.parse(readFileSync(join(FOLDER, 'film.json'), 'utf8')) as PreparedFilm)

/** The word that brings the music. */
const MUSIC = 27

/** What somebody reads when it wasn't the story, and there is nobody who could make another film of it. */
export const FIRST_WORDS = 'Read the story once more, just as it is on the screen.'
/** So much of the story has to be heard, in order. */
export const ENOUGH = 0.6

// ---------------------------------------------------------------- the words that were heard, and the story

const bare = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')

/** How much two words are the same, 0 to 1: letters that are wrong, missing or too many count against it. */
export function alike(a: string, b: string): number {
  if (a === b) return a ? 1 : 0
  let row = Array.from({ length: b.length + 1 }, (_, k) => k)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)))
    row = next
  }
  return 1 - row[b.length]! / Math.max(a.length, b.length, 1)
}

export interface LinedUp {
  /** How much of the story was said, in its order, 0 to 1. */
  share: number
  /** For every word of the story the words that were heard for it, or null when it was skipped. */
  places: (number[] | null)[]
}

/** One word that was heard as two, or two as one: both together have to be more like it than either of them alone. */
const joined = (one: string, x: string, y: string): boolean => alike(one, x + y) >= 0.75 && alike(one, x + y) > Math.max(alike(one, x), alike(one, y))

/** The same word, more or less: "camra", "wright", "they're". */
const SAME = 0.55
const COST = { skipped: 0.9, open: 0.7, more: 0.12, torn: 0.3 }
/** A full stop after a word of the story. */
const ends = (s: string | undefined) => /[.!?]$/.test(s ?? '.')
const [HIT, GAP, MORE] = [0, 1, 2]

/**
 * Finds the story in what was heard, as a whole, so that no single mistake breaks it: a word Whisper misheard keeps its place, a word somebody
 * left out leaves a gap, and what was said too much (an um, a false start, the first try of a sentence that is said again) belongs to no word.
 * Three sentences begin with "They", so whoever skips one of them has to be believed that it was the whole sentence: a gap that begins or ends
 * inside a sentence tears it and costs a little more, and the "They" that was said stays with the words it was said with.
 */
export function lineUp(story: string[], heard: string[]): LinedUp {
  const a = story.map(bare)
  const b = heard.map(bare)
  const [n, m] = [a.length, b.length]
  // best[s][i][j]: the best way to have read i words of the story after j heard ones, when the last thing was a word that was found (HIT), one
  // that was left out (GAP), or one that is too much (MORE). way: how it came there: what was before that, and by how many words of both.
  const best = [HIT, GAP, MORE].map(() => Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(-Infinity)))
  const way = [HIT, GAP, MORE].map(() => Array.from({ length: n + 1 }, () => new Array<[was: number, i: number, j: number] | undefined>(m + 1)))
  const worth = (x: string, y: string): number => {
    const s = alike(x, y)
    return s === 1 ? 3 : s >= SAME ? 1.4 + s : s >= 0.34 ? 0.5 : -0.5
  }
  // What comes before the story costs nothing, and what comes after it doesn't either.
  for (let j = 0; j <= m; j++) best[HIT]![0]![j] = 0
  for (let i = 1; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const from = (to: number, di: number, dj: number, more: (was: number) => number) => {
        for (const was of [HIT, GAP, MORE]) {
          const value = best[was]![i - di]![j - dj]! + more(was)
          if (value > best[to]![i]![j]! + 1e-9) (best[to]![i]![j] = value), (way[to]![i]![j] = [was, di, dj])
        }
      }
      const torn = (k: number) => (ends(story[k - 1]) ? 0 : COST.torn)
      // Later is a little better: whoever says a sentence twice means the second one.
      const found = (gain: number, k: number) => (was: number) => gain + j * 1e-4 - (was === GAP ? torn(k) : 0)
      from(GAP, 1, 0, was => -COST.skipped - (was === GAP ? 0 : torn(i - 1)))
      if (j > 0) from(HIT, 1, 1, found(worth(a[i - 1]!, b[j - 1]!), i - 1))
      if (j > 1 && joined(a[i - 1]!, b[j - 2]!, b[j - 1]!)) from(HIT, 1, 2, found(2.6, i - 1))
      if (j > 0 && i > 1 && joined(b[j - 1]!, a[i - 2]!, a[i - 1]!)) from(HIT, 2, 1, found(4.6, i - 2))
      if (j > 0) from(MORE, 0, 1, was => -(was === MORE ? COST.more : COST.open))
    }
  }
  const places: (number[] | null)[] = a.map(() => null)
  let [was, i, j] = [HIT, n, 0]
  for (const s of [HIT, GAP, MORE]) best[s]![n]!.forEach((v, k) => v > best[was]![n]![j]! && ([was, j] = [s, k]))
  while (i > 0) {
    const step = way[was]![i]![j]
    if (!step) break
    const [before, di, dj] = step
    if (was === HIT) for (let k = 0; k < di; k++) places[i - di + k] = Array.from({ length: dj }, (_, x) => j - dj + x)
    ;[was, i, j] = [before, i - di, j - dj]
  }
  const right = places.filter((p, k) => p && (p.length > 1 || alike(a[k]!, b[p[0]!]!) >= SAME || shares(places, k))).length
  return { share: right / n, places }
}
const shares = (places: (number[] | null)[], k: number): boolean => {
  const mine = places[k]![0]
  return places[k - 1]?.[0] === mine || places[k + 1]?.[0] === mine
}

const stops = (s: string) => /[.,!?]$/.exec(s)?.[0] ?? ''

/** What stays of the recording: only the story, each sentence once, written the way it stands on the phone. */
export function pickStory(story: string[], words: Word[]): { keep: [number, number][]; words: Word[]; pace: Pace } {
  const { places } = lineUp(story, words.map(w => w.text))
  const out = words.map(w => ({ ...w }))
  const kept = new Set<number>()
  places.forEach((p, k) => {
    if (!p) return
    for (const n of p) kept.add(n)
    // One word for two of the story, or two for one: how it is written doesn't matter for the cut, only the full stop after it, which makes the pause.
    const last = out[p[p.length - 1]!]!
    if (p.length === 1 && !shares(places, k)) last.text = story[k]!
    else last.text = last.text.replace(/[.,!?]+$/, '') + stops(story[k]!)
  })
  const keep: [number, number][] = []
  for (const n of [...kept].sort((x, y) => x - y)) {
    const before = keep[keep.length - 1]
    if (before && n === before[1] + 1) before[1] = n
    else keep.push([n, n])
  }
  return { keep, words: out, pace: 'tight' }
}

/** A word of the story with its time in the film. `quiet`: nobody said it, so it is not shown, but what hangs on it still happens. */
export interface StoryWord { s: string; t: number; e: number; quiet?: 1 }

/** The whole story with a time for each of its words, whatever was heard. */
export function timeStory(story: string[], words: { text: string; start: number; end: number }[]): StoryWord[] {
  const { places } = lineUp(story, words.map(w => w.text))
  const out: StoryWord[] = story.map(s => ({ s, t: NaN, e: NaN }))
  places.forEach((p, k) => {
    if (!p) return
    const [from, to] = [words[p[0]!]!.start, words[p[p.length - 1]!]!.end]
    // Two words of the story in one that was heard share its time.
    const [first, second] = [places[k + 1]?.[0] === p[0], places[k - 1]?.[0] === p[0]]
    out[k]!.t = second ? (from + to) / 2 : from
    out[k]!.e = first ? (from + to) / 2 : to
  })
  for (let k = 0; k < out.length; k++) {
    if (!Number.isNaN(out[k]!.t)) continue
    let to = k
    while (to < out.length && Number.isNaN(out[to]!.t)) to++
    const a = k ? out[k - 1]!.e : Math.max(0, (out[to]?.t ?? 0) - 0.2 * (to - k))
    const b = out[to]?.t ?? a + 0.25 * (to - k)
    for (let n = k; n < to; n++) {
      out[n]!.t = a + ((b - a) * (n - k)) / (to - k)
      out[n]!.e = a + ((b - a) * (n + 1 - k)) / (to - k)
      out[n]!.quiet = 1
    }
  }
  // Even when words are missing, what happens in the film happens one after the other.
  for (let k = 1; k < out.length; k++) {
    const w = out[k]!
    if (w.t < out[k - 1]!.t + 0.04) w.t = out[k - 1]!.t + 0.04
    if (w.e < w.t + 0.04) w.e = w.t + 0.04
  }
  return out.map(w => ({ ...w, t: near(w.t), e: near(w.e) }))
}

export function when(m: Moment, words: StoryWord[]): number {
  const { t, e } = words[m.word]!
  return Math.max(0, t + (e - t) * (m.edge === 'end' ? 1 : (m.part ?? 0)) + (m.plus ?? 0))
}

// ---------------------------------------------------------------- what has to be there first

/** The two parts this film needs may still be on their way. Then it waits for them and says how far they are. */
export async function waitForParts(o: Pick<MakeInput, 'signal' | 'update'>, look = setup, every = 700): Promise<void> {
  for (;;) {
    o.signal.throwIfAborted()
    const s = look()
    const parts = s.parts.filter(p => p.id === 'hear' || p.id === 'draw')
    // When nobody has pressed Download, whoever needs a part gets it at that moment, as it always was.
    if (!s.asked || parts.every(p => p.done)) return
    const share = parts.reduce((sum, p) => sum + p.share * p.bytes, 0) / parts.reduce((sum, p) => sum + p.bytes, 1)
    o.update({ message: parts.some(p => p.problem) ? 'Your Mac can’t finish getting ready. Is it online?' : `Your Mac is still getting ready, ${Math.floor(share * 100)}%` })
    await pause(every, undefined, { signal: o.signal })
  }
}

/** Whether somebody could make another film of it. */
export async function canThink(): Promise<boolean> {
  const { id } = chosenBrain()
  if (id === 'deepseek') return hasKey() && !!findClaude()
  if (id === 'astra') return (await codexAccount().catch(() => null))?.signedIn ?? false
  return claudeSignedIn()
}

// ---------------------------------------------------------------- the film

/** A picture as the acts know it. `still` is the first moment of a clip and `end` its last one. */
interface Picture { file: string; w: number; h: number; focus?: number; own?: true; still?: string; end?: string; clip?: true }

/** One, two or three of their own. Whoever added one sees it three times, whoever added two sees the first one again at the end. */
export const threeOf = <T>(own: T[], ours: T[]): T[] => (own.length ? [own[0]!, own[1] ?? own[0]!, own[2] ?? own[0]!] : ours)

const SCREEN = 9 / 16
/**
 * Which of theirs opens as big as the screen, which one lies on the stage as a print, and which one is the last on the phone. The tallest one opens
 * first, because it fills the screen by itself. The widest one is the print, which shows it whole.
 */
export function inOrder<T extends { width: number; height: number }>(own: T[]): T[] {
  const off = (f: T) => Math.abs(Math.log(f.width / f.height / SCREEN))
  const [first, second, third] = [...own].sort((a, b) => off(a) - off(b))
  return third ? [first!, third, second!] : second ? [first!, second] : own
}

/** Their photos and clips, with the first and last moment of a clip and a small picture for the phone. */
async function preparePictures(o: { dir: string; root: string; stills: string; own: OwnFile[]; signal: AbortSignal }): Promise<{ pictures: Picture[]; stills: string[] }> {
  const { dir, root, signal } = o
  const made = await Promise.all(inOrder(o.own.slice(0, 3)).map(async (f, k): Promise<{ p: Picture; still: string }> => {
    const base = `own${k + 1}`
    const here = (name: string) => join(root, 'assets', 'first', name)
    const clip = f.kind === 'video'
    if (clip) {
      await ffmpeg(['-i', join(dir, f.name), '-frames:v', '1', '-q:v', '2', here(`${base}-still.jpg`)], { signal })
      // One that is over too soon stays on its last picture.
      await ffmpeg(['-sseof', '-0.5', '-i', join(dir, f.name), '-update', '1', '-q:v', '2', here(`${base}-end.jpg`)], { signal })
    }
    const small = join(o.stills, `${base}.jpg`)
    await ffmpeg(['-i', clip ? here(`${base}-still.jpg`) : join(dir, f.name), '-frames:v', '1', '-vf', 'scale=270:480:force_original_aspect_ratio=increase,crop=270:480', '-q:v', '4', small], { signal })
    cpSync(join(dir, f.name), join(root, 'assets', f.name))
    return { p: { file: `assets/${f.name}`, w: f.width, h: f.height, own: true, ...(clip ? { still: `assets/first/${base}-still.jpg`, end: `assets/first/${base}-end.jpg`, clip: true } : {}) }, still: small }
  }))
  const ours = preparedFilm().pictures.map((p): Picture => ({ file: `assets/first/${p.file}`, w: 1080, h: 1920, focus: p.focus }))
  return { pictures: threeOf(made.map(m => m.p), ours), stills: made.length ? threeOf(made.map(m => m.still), []) : [] }
}

/** How loud the voice is, fifty times a second, 0 to 99: that is what the bars in the film show. */
export function loudness50(file: string, seconds: number): number[] {
  const env = envelope(readWav(file))
  const loud = quantile(env, 0.97)
  return Array.from({ length: Math.ceil(seconds * 50) }, (_, k) => {
    const at = Math.round((k / 50) / HOP)
    const now = Math.max(env[at] ?? -100, env[at + 1] ?? -100)
    // 34 dB from silence to the loudest syllable, and the loud ones stand out.
    return Math.round(99 * Math.max(0, Math.min(1, (now - loud + 34) / 36)) ** 1.6)
  })
}

/** When their own clips play. The renderer has to know it before it starts, so it is worked out here from the same words as in the acts. */
export function clipTimes(pictures: Picture[], words: StoryWord[], own: OwnFile[], seconds: number): Clip[] {
  const at = (k: number) => Math.max(0, words[k]!.t - 0.05)
  const spans = [['a', at(20), at(35) + 0.9], ['b', at(28) - 0.35, at(37) + 0.6], ['c', at(36) - 0.05, seconds]] as const
  return pictures.flatMap((p, k): Clip[] => {
    if (!p.clip) return []
    const [name, from, until] = spans[k]!
    const long = own.find(f => p.file === `assets/${f.name}`)?.seconds ?? 0
    // The same clip goes on where it was, as long as there is something left of it. Under it lies its last picture, for one that is too short.
    const before = pictures.slice(0, k).filter(x => x.file === p.file).length ? from - spans[0][1] : 0
    const start = before + (until - from) < long ? before : 0
    return [{ id: `clip-first-${name}`, file: p.file, at: from, until: Math.min(until, from + Math.max(0.2, long - start)), from: Number(start.toFixed(3)) }]
  })
}

/** Writes the project the renderer draws. */
export async function writeFirst(o: { dir: string; stillsDir: string; cut: Cut; words: StoryWord[]; voice: string; own: OwnFile[]; signal: AbortSignal }): Promise<{ root: string; stills: string[] }> {
  const film = preparedFilm()
  const { dir, cut, words } = o
  const seconds = Math.round(cut.seconds * FPS) / FPS
  const root = writeFilm({ dir, plan: { look: { ground: film.ground } } as Plan, cut, language: 'en', reals: [] })
  cpSync(join(FOLDER, 'pictures'), join(root, 'assets', 'first'), { recursive: true })
  const [{ pictures, stills }, icons] = await Promise.all([
    preparePictures({ dir, root, stills: o.stillsDir, own: o.own, signal: o.signal }),
    Promise.all(film.icons.map(async n => [n, await getIcon(n, root, o.signal)] as const)),
  ])
  writeFileSync(join(root, 'lib', 'icons.js'), `window.ICONS = ${JSON.stringify(Object.fromEntries(icons))}\n`)
  const { music } = film
  const enters = words[MUSIC]!.t - 0.02
  const FIRST = {
    speed: SPEED,
    pictures,
    voice: { rate: 50, loud: loudness50(o.voice, seconds) },
    music: { enters, beat: music.beat * SPEED, from: music.drums - enters / SPEED, rate: music.rate, bands: music.bands },
  }
  const said = cut.words.map(w => ({ s: w.text, t: Number(w.start.toFixed(3)), e: Number(w.end.toFixed(3)) }))
  writeFileSync(join(root, 'lib', 'words.js'), `window.YAP_WORDS = ${JSON.stringify({ film: { length: seconds, words: said }, story: { length: seconds, words } })}\nwindow.FIRST = ${JSON.stringify(FIRST)}\n`)
  const edges = [0, 0, words[12]!.t, words[23]!.t, words[28]!.t, words[35]!.t, seconds]
  for (let n = 0; n < 6; n++) saveAct(root, { n, from: edges[n]!, to: edges[n + 1]! }, readFileSync(join(FOLDER, `act${n}.js`), 'utf8'))
  saveClips(root, clipTimes(pictures, words, o.own, seconds))
  return { root, stills }
}

// ---------------------------------------------------------------- the sound

/** The end of the voice. */
const lastSaid = (words: StoryWord[]) => words.findLast(w => !w.quiet) ?? words[words.length - 1]!
/** From the seconds of the film as it is directed to the seconds as it is heard. */
const fast = (t: number) => t / SPEED

/**
 * How loud the music is in this film, in dB, along the seconds as they are heard: a promise at first, then it is there, and it carries the end. In
 * the two moments that belong to it, when the picture fills the screen and right after the word "music", nobody speaks: there it is as loud as the
 * voice around it, and steps back before the next word.
 */
export function musicCurve(words: StoryWord[], seconds: number): { at: number; db: number }[] {
  const t = (k: number, plus = 0) => fast(words[k]!.t) + plus
  const e = (k: number, plus = 0) => fast(words[k]!.e) + plus
  const over = fast(lastSaid(words).e)
  const curve = [
    { at: 0, db: -30 }, { at: 0.6, db: -8 }, { at: t(22), db: -7 }, { at: e(22, -0.05), db: -3 }, { at: e(22, 0.12), db: 9 }, { at: t(23, -0.16), db: 8 }, { at: t(23), db: -5 }, { at: t(MUSIC, -0.5), db: -6 }, { at: t(MUSIC, -0.14), db: -11 },
    { at: t(MUSIC, -0.02), db: 2 }, { at: e(MUSIC), db: 3 }, { at: e(MUSIC, 0.14), db: 9 }, { at: t(28, -0.2), db: 9 }, { at: t(28), db: 0 }, { at: t(30), db: -3 }, { at: t(34), db: -3 }, { at: t(36), db: -8 }, { at: over, db: -6 }, { at: over + 0.3, db: 10 }, { at: fast(seconds) + 1, db: 10 },
  ]
  // Where words are missing there is less room between two of these. Then the later one waits for the earlier one.
  for (let k = 1; k < curve.length; k++) curve[k]!.at = Math.max(curve[k]!.at, curve[k - 1]!.at)
  return curve
}
/** On top of what the mixer gives music that nobody is meant to notice: here it is part of the story. */
const HEARD = 12

/** The music for exactly this voice: its drums come in with the word, its beginning goes round for whoever reads slowly. */
export async function makeMusic(o: { dir: string; words: StoryWord[]; seconds: number; signal?: AbortSignal }): Promise<MusicChoice> {
  const { music } = preparedFilm()
  const whole = join(o.dir, 'music-whole.wav')
  await ffmpeg(['-i', join(KIT_DIR, music.file), '-t', '60', '-ac', '2', '-ar', String(RATE), '-c:a', 'pcm_f32le', whole], { signal: o.signal })
  const from = readStereo(whole)
  // A little longer than the film: what is too short would go round in the mixer, and its beats would lie elsewhere.
  const out = new Float32Array(Math.round((fast(o.seconds) + 0.5) * RATE) * 2)
  const start = music.drums - fast(o.words[MUSIC]!.t - 0.02)
  const [a, b] = music.loop
  const place = (t: number) => (t >= a ? t : b - ((((a - t) % (b - a)) + (b - a)) % (b - a)))
  const curve = musicCurve(o.words, o.seconds)
  const soft = 0.012
  let k = 0
  for (let i = 0; i < out.length / 2; i++) {
    const heard = i / RATE
    while (k < curve.length - 2 && curve[k + 1]!.at <= heard) k++
    const [p, q] = [curve[k]!, curve[k + 1]!]
    const level = db(p.db + (q.db - p.db) * Math.max(0, Math.min(1, (heard - p.at) / Math.max(1e-6, q.at - p.at))))
    const at = Math.round(place(start + heard) * RATE)
    // A seam of the loop: both ends for a moment, so that nothing clicks.
    const left = start + heard < a ? b - place(start + heard) : 1
    const mix = left < soft ? left / soft : 1
    for (const c of [0, 1]) {
      const now = from[at * 2 + c] ?? 0
      const next = mix < 1 ? (from[(at - Math.round((b - a) * RATE)) * 2 + c] ?? 0) : 0
      out[i * 2 + c] = (now * mix + next * (1 - mix)) * level
    }
  }
  const file = join(o.dir, 'music.wav')
  writeStereo(file, out)
  return { file, from: 0, opens: [{ at: 0, db: HEARD }, { at: fast(o.seconds), db: HEARD }] }
}

export async function laySounds(words: StoryWord[], signal?: AbortSignal): Promise<Laid[]> {
  return Promise.all(
    preparedFilm().sounds.map(async s => {
      const file = s.file.startsWith('sounds/') ? join(FOLDER, s.file) : join(KIT_DIR, s.file)
      const { seconds: _, ...m } = await measure(file, signal)
      return { file, at: fast(when(s.at, words)), ...(s.until ? { until: fast(when(s.until, words)) } : {}), ...m, role: s.role, level: s.level, ...(s.side ? { side: s.side } : {}) }
    }),
  )
}

/** Voice, music and sounds in one. */
export async function soundFirst(o: { dir: string; words: StoryWord[]; seconds: number; voice: string; out: string; signal?: AbortSignal }): Promise<void> {
  const { dir, words, signal } = o
  const { music: piece, sounds: cues } = preparedFilm()
  const voice = join(dir, 'fast.wav')
  const [, music, sounds] = await Promise.all([fasterVoice(o.voice, voice, signal), makeMusic({ dir, words, seconds: o.seconds, signal }), laySounds(words, signal)])
  await mixFilm({ voice, seconds: fast(o.seconds), lastWordEnd: fast(lastSaid(words).e), music, sounds, out: o.out, signal })
  writeFileSync(join(dir, 'sound.json'), JSON.stringify({ music: { title: piece.title, drumsAt: Number(fast(words[MUSIC]!.t).toFixed(2)) }, sounds: sounds.map((s, k) => ({ what: cues[k]!.what, at: Number(s.at.toFixed(2)) })) }, null, 1))
}

// ---------------------------------------------------------------- all of it

export interface FirstInput extends MakeInput {
  /** The recording. */
  voice: string
  /** Opens their photos and clips. */
  ownFiles: () => Promise<OwnFile[]>
}

/** Where the picture and the music need a moment for themselves: after these words the voice waits at least so long, in seconds of the film. */
const MOMENTS: [word: number, silence: number][] = [[22, 0.75], [MUSIC, 0.8]]
/** So long is a word nobody said, where it has a silence to itself: what hangs on it is still seen. After the end of the voice there is more room. */
const QUIET = { between: 0.12, after: 0.2 }

/**
 * Makes the silence after some words as long as it has to be. The voice itself stays as it is, only what comes after begins later. It waits only
 * between two sentences: whoever left out the word that brings the music hears no hole in the middle of what they did say.
 */
export function breathe(cut: Cut, words: StoryWord[], moments = MOMENTS): void {
  const waits = new Map(moments)
  for (let b = 1; b <= words.length; b++) {
    // From a word that was said to the next one that was.
    if (words[b]?.quiet) continue
    let a = b - 1
    while (a > 0 && words[a]!.quiet) a--
    const between = words.slice(a, b)
    if (words[a]!.quiet || !between.some((_, k) => waits.has(a + k)) || !between.some(w => ends(w.s))) continue
    const wait = (k: number) => waits.get(k) ?? 0
    const each = b < words.length ? QUIET.between : QUIET.after
    const silence = between.reduce((sum, _, k) => sum + wait(a + k), 0) + (b - a - 1) * each
    const end = words[a]!.e
    const next = words[b]?.t ?? Infinity
    const more = Math.max(0, silence - (next - end))
    if (more > 0.01) {
      // In the middle of the silence that is there.
      const spot = (end + next) / 2
      const n = cut.pieces.findLastIndex(p => p.at <= spot)
      const p = cut.pieces[n]!
      const inside = p.from + (spot - p.at)
      if (inside < p.to) cut.pieces.splice(n, 1, { ...p, to: inside }, { from: inside, to: p.to, at: spot })
      for (const x of cut.pieces) if (x.at >= spot - 1e-6) x.at += more
      for (const w of cut.words) if (w.start >= spot - 1e-6) (w.start += more), (w.end += more)
      for (const w of words.slice(b)) (w.t = near(w.t + more)), (w.e = near(w.e + more))
      cut.seconds += more
    }
    // What nobody said happens in that silence, one after the other, and picture and music have their moment there too.
    let t = end + wait(a)
    for (let k = a + 1; k < b; k++) {
      ;[words[k]!.t, words[k]!.e] = [near(t), near(t + each)]
      t += each + wait(k)
    }
  }
}
const near = (t: number) => Number(t.toFixed(3))

/** How long the last picture stays after the last word. The usual end is too short to be enjoyed. */
const REST = 2.5
/** Seconds of drawing for a second of film, for the time that is left. Corrected by how long it really takes. */
const DRAWING = 1.2
/** So many Chromes draw this film at once. The renderer alone takes one or a few, and is only half as fast. A small Mac has fewer cores and less room. */
const HANDS = Math.max(1, Math.min(8, Math.floor(cpus().length / 2.2), Math.floor(totalmem() / 3e9)))

/** How long every step took, in seconds, for first.json. */
export type Steps = Record<string, number>
async function took<T>(steps: Steps, name: string, job: Promise<T>): Promise<T> {
  const from = Date.now()
  try {
    return await job
  } finally {
    steps[name] = Number(((Date.now() - from) / 1000).toFixed(2))
  }
}

export interface Staged { root: string; words: StoryWord[]; seconds: number; voice: string; share: number }

/** Everything up to the first picture: hears the recording, finds the story in it, and sets the stage for this voice. Null: it wasn't the story. */
export async function stageFirst(o: FirstInput, steps: Steps = {}, thinks = canThink): Promise<Staged | null> {
  const { dir, signal, video } = o
  const film = preparedFilm()
  mkdirSync(o.stillsDir, { recursive: true })
  await waitForParts(o)

  // 1. Listen, and find the story
  o.update({ step: 'listening', percent: STEP_AT.listening, message: 'Listening to you' })
  const other = async (): Promise<null> => {
    if (await thinks()) return null
    throw new Error(FIRST_WORDS)
  }
  const getting = (share: number) => o.update({ message: `Your Mac is still getting ready, ${Math.floor(share * 100)}%` })
  let heard = readJsonFile<Heard>(join(dir, 'heard.words.json'))
  if (!heard) {
    try {
      heard = await took(steps, 'listen', listen(dir, o.voice, signal, getting))
    } catch (err) {
      // Nobody spoke, or only the room was heard. That is no film for anybody.
      if (/enough words|no sound/.test((err as Error).message)) throw new Error(FIRST_WORDS)
      throw err
    }
  }
  const text = (h: Heard) => h.words.map(w => w.text)
  if (lineUp(film.story, text(heard)).share < ENOUGH) {
    if (heard.language === 'en') return other()
    // Whisper sometimes takes an accent for another language, and then writes the words down in that one.
    const english = await took(steps, 'listen again', listen(dir, o.voice, signal, getting, 'en')).catch(() => null)
    if (!english || lineUp(film.story, text(english)).share < ENOUGH) {
      writeFileSync(join(dir, 'heard.words.json'), JSON.stringify(heard, null, 1))
      return other()
    }
    heard = english
  }

  // 2. Their own voice, freed from the room, without pauses, stumbles and repeats
  o.update({ step: 'choosing', percent: 14, message: 'Cleaning up your voice' })
  const [own, voice] = await Promise.all([
    took(steps, 'pictures', o.ownFiles()),
    took(steps, 'voice', keepOwnVoice({ dir, recording: o.voice, heard, signal, choose: words => pickStory(film.story, words) })),
  ])
  const cut = planCut(voice.heard.words, [[0, voice.heard.words.length - 1]], 1)
  const words = timeStory(film.story, cut.words)
  breathe(cut, words)
  // Its name is written after the last word, whether that one was said or not.
  cut.seconds = words[words.length - 1]!.e + REST
  // On the screen stands the story, however Whisper wrote it down.
  cut.words = shown(words, cut.words)
  const seconds = Math.round(cut.seconds * FPS) / FPS
  const voiceCut = join(dir, 'cut.wav')
  renderCut(readWav(voice.file), cut, voiceCut)

  // 3. The stage
  o.update({ step: 'building', percent: STEP_AT.building, message: 'Setting the stage', title: film.title, mood: 'hopeful', style: 'real', words: words.filter(w => !w.quiet).map(w => w.s).join(' '), secondsLeft: Math.round(fast(seconds) * DRAWING + 6) })
  const { root, stills } = await took(steps, 'stage', writeFirst({ dir, stillsDir: o.stillsDir, cut, words, voice: voiceCut, own, signal }))
  o.update({ scenes: film.scenes.map((s): SceneState => {
    const theirs = s.picture === null ? undefined : stills[s.picture]
    cpSync(theirs ?? join(FOLDER, 'stills', `${s.id}.jpg`), join(o.stillsDir, `${s.id}.jpg`))
    return { id: s.id, words: words.slice(s.from, s.to + 1).filter(w => !w.quiet).map(w => w.s).join(' '), ready: true, still: `/v1/videos/${video.id}/stills/${s.id}?v=${Date.now()}` }
  }) })
  return { root, words, seconds, voice: voiceCut, share: lineUp(film.story, text(heard)).share }
}

/** Makes the prepared film. Null when something else than the story was said and a model can make a film of that. */
export async function makeFirst(o: FirstInput, thinks = canThink): Promise<Made | null> {
  const { dir, signal } = o
  const t0 = Date.now()
  const steps: Steps = {}
  const stage = await stageFirst(o, steps, thinks)
  if (!stage) return null
  const { root, words, seconds } = stage

  // 4. The sound is made while the pictures are being drawn: neither waits for the other.
  o.update({ step: 'mixing', percent: 30, message: 'Adding the music' })
  const sound = join(dir, 'sound.wav')
  const mixing = took(steps, 'sound', soundFirst({ dir, words, seconds, voice: stage.voice, out: sound, signal }))
  // Heard about below. If the pictures fail first, that is what counts.
  mixing.catch(() => {})
  const file = join(dir, 'final.mp4')
  const started = Date.now()
  await took(steps, 'drawing', renderVideo({
    root, sound, seconds, out: file, signal, ready: mixing, hands: HANDS,
    onProgress: share => o.update({ step: 'checking', message: 'Putting it all together', percent: 34 + (98 - 34) * share, secondsLeft: share > 0.1 ? Math.round(((Date.now() - started) / 1000) * (1 - share) / share) + 3 : undefined }),
  }))
  const checked = await took(steps, 'checking', checkVideo(file, fast(seconds), signal))
  const cover = join(dir, 'poster.jpg')
  // The last picture has all of it: their video on the phone, and its name.
  await poster(file, [checked.seconds - 0.35], cover)
  writeFileSync(join(dir, 'first.json'), JSON.stringify({ steps, all: Number(((Date.now() - t0) / 1000).toFixed(2)), seconds: checked.seconds, share: stage.share }, null, 1))
  return { file, poster: cover, result: { ...checked, credits: [] }, costUsd: 0, took: Date.now() - t0 }
}

/** The words of the cut, written as in the story. */
function shown(words: StoryWord[], cut: CutWord[]): CutWord[] {
  return words.filter(w => !w.quiet).map((w, i) => ({ i, src: cut[Math.min(i, cut.length - 1)]!.src, text: w.s, start: w.t, end: w.e }))
}
