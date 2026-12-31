// The folder on this computer with the person's own pictures and clips, their B-roll. The phone can turn it on and see how much is in
// it, but only somebody at this computer can say which folder it is.
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { homeDir } from './config.ts'

const SAVED = () => join(homeDir(), 'broll.json')
const DEFAULT = () => join(homedir(), 'Movies', 'Yappy B-roll')
const MOST_FILES = 5000
const DEEP = 6
/** Folders that macOS shows as one file: an app, a photo library, a Final Cut project. */
const PACKAGE = /\.(app|bundle|framework|photoslibrary|fcpbundle|imovielibrary|theater|tvlibrary|musiclibrary|aplibrary|lrdata|logicx|band|package)$/i

/** Nearly everything a camera, a phone or an editor writes. What can't be read after all is left out later. */
const IMAGE = new Set('jpg jpeg jpe jfif png webp heic heif hif avif gif tif tiff bmp psd dng cr2 cr3 nef arw raf orf rw2 srw pef jp2'.split(' '))
const VIDEO = new Set('mp4 mov m4v mkv webm avi mts m2ts mpg mpeg m2v wmv flv 3gp 3g2 mxf ogv vob asf qt insv dv'.split(' '))

export interface FolderFile<K = 'image' | 'video'> {
  path: string
  /** Its place inside the folder, as somebody would read it: Beach/IMG_2.mov */
  name: string
  kind: K
  bytes: number
  changed: number
}

export interface BrollInfo {
  /** Where it is, in words: Movies › Yappy B-roll */
  place: string
  /** How many pictures and videos lie in it. */
  files: number
  /** new: nobody has turned it on yet. missing: it was moved, or its disk isn't connected. blocked: macOS doesn't let us look. */
  state: 'new' | 'empty' | 'ready' | 'missing' | 'blocked'
  /** The chooser is open on this computer, because a phone asked for another folder. */
  choosing: boolean
}

const saved = (): string | null => {
  try {
    const f = (JSON.parse(readFileSync(SAVED(), 'utf8')) as { folder?: unknown }).folder
    return typeof f === 'string' && isAbsolute(f) ? f : null
  } catch {
    return null
  }
}
/** Somebody chose one, instead of the one we suggest. */
export const folderChosen = (): boolean => !!saved()
export const brollFolder = (): string => process.env.YAPPERBOARD_BROLL?.trim() || saved() || DEFAULT()

/** The folder we suggest is made the moment somebody wants to use it. One they chose themselves is never made up again. */
export function makeFolder(): string {
  const dir = brollFolder()
  if (dir !== saved() && !existsSync(dir)) mkdirSync(dir, { recursive: true })
  seen = null
  return dir
}

/** Says why a folder can't be used, or null when it is fine. Not a whole disk, a whole home folder, or the Mac's own things. `what`: what should be in it. */
export function folderProblem(path: string, what = 'pictures and videos'): string | null {
  if (!isAbsolute(path)) return 'That isn’t a folder.'
  let dir: string
  try {
    // Where it really is: a link could lead to a whole disk.
    dir = realpathSync(path)
    if (!statSync(dir).isDirectory()) return 'That isn’t a folder.'
  } catch {
    return 'That folder isn’t there.'
  }
  if (PACKAGE.test(dir)) return `That is a program or a library. Choose a folder with your ${what}.`
  const real = (p: string) => (existsSync(p) ? realpathSync(p) : resolve(p))
  const home = real(homedir())
  const own = real(homeDir())
  const holds = (outer: string, inner: string) => inner === outer || inner.startsWith(outer.endsWith(sep) ? outer : outer + sep)
  // iCloud Drive, Google Drive and Dropbox live inside the Library.
  const drives = ['Mobile Documents', 'CloudStorage'].map(d => join(home, 'Library', d))
  if ([dir, dirname(dir)].some(d => d === '/' || d === '/Volumes' || drives.includes(d)) || dir === '/Users' || holds(dir, home) || holds(dir, own) || holds(own, dir)) return `That is too much. Choose a folder with only ${what} in it.`
  if (drives.some(d => holds(d, dir))) return null
  if (holds(home, dir) ? holds(join(home, 'Library'), dir) || relative(home, dir).startsWith('.') : /^\/(System|Library|private|usr|bin|sbin|etc|opt|var|Applications)(\/|$)/.test(dir)) return `That folder belongs to the Mac. Choose one with your ${what}.`
  return null
}

