// The sound of a finished film, the same way for every style: the sheet, the music that fits it, the sounds made anew for this film, and all
// of it mixed, once (30 Dec 2026: no second listening). What was used and why is written to sound.json.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { ear, makeSounds, rankMusic } from '../../ear.ts'
import { songsFile } from '../../music-folder.ts'
import type { CutWord } from '../cut.ts'
import { SPEED } from '../finish.ts'
import { leadOf, mixFilm, type Laid, type Layers } from '../mix.ts'
import { chooseMusic, rememberMusic, type LibraryTrack, type Piece } from '../music.ts'
import { purposeOf, type Plan } from '../plan.ts'
import type { TimedScene } from '../project.ts'
import { moved, type Cue } from '../stage/sound.ts'
import type { Designed, Sheet } from './design.ts'
import { openWorkshop, type Used } from './make.ts'
import { takeOut, type SheetSound } from './rules.ts'

/** Everything the film knows about the ear. Tests bring their own. */
export const EARS = { ear, makeSounds, rankMusic }
export type Ears = typeof EARS

export interface SoundInput {
  dir: string
  plan: Plan
  scenes: TimedScene[]
  words: CutWord[]
  /** What moves in the film as it is now. */
  cues: Cue[]
  designed: Designed
  /** The person's own music, when they have a folder with some. */
  songs?: LibraryTrack[]
  /** The finished voice, already as fast as the film plays. */
  voice: string
  /** Length of the film as directed. */
  seconds: number
  out: string
  /** Leaves the layers next to the mix, for whoever wants to hear them one by one. */
  keep?: boolean
  signal?: AbortSignal
  onStep?: () => void
  /** The song or piece that is played. */
  onMusic?: (title: string) => void
}

export interface SoundMade { line: string; layers: Layers }

/** From the seconds of the film as directed to the seconds as heard. Here, and nowhere else. */
const fast = (t: number) => t / SPEED

const laid = (u: Used): Laid => ({ file: u.made.file, at: fast(u.at), ...(u.until === undefined ? {} : { until: fast(u.until) }), peakAt: u.made.peakAt, lufs: u.made.lufs, peakDb: u.made.peakDb, role: u.role, level: u.level, ...(u.side === undefined ? {} : { side: u.side }) })

/** How much is going on, one number for every 5 seconds as heard: that is how the pieces in the library are described. */
export function every5(sheet: Sheet, scenes: TimedScene[], seconds: number): number[] {
  return Array.from({ length: Math.max(1, Math.ceil(fast(seconds) / 5)) }, (_, k) => {
    const t = Math.min(seconds - 0.1, (k * 5 + 2.5) * SPEED)
    return sheet.music.energy[Math.max(0, scenes.findLastIndex(s => s.start <= t))] ?? 0.5
  })
}

/** Where the music opens up: where the feeling turns, or else where the energy rises most. Between that it only breathes a little. */
export function opens(o: { plan: Plan; sheet: Sheet; scenes: TimedScene[]; words: CutWord[] }): { at: number; db: number }[] {
  const { plan, scenes, words } = o
  const e = o.sheet.music.energy
  const last = words[words.length - 1]?.end ?? 0
  const turn = plan.music.liftAt === null ? undefined : words.find(w => w.src >= plan.music.liftAt!)?.start
  const rise = scenes.map((s, k) => ({ at: s.start, by: k ? e[k]! - e[k - 1]! : 0 })).reduce((a, b) => (b.by > a.by ? b : a), { at: 0, by: 0 })
  const lift = turn ?? (rise.by >= 0.2 ? rise.at : undefined)
  const goes = lift !== undefined && lift > 3 && lift < last - 2 ? lift : Infinity
  const middle = e.reduce((a, b) => a + b, 0) / Math.max(1, e.length)
  const wave = scenes.map((_, k) => {
    const near = e.slice(Math.max(0, k - 1), k + 2)
    return Math.max(-2, Math.min(2, 5 * (near.reduce((a, b) => a + b, 0) / near.length - middle)))
  })
  const out = [{ at: 0, db: (wave[0] ?? 0) + 2 }, { at: 1.2, db: wave[0] ?? 0 }]
  const put = (at: number, db: number) => at > out[out.length - 1]!.at + 0.05 && out.push({ at, db })
  scenes.forEach((s, k) => {
    if (k && s.start < goes) put(s.start + Math.min(1.5, (s.end - s.start) / 2), wave[k]!)
    if (goes >= s.start && goes < s.end) {
      put(goes, out[out.length - 1]!.db)
      put(goes + 3, wave[k]! + 3)
    } else if (s.start >= goes + 3) put(s.start + Math.min(1.5, (s.end - s.start) / 2), wave[k]! + 3)
  })
  return out.map(p => ({ at: fast(p.at), db: p.db }))
}

