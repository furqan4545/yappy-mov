// Picks the music out of many hundred pieces in the public domain (CC0): what fits the words and the feeling best, beginning where the
// piece moves the way the film does, and not what the last films had. Nobody gets a copyright claim for using it.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { KIT_DIR, cacheDir, homeDir } from '../config.ts'
import { download, sizeOf } from '../download.ts'
import { MOODS, type Mood } from '../types.ts'

export interface LibraryTrack {
  id: string
  title: string
  author: string
  licence: 'CC0-1.0' | 'own'
  evidence: string
  credit: string
  /** One of the person's own songs: where it lies, and in which folder inside theirs. */
  path?: string
  inside?: string
  /** In the app. The others are fetched when they are chosen, and those to begin with (`first`) while the app is set up. */
  file?: string
  first?: boolean
  /** All times are seconds of the original piece. The file in the app begins at `start` of it; of what is fetched the good part begins at `cut`. */
  start?: number
  cut?: number
  url: string
  sha256: string
  bytes: number
  seconds: number
  bpm: number | null
  vocals: number
  says: string
  moods: Partial<Record<Mood, number>>
  /** 0 to 1, one number for every 5 seconds of the original. */
  energy: number[]
  windows: { from: number; e: string }[]
}

export interface MusicAsk {
  words: string
  mood: Mood
  /** How much is going on in the film, 0 to 1, one number for every 5 seconds. */
  energy: number[]
  seconds: number
  /** The film it is for. The same one gets the same piece again. */
  film: string
  /** Pieces that were tried already. */
  not?: string[]
  /** What the sound designer picked out of the person's own music, best first. */
  picks?: string[]
}

/** All of it is free of rights and asks for no credit. */
export interface Piece {
  id: string
  title: string
  file: string
  /** Where in the file it begins, and how long it is good from there. */
  from: number
  seconds: number
  bar?: number
}

interface Fits { id: string; score: number; from: number }
/** What the ear says fits, best first. */
export type RankMusic = (ask: { words: string; energy: number[]; mood: string; seconds: number; not?: string[] }, signal?: AbortSignal) => Promise<Fits[]>

/** Moods that lie next to each other. A piece from next door is better than none, and no mistake when it is heard. */
export const NEAR: Record<Mood, Mood[]> = {
  sad: ['calm', 'romantic'],
  calm: ['hopeful', 'romantic', 'sad'],
  hopeful: ['calm', 'happy', 'romantic', 'excited'],
  happy: ['funny', 'excited', 'hopeful'],
  excited: ['happy', 'hopeful', 'angry', 'tense'],
  romantic: ['calm', 'hopeful', 'sad'],
  tense: ['angry', 'excited', 'sad'],
  angry: ['tense', 'excited'],
  funny: ['happy', 'excited'],
}

/** So many films made one after the other have different music. */
const REMEMBERED = 12
const LARGEST = 30_000_000
const PATIENCE = 40_000

interface OldTrack { id: string; mood: string; file: string; title: string; author: string; license_evidence: string; credit: string; url: string; sha256: string }

/** Every piece there is. An app from before the library has sixteen. */
export function library(): LibraryTrack[] {
  const file = join(KIT_DIR, 'music', 'library.json')
  if (existsSync(file)) {
    const all = JSON.parse(readFileSync(file, 'utf8')) as LibraryTrack[] | { tracks: LibraryTrack[] }
    return Array.isArray(all) ? all : all.tracks
  }
  const old = join(KIT_DIR, 'music', 'manifest.json')
  if (!existsSync(old)) return []
  return (JSON.parse(readFileSync(old, 'utf8')) as { tracks: OldTrack[] }).tracks.map(t => {
    const mood = (t.mood === 'epic' ? 'excited' : t.mood) as Mood
    return { id: t.id, title: t.title, author: t.author, licence: 'CC0-1.0', evidence: t.license_evidence, credit: t.credit, file: t.file, url: t.url, sha256: t.sha256, bytes: 0, seconds: 60, bpm: null, vocals: 0, says: mood, moods: { [mood]: 1 }, energy: [], windows: [] }
  })
}