export function setFolder(path: string): string | null {
  const wrong = folderProblem(path)
  if (wrong) return wrong
  writeFileSync(SAVED(), JSON.stringify({ folder: realpathSync(path) }), { mode: 0o600 })
  seen = null
  wanted = null
  return null
}

/** Movies › Yappy B-roll. On another disk: the disk and the folder. */
export function placeOf(dir: string): string {
  const inHome = relative(homedir(), dir)
  const parts = (inHome && !inHome.startsWith('..') && !isAbsolute(inHome) ? inHome : dir.replace(/^\/Volumes\//, ''))
    .replace(/^Library\/Mobile Documents\/com~apple~CloudDocs/, 'iCloud Drive')
    .replace(/^Library\/CloudStorage\/([A-Za-z]+)[^/]*/, '$1')
    .split(sep)
    .filter(Boolean)
  return (parts.length > 3 ? [parts[0]!, '…', ...parts.slice(-2)] : parts).join(' › ') || basename(dir)
}

/** Every picture and clip in the folder and the folders inside it, the newest first. */
export const listFolder = (dir = brollFolder()): Promise<FolderFile[]> => filesIn(dir, ext => (IMAGE.has(ext) ? 'image' : VIDEO.has(ext) ? 'video' : null))

/** The files of a folder and the folders inside it that `kindOf` knows by their ending, the newest first. */
export async function filesIn<K>(dir: string, kindOf: (ext: string) => K | null): Promise<FolderFile<K>[]> {
  const out: FolderFile<K>[] = []
  const walk = async (at: string, depth: number): Promise<void> => {
    // The first one has to be readable. A folder inside it that isn't is left out.
    const rows = await readdir(at, { withFileTypes: true }).catch((e: unknown) => {
      if (at === dir) throw e
      return []
    })
    for (const r of rows) {
      if (out.length >= MOST_FILES) return
      if (r.name.startsWith('.')) continue
      const path = join(at, r.name)
      if (r.isDirectory()) {
        if (depth < DEEP && !PACKAGE.test(r.name)) await walk(path, depth + 1)
        continue
      }
      const ext = extname(r.name).slice(1).toLowerCase()
      const kind = kindOf(ext)
      if (!kind || !(r.isFile() || r.isSymbolicLink())) continue
      const s = await stat(path).catch(() => null)
      if (s?.isFile() && s.size > 0) out.push({ path, name: relative(dir, path), kind, bytes: s.size, changed: s.mtimeMs })
    }
  }
  await walk(dir, 0)
  return out.sort((a, b) => b.changed - a.changed)
}

type Seen = Omit<BrollInfo, 'choosing'>
/** What was seen last. `again` is when it may be gone through again: never while the last time is still going on. */
let seen: { dir: string; again: number; look: Promise<Seen>; last: Seen | null } | null = null

/**
 * For the phone and the window, which ask all the time. The folder is gone through at most every few seconds, one time after the other,
 * and nobody waits long: a disk on the network that doesn't answer must not hold up anything else.
 */
export async function brollInfo(): Promise<BrollInfo> {
  const dir = brollFolder()
  const place = placeOf(dir)
  if (!seen || seen.dir !== dir || Date.now() > seen.again) {
    const mine = { dir, again: Infinity, last: seen?.dir === dir ? seen.last : null } as NonNullable<typeof seen>
    mine.look = listFolder(dir)
      .then(
        (list): Seen => ({ place, files: list.length, state: list.length ? 'ready' : 'empty' }),
        (e: NodeJS.ErrnoException): Seen => ({ place, files: 0, state: e.code === 'EPERM' || e.code === 'EACCES' ? 'blocked' : dir === saved() ? 'missing' : 'new' }),
      )
      .then(x => {
        mine.again = Date.now() + 4000
        return (mine.last = x)
      })
    seen = mine
  }
  const now = seen
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<Seen>(r => (timer = setTimeout(() => r(now.last ?? { place, files: 0, state: 'missing' }), 1500)))
  const info = await Promise.race([now.look, late])
  clearTimeout(timer)
  return { ...info, choosing: !!wanted && Date.now() - wanted < 10 * 60_000 }
}

/** Set when the phone wants another folder. The Mac app sees it, opens the chooser, and tells us when that is closed again. */
let wanted: number | null = null
export const askForFolder = (): void => void (wanted = Date.now())
export const folderWanted = (): number | null => (wanted && Date.now() - wanted < 60_000 ? wanted : null)
export const chooserClosed = (): void => void (wanted = null)