export async function makeSound(o: SoundInput, ears: Ears = EARS): Promise<SoundMade> {
  const { dir, plan, scenes, words, seconds, signal, designed } = o
  const { sheet } = designed
  const t0 = Date.now()
  const { makes } = ears.ear()
  const folder = join(dir, 'sounds')
  mkdirSync(folder, { recursive: true })
  const changed: { at: number; what: string }[] = []
  const note = (at: number, what: string) => changed.push({ at: Number(fast(at).toFixed(2)), what })
  const shop = openWorkshop({ folder, title: plan.title, seconds, makes, makeSounds: ears.makeSounds, note, signal })
  const { known } = shop

  // 1. The sounds and the music. A film that was changed after its sheet was written takes its sounds along.
  const wanted = sheet.sounds.map(s => {
    const by = moved(s.at, designed.cues, o.cues)
    return by ? { ...s, at: s.at + by, ...(s.until === undefined ? {} : { until: s.until + by }) } : s
  })
  o.onStep?.()
  const start = takeOut(wanted, seconds, known)
  for (const x of start.out) note(x.sound.at, `${x.sound.id} left out: ${x.why}`)
  const music = { words: sheet.music.words, mood: sheet.music.mood, energy: every5(sheet, scenes, seconds), seconds: fast(seconds), film: plan.title }
  const choose = async (): Promise<Piece | null> => {
    const songs = o.songs ?? []
    if (songs.length) {
      const own = await chooseMusic({ ...music, picks: sheet.music.songs }, (what, s) => ears.rankMusic(what, s, songsFile()), signal, songs)
      const mine = own && (await takeAlong(own, dir, signal))
      if (mine) return mine
    }
    return chooseMusic(music, ears.rankMusic, signal)
  }
  const [made, piece] = await Promise.all([shop.get(start.left), choose()])
  if (piece) o.onMusic?.(piece.title)
  const used = takeOut(made, seconds, known).left as Used[]

  // 2. Mixed, once. That nothing comes twice and nothing lies on a word is settled in the sheet (rules.ts): nobody listens to it again.
  const curve = opens({ plan, sheet, scenes, words })
  const lastWordEnd = fast(words[words.length - 1]?.end ?? seconds)
  const layers = await mixFilm({ voice: o.voice, seconds: fast(seconds), lastWordEnd, music: piece && { ...piece, opens: curve }, sounds: used.map(laid), out: o.out, signal })
  if (piece) rememberMusic(plan.title, piece)

  const names = new Set(used.map(s => known.get(s.id)?.alike))
  const line = `Sound: ${used.length} sounds, ${names.size} different; music: ${piece ? `${piece.title}, ${sheet.music.mood}` : 'none'}`
  const { mix: _, ...parts } = layers
  writeFileSync(join(dir, 'sound.json'), JSON.stringify({
    line,
    purpose: purposeOf(plan),
    by: designed.by,
    sheet,
    music: piece && { id: piece.id, title: piece.title, from: piece.from },
    used: used.map(({ made, seed, ...s }) => ({ ...s, heardAt: Number(fast(s.at).toFixed(2)), says: known.get(s.id)?.says, seed, seconds: Number(made.seconds.toFixed(2)) })),
    out: designed.out,
    changed,
    took: Date.now() - t0,
  }, null, 1))
  if (!o.keep) for (const f of Object.values(parts)) if (f) rmSync(f, { force: true })
  rmSync(folder, { recursive: true, force: true })
  console.log(line)
  return { line, layers }
}

/** A copy of their song for the time of the work: the disk it lies on may be gone in a minute. null: it can't be read. */
async function takeAlong(piece: Piece, dir: string, signal?: AbortSignal): Promise<Piece | null> {
  const file = join(dir, `own-song${extname(piece.file)}`)
  try {
    await copyFile(piece.file, file)
    return { ...piece, file }
  } catch (err) {
    signal?.throwIfAborted()
    console.error(`"${piece.title}" couldn't be read: ${(err as Error).message}`)
    return null
  }
}