const words = (text: string) => new Set(text.toLowerCase().match(/\p{L}{3,}/gu) ?? [])
const middle = (x: number[]) => x.reduce((a, b) => a + b, 0) / Math.max(1, x.length)

/** The good part of a piece, in seconds of the original. */
const goodPart = (t: LibraryTrack) => ({ from: (t.file ? t.start : t.cut) ?? 0, to: ((t.file ? t.start : t.cut) ?? 0) + t.seconds })

/** Where the piece moves the way the film does, and how well: 1 is the same. */
function sameWay(t: LibraryTrack, film: number[], seconds: number): { from: number; fits: number } {
  const part = goodPart(t)
  let best = { from: part.from, fits: 0 }
  const steps = Math.max(1, Math.min(film.length, Math.ceil(seconds / 5)))
  for (let k = Math.ceil(part.from / 5); k * 5 + seconds <= part.to && k + steps <= t.energy.length; k++) {
    const fits = 1 - middle(film.slice(0, steps).map((v, i) => Math.abs(v - t.energy[k + i]!)))
    if (fits > best.fits + 0.02) best = { from: k * 5, fits }
  }
  return best.fits ? best : { ...best, fits: 0.5 }
}

/** The same without an ear: by mood, by the words that describe a piece, and by how its energy goes. */
export function plainRank(all: LibraryTrack[], ask: Omit<MusicAsk, 'film'>): Fits[] {
  const wanted = words(ask.words)
  return all
    .filter(t => !ask.not?.includes(t.id))
    .map(t => {
      const { from, fits } = sameWay(t, ask.energy, ask.seconds)
      // The first of the neighbours is the nearest.
      const near = Math.max(0, ...NEAR[ask.mood].map((m, k) => (t.moods[m] ?? 0) * (1 - k / 5)))
      const says = [...words(t.says)].filter(w => wanted.has(w)).length
      return { id: t.id, from, score: (t.moods[ask.mood] ?? 0) + 0.3 * near + 0.12 * Math.min(4, says) + 0.5 * fits - 0.5 * t.vocals }
    })
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
}

interface Used { film: string; id: string; from: number; seconds: number }
const usedFile = () => join(homeDir(), 'music-used.json')
const readUsed = (): Used[] => {
  try {
    const all = JSON.parse(readFileSync(usedFile(), 'utf8')) as Used[]
    return Array.isArray(all) ? all.filter(u => typeof u?.id === 'string') : []
  } catch {
    return []
  }
}
/** Only what is really in a finished film counts. */
export function rememberMusic(film: string, { id, from, seconds }: Pick<Piece, 'id' | 'from' | 'seconds'>): void {
  const all = [{ film, id, from, seconds }, ...readUsed().filter(u => u.film !== film)].slice(0, 60)
  writeFileSync(`${usedFile()}.part`, JSON.stringify(all, null, 1))
  renameSync(`${usedFile()}.part`, usedFile())
}

const inCache = (t: LibraryTrack) => join(cacheDir('music'), `${t.id.replace(/[^\w.-]+/g, '-')}${extname(new URL(t.url).pathname) || '.mp3'}`)

/** The file of a piece when it is on this computer already. */
export function here(t: LibraryTrack): string | null {
  if (t.path) return existsSync(t.path) ? t.path : null
  const own = t.file ? join(KIT_DIR, 'music', t.file) : null
  if (own && existsSync(own)) return own
  return existsSync(inCache(t)) ? inCache(t) : null
}

/** Fetches a piece from archive.org, once. What isn't exactly the file that was listened to is thrown away. */
export const fetchPiece = (t: LibraryTrack, signal: AbortSignal, get?: typeof fetch): Promise<string> =>
  download(inCache(t), { url: t.url, sha256: t.sha256, most: LARGEST, only: 'archive.org', signal, get })

