// The folder on this computer with the person's own music. When there is one, every video gets a song out of it, and Claude picks which: it
// knows what the video is about, what each song is called, and what it sounds like. Without one the music comes from our own library.
// Every song is listened to once, about a second each, and what was heard is kept.
import { existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, sep } from 'node:path'
import { filesIn, folderProblem, placeOf, type FolderFile } from './broll-folder.ts'
import { homeDir, isCloud } from './config.ts'
import { ear, hearSong, type SongHeard } from './ear.ts'
import { probe } from './exec.ts'
import type { LibraryTrack } from './pipeline/music.ts'

const SAVED = () => join(homeDir(), 'music-folder.json')
const HEARD = () => join(homeDir(), 'music-folder-heard.json')
/** The songs the way the library is written down, for the ear, which compares them with what is asked for. */
export const songsFile = (): string => join(homeDir(), 'music-folder-songs.json')

const AUDIO = new Set('mp3 m4a aac wav wave aif aiff aifc flac alac ogg oga opus caf wma'.split(' '))
/** What is shorter is a sound and no music. */
const SHORTEST = 20
/** So long a video waits for songs that nobody has listened to yet. The rest have their turn with the next one. */
const PATIENCE = 60_000
/** Without the ear a song is only known by its name. */
const BY_NAME = 60

export interface MusicInfo {
  /** none: no folder, so the music comes from our library. missing: it was moved, or its disk isn't connected. blocked: macOS doesn't let us look. */
  state: 'none' | 'empty' | 'ready' | 'missing' | 'blocked'
  /** Where it is, in words: Desktop › My music */
  place: string
  /** The whole path. */
  folder: string
  songs: number
  /** How many of them were listened to. */
  heard: number
}

type Song = FolderFile<'song'>
interface Known { bytes: number; changed: number; /** null: it can't be read. */ heard: SongHeard | null }

export function musicFolder(): string | null {
  if (isCloud()) return null
  const asked = process.env.YAPPERBOARD_MUSIC?.trim()
  if (asked) return asked
  try {
    const f = (JSON.parse(readFileSync(SAVED(), 'utf8')) as { folder?: unknown }).folder
    return typeof f === 'string' && isAbsolute(f) ? f : null
  } catch {
    return null
  }
}

/** null: from now on the music comes from our library again. */
export function setMusicFolder(path: string | null): string | null {
  seen = null
  if (path === null) {
    rmSync(SAVED(), { force: true })
    return null
  }
  const wrong = folderProblem(path, 'music')
  if (wrong) return wrong
  writeFileSync(SAVED(), JSON.stringify({ folder: realpathSync(path) }), { mode: 0o600 })
  void hearSongs()
  return null
}

const isSong = (heard?: SongHeard | null): boolean => !!heard && heard.seconds >= SHORTEST
const songsIn = (dir: string): Promise<Song[]> => filesIn(dir, ext => (AUDIO.has(ext) ? 'song' : null))

let known: { file: string; all: Record<string, Known> } | null = null
function read(): Record<string, Known> {
  if (known?.file !== HEARD()) {
    known = { file: HEARD(), all: {} }
    try {
      known.all = JSON.parse(readFileSync(HEARD(), 'utf8')) as Record<string, Known>
    } catch {}
  }
  return known.all
}
const put = (file: string, value: unknown) => {
  writeFileSync(`${file}.part`, JSON.stringify(value), { mode: 0o600 })
  renameSync(`${file}.part`, file)
}
/** What is known about a file, as long as it is still the same one. */
const about = (f: Song): Known | undefined => {
  const k = read()[f.path]
  return k && k.bytes === f.bytes && k.changed === f.changed ? k : undefined
}