let first: LibraryTrack[] | undefined
/** The pieces to begin with. They lie where the ones that are chosen later lie too, so nobody has to know which is which. */
export const firstPieces = (): LibraryTrack[] => (first ??= library().filter(t => t.first && !t.file))

/** How much of them is here, in bytes. What is still coming counts with what is there of it. */
export const firstHere = (all = firstPieces()): number => all.reduce((sum, t) => sum + (here(t) ? t.bytes : Math.min(t.bytes, sizeOf(`${inCache(t)}.part`))), 0)

const AT_ONCE = 3
/** So many that fail one after the other are no accident any more: the internet is gone, or archive.org is. */
const ENOUGH = 4

/** Fetches the ones that aren't here yet. One that fails doesn't stop the others. */
export async function fetchFirst(signal: AbortSignal, all = firstPieces(), get?: typeof fetch): Promise<void> {
  const left = all.filter(t => !here(t))
  let bad = 0
  let why: Error | null = null
  const some = async () => {
    for (let t = left.shift(); t && bad < ENOUGH; t = left.shift()) {
      try {
        await fetchPiece(t, signal, get)
        bad = 0
      } catch (err) {
        signal.throwIfAborted()
        bad++
        why = new Error(`"${t.title}": ${(err as Error).message}`)
      }
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, some))
  if (why) throw why
}

export async function chooseMusic(ask: MusicAsk, rank: RankMusic, signal?: AbortSignal, all = library(), get = fetchPiece): Promise<Piece | null> {
  const known = new Map(all.map(t => [t.id, t]))
  /** It begins early enough to be long enough. One that is shorter than the film goes round, all of it. */
  const piece = (t: LibraryTrack, file: string, from: number): Piece => {
    const part = goodPart(t)
    const begin = Math.max(part.from, Math.min(from, part.to - ask.seconds - 0.5))
    return { id: t.id, title: t.title, file, from: begin - (t.file ? part.from : 0), seconds: part.to - begin, ...(t.bpm ? { bar: 240 / t.bpm } : {}) }
  }
  const used = readUsed()
  const before = used.find(u => u.film === ask.film && known.has(u.id) && !ask.not?.includes(u.id))
  const again = before && known.get(before.id)!
  if (again && here(again)) return { ...piece(again, here(again)!, 0), from: before.from, seconds: before.seconds }
  const { film, picks, ...what } = ask
  let ranked = (await rank(what, signal)).filter(f => known.has(f.id) && !ask.not?.includes(f.id))
  if (!ranked.length) ranked = plainRank(all, ask)
  if (!ranked.length) return null
  // Among the best few percent it hardly matters which one it is, except that the last films had it already.
  const picked = (picks ?? []).flatMap(id => ranked.find(f => f.id === id) ?? [])
  const good = picked.length ? picked : ranked.slice(0, Math.max(2, Math.round(all.length / 30)))
  const lately = new Set(used.filter(u => u.film !== film).slice(0, REMEMBERED).map(u => u.id))
  const order = [...good.filter(f => !lately.has(f.id)), ...good]
  const until = AbortSignal.any([AbortSignal.timeout(PATIENCE), ...(signal ? [signal] : [])])
  const tried = new Set<string>()
  for (const f of order) {
    if (tried.has(f.id)) continue
    tried.add(f.id)
    const t = known.get(f.id)!
    try {
      const file = here(t) ?? (until.aborted || tried.size > 4 ? null : await get(t, until))
      if (file) return piece(t, file, f.from)
    } catch (err) {
      signal?.throwIfAborted()
      console.error(`"${t.title}" couldn't be fetched: ${(err as Error).message}`)
    }
  }
  // No internet, or a slow one: the best that is here.
  const f = [...ranked.filter(x => !lately.has(x.id)), ...ranked].find(x => here(known.get(x.id)!))
  return f ? piece(known.get(f.id)!, here(known.get(f.id)!)!, f.from) : null
}