let hearing: Promise<void> | null = null
/** When the ear didn't answer it is left alone for a while. */
let restUntil = 0
/** Listens to every song that is new, one after the other, in the background. Safe to call often. */
export function hearSongs(): Promise<void> {
  hearing ??= listenToAll()
    .catch((err: Error) => console.error(`The music folder couldn't be listened to: ${err.message}`))
    .finally(() => (hearing = null))
  return hearing
}
async function listenToAll(): Promise<void> {
  const dir = musicFolder()
  if (!dir || !ear().makes || Date.now() < restUntil) return
  const left = (await songsIn(dir)).filter(f => !about(f))
  let bad = 0
  for (const f of left) {
    // Another folder was chosen meanwhile.
    if (musicFolder() !== dir) return
    const heard = await hearSong(f.path)
    if (heard === undefined) {
      if (++bad < 3) continue
      restUntil = Date.now() + 10 * 60_000
      return
    }
    bad = 0
    read()[f.path] = { bytes: f.bytes, changed: f.changed, heard }
    put(HEARD(), read())
  }
}

/** "Kanye West - Runaway (Instrumental)", and the folder inside the folder it lies in. */
const titleOf = (f: Song) => basename(f.name, extname(f.name)).replace(/_/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90)

/** All the songs a video can have, described like the pieces in our library. Empty: there is no folder, or nothing in it that can be played. */
export async function ownSongs(signal?: AbortSignal): Promise<LibraryTrack[]> {
  const dir = musicFolder()
  if (!dir) return []
  const files = await songsIn(dir).catch(() => [])
  if (!files.length) return []
  let timer: NodeJS.Timeout | undefined
  await Promise.race([hearSongs(), new Promise(r => (timer = setTimeout(r, PATIENCE)))])
  clearTimeout(timer)
  signal?.throwIfAborted()
  const songs: { f: Song; heard: SongHeard }[] = files.flatMap(f => {
    const heard = about(f)?.heard
    return heard ? [{ f, heard }] : []
  })
  if (!songs.length && files.some(f => !about(f)))
    for (const f of files.slice(0, BY_NAME)) {
      const seconds = await probe(f.path).then(p => p.duration, () => 0)
      if (seconds) songs.push({ f, heard: { seconds, cut: 0, energy: [], moods: {}, windows: [], vocals: 0 } })
    }
  const all = songs.filter(s => isSong(s.heard)).map(({ f, heard }): LibraryTrack => {
    const inside = dirname(f.name) === '.' ? '' : dirname(f.name).split(sep).join(' › ')
    return { id: `own:${f.name}`, title: titleOf(f), author: '', licence: 'own', evidence: '', credit: '', path: f.path, url: '', sha256: '', bytes: f.bytes, bpm: null, says: `${titleOf(f)} ${inside}`.trim(), ...(inside ? { inside } : {}), ...heard }
  })
  put(songsFile(), all)
  return all
}

let seen: { dir: string; again: number; look: Promise<MusicInfo>; last: MusicInfo | null } | null = null
/** For the window, which asks all the time: the folder is gone through at most every few seconds, and a disk that doesn't answer holds up nobody. */
export async function musicInfo(): Promise<MusicInfo> {
  const dir = musicFolder()
  if (!dir) return { state: 'none', place: '', folder: '', songs: 0, heard: 0 }
  const at = { place: placeOf(dir), folder: dir }
  if (!seen || seen.dir !== dir || Date.now() > seen.again) {
    const mine = { dir, again: Infinity, last: seen?.dir === dir ? seen.last : null } as NonNullable<typeof seen>
    mine.look = songsIn(dir)
      .then(
        (list): MusicInfo => {
          const left = list.filter(f => !about(f)).length
          // Songs that were put in since.
          if (left) void hearSongs()
          // What turned out to be a sound, or can't be read, isn't counted.
          const heard = list.filter(f => isSong(about(f)?.heard)).length
          return { ...at, songs: heard + left, heard, state: heard + left ? 'ready' : 'empty' }
        },
        (e: NodeJS.ErrnoException): MusicInfo => ({ ...at, songs: 0, heard: 0, state: e.code === 'EPERM' || e.code === 'EACCES' ? 'blocked' : 'missing' }),
      )
      .then(x => {
        mine.again = Date.now() + 4000
        return (mine.last = x)
      })
    seen = mine
  }
  const now = seen
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<MusicInfo>(r => (timer = setTimeout(() => r(now.last ?? { ...at, songs: 0, heard: 0, state: existsSync(dir) ? 'ready' : 'missing' }), 1500)))
  const info = await Promise.race([now.look, late])
  clearTimeout(timer)
  return info
}
