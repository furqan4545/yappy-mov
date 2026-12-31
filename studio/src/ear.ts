// The ear: makes every sound of a film new, finds the music that fits, and listens to the finished film. It is a Python program next to
// this one (studio/ear) that is started when there is something to do and ends by itself when there isn't. Nothing heavy is in the app:
// Python, earshot, the listening model and the music to begin with are downloaded once, into ~/.yapperboard, each from the place that
// publishes it, and checked. No video ever waits for that or fails because of it: whoever asks gets what is there, and otherwise nothing.
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs'
import { copyFile, realpath } from 'node:fs/promises'
import { homedir, release, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { KIT_DIR, STUDIO_DIR, homeDir, isCloud } from './config.ts'
import { download, sha256, sizeOf } from './download.ts'
import { fullPath, run, which } from './exec.ts'
import { fetchFirst, firstHere, firstPieces, type LibraryTrack } from './pipeline/music.ts'

export interface EarState {
  /** It can make sounds, measure them and find what repeats. */
  makes: boolean
  /** It also has the listening models: words and feelings against sound. */
  listens: boolean
  /** How much of it is set up, 0 to 1. */
  share: number
  /** Why it isn't, in one plain sentence. */
  problem: string | null
}
/** One of the things that are downloaded once, for the window that shows them. */
export interface Part {
  id: 'sounds' | 'music' | 'listens'
  /** What is downloaded for it, all in all. */
  bytes: number
  /** How much of that is here, 0 to 1. */
  share: number
  /** Here, and it works. */
  done: boolean
  /** Why it isn't, in one plain sentence. It is tried again by itself. */
  problem: string | null
}
export interface MakeAsk { key: string; id: string; seed: number; out: string; dur?: number; pitch?: string; axes?: Partial<Record<'bright' | 'hard' | 'ring' | 'size' | 'space' | 'width' | 'energy' | 'motion', number>> }
export interface Made { key: string; id: string; file: string; seconds: number; peakAt: number; peakDb: number; lufs: number; clean: boolean }
export interface Fits { id: string; score: number; from: number }
/** What there is to know about one of the person's own songs, described like the pieces in the library. */
export type SongHeard = Pick<LibraryTrack, 'seconds' | 'moods' | 'energy' | 'windows' | 'vocals'> & { /** Where it begins to be heard. */ cut: number }
export interface Repeat { times: number[]; alike: number }
export interface Heard {
  /** Groups of moments that sound the same to an ear, whatever the files are called. Found in the layer of the sounds alone. */
  repeats: Repeat[]
  /** How many separate sounds are heard, and how many of them are different. */
  sounds: number
  different: number
  /** Moments where the sounds come too near to the voice, in seconds. */
  overVoice: number[]
  /** What the music (without music: everything) feels like, 0 to 1 for each mood of types.ts. null without the listening models. */
  feels: Record<string, number> | null
  /** How much is going on, 0 to 1, second by second. */
  energy: number[]
}

const EAR_DIR = join(STUDIO_DIR, 'ear')
/** After so long without work it ends. With the listening model it takes 1 GB of memory. */
const IDLE = 6 * 60_000
const THREADS = '3'
/** How long a minute of patience is. Tests have shorter ones. */
export const patience = { minute: 60_000 }

// What is downloaded. `bytes` is what came over the line when all of it was fetched from nothing on 28 December 2026.
/** Sets up Python and its packages. `pack` is the checksum that its makers publish for the file, `sum` the one of the program in it. */
const UV = { version: '0.13.7', bytes: 14_347_867, pack: '81b811b57e4624df7ed3aac148e0359100d9962f3d9dce00aec533dc2e086731', sum: '0f333833a6d011710d3edc0e45b55d3d934aef15bb83a25b29848c241ac513b4' }
/** GitHub packs it anew when it likes, so every file in it is looked at instead: ear/earshot.sha256. */
const EARSHOT = { commit: '7a7f7c5c70d4a763a1eca4b3666af7c77e313f97', bytes: 35_536_938 }
const PYTHON = '3.12.16'
/** The packages of both levels, "makes" with Python itself. `disk`: what they take while they are fetched, in KB, to see how far it is. */
const PACKAGES = { makes: { bytes: 97_700_000, disk: 317_000 }, listens: { bytes: 189_900_000, disk: 757_000 } }
/** The listening model. */
const CLAP = {
  name: 'laion/larger_clap_general',
  commit: '16c8cc3159a3c8a31e8ff5ef1f66b0d9ab3667db',
  files: [
    { name: 'config.json', bytes: 643, sum: '6268f76a067e3104bf9001e97d7dcc0fcfb16f3086cfb478ee72d95900d7fc1d' },
    { name: 'preprocessor_config.json', bytes: 541, sum: '9739f58296aa6f9ac18008fd0150fb2649bc554985fbde86d0a4041c882ac753' },
    { name: 'merges.txt', bytes: 456_318, sum: '1ce1664773c50f3e0cc8842619a93edc4624525b728b188a9e0be33b7726adc5' },
    { name: 'special_tokens_map.json', bytes: 280, sum: '06e405a36dfe4b9604f484f6a1e619af1a7f7d09e34a8555eb0b77b66318067f' },
    { name: 'tokenizer.json', bytes: 2_108_774, sum: 'dc239041d98de27ffc3975473a1a23e3db4c937b23c138c38bbc66588bd247e5' },
    { name: 'tokenizer_config.json', bytes: 1362, sum: 'e2eb445cfdbf4711de620cbdf10478b0423950799e85652d9f28da47066ab86d' },
    { name: 'vocab.json', bytes: 798_293, sum: 'ed19656ea1707df69134c4af35c8ceda2cc9860bf2c3495026153a133670ab5e' },
    { name: 'model.safetensors', bytes: 776_327_440, sum: 'c3d0e564a97cb5eccea412f11d5c51c8a1ccceb80c51e3c6957bb5a796b423b6' },
  ],
}

const base = () => join(homeDir(), 'ear')
/** What is needed only on the way. Gone when everything is there. */
const fetched = (...name: string[]) => join(base(), 'fetched', ...name)
const uvProgram = () => join(base(), `uv-${UV.version}`, 'uv')
/** Where the clean earshot lies, for the Python path. */
export const earshotFolder = (): string => join(base(), `earshot-${EARSHOT.commit.slice(0, 7)}`)
/** Where earshot looks for its model, as Hugging Face's own programs lay it out. */
const modelFolder = (hf = join(base(), 'models', 'hf')) => join(hf, `models--${CLAP.name.replace('/', '--')}`, 'snapshots', CLAP.commit)
const requirements = (level: 'makes' | 'listens') => join(EAR_DIR, `requirements-${level}.txt`)
let version_ = ''
/** Changes with everything that is installed, so an update of the app that needs something else sets it up anew. */
const version = () => (version_ ||= createHash('sha256').update(PYTHON).update(readFileSync(requirements('makes'))).update(readFileSync(requirements('listens'))).digest('hex').slice(0, 12))
/** Where this version of its Python lies. */
export const earFolder = () => join(base(), version())
const python = () => join(earFolder(), 'venv', 'bin', 'python')

/** Written when a level is there and has worked once. Without it an install that was cut short begins again. */
interface Done { makes?: boolean; listens?: boolean; warm?: string }
const done = (): Done => {
  try {
    return existsSync(python()) && existsSync(earshotFolder()) ? (JSON.parse(readFileSync(join(earFolder(), 'done.json'), 'utf8')) as Done) : {}
  } catch {
    return {}
  }
}
const markDone = (more: Done): void => {
  const file = join(earFolder(), 'done.json')
  writeFileSync(`${file}.part`, JSON.stringify({ ...done(), ...more }))
  renameSync(`${file}.part`, file)
}
/** Machine code is kept for exactly this copy of the program. After an update it is made once more. */
const copy = (): string => [EAR_DIR, ...[join(EAR_DIR, 'hear.py'), join(earshotFolder(), 'earshot', 'forge', 'dsp.py')].map(f => statSync(f).mtimeMs)].join(' ')

interface State {
  makes: boolean
  listens: boolean
  problems: Partial<Record<Part['id'], string>>
  /** What uv has fetched for each level, in KB on the disk. */
  disk: Record<'makes' | 'listens', number>
}
let state: State | null = null
let of = ''
const now = (): State => {
  if (!state || of !== homeDir()) {
    of = homeDir()
    const d = done()
    state = { makes: !!d.makes, listens: !!d.listens, problems: {}, disk: { makes: 0, listens: 0 } }
  }
  return state
}

/** Only Macs with Apple's chips have all of it ready to be used. */
const canHaveIt = () => process.platform === 'darwin' && process.arch === 'arm64'
/** PyTorch wants macOS 14, which is Darwin 23. Older ones make sounds and find repeats, and that is fine. */
const canListen = () => Number(release().split('.')[0]) >= 23
/** What this computer can have, in the order in which it is fetched. The paid studio has its own ways. */
const wanted = (): Part['id'][] => (isCloud() ? [] : !canHaveIt() ? ['music'] : canListen() ? ['sounds', 'music', 'listens'] : ['sounds', 'music'])

/** Every part with what is here of it: looked up on the disk, so it is right after a break too. */
export const earParts = (): Part[] => wanted().map(partOf)

function partOf(id: Part['id']): Part {
  const s = now()
  /** How much is here of what lies `there` in the end, and is a file that grows on the way. */
  const got = (there: string, bytes: number, file = there) => (existsSync(there) ? bytes : Math.min(bytes, sizeOf(file) || sizeOf(`${file}.part`)))
  const packages = (level: 'makes' | 'listens') => PACKAGES[level].bytes * Math.min(1, s.disk[level] / PACKAGES[level].disk)
  let bytes: number, here: number, done: boolean
  if (id === 'sounds') {
    bytes = UV.bytes + EARSHOT.bytes + PACKAGES.makes.bytes
    here = got(uvProgram(), UV.bytes, fetched('uv.tar.gz')) + got(earshotFolder(), EARSHOT.bytes, fetched('earshot.tar.gz')) + packages('makes')
    done = s.makes
  } else if (id === 'music') {
    bytes = firstPieces().reduce((sum, t) => sum + t.bytes, 0)
    here = firstHere()
    done = here === bytes
  } else {
    bytes = CLAP.files.reduce((sum, f) => sum + f.bytes, PACKAGES.listens.bytes)
    here = CLAP.files.reduce((sum, f) => sum + got(join(modelFolder(), f.name), f.bytes), packages('listens'))
    done = s.listens
  }
  // Not all of it before it has worked once.
  return { id, bytes, share: done ? 1 : Math.min(0.99, here / bytes), done, problem: s.problems[id] ?? null }
}

export function ear(): EarState {
  const s = now()
  const parts = wanted().filter(id => id !== 'music').map(partOf)
  const bytes = parts.reduce((sum, p) => sum + p.bytes, 0)
  return { makes: s.makes, listens: s.listens, share: bytes ? parts.reduce((sum, p) => sum + p.share * p.bytes, 0) / bytes : 0, problem: parts.find(p => p.problem)?.problem ?? null }
}

// ---------------------------------------------------------------------------------------------- setting it up

/** Takes a file that is on this Mac already, when it is exactly the right one. A clone of it takes no time and no room. */
async function take(from: string, to: string, sum: string): Promise<boolean> {
  try {
    mkdirSync(dirname(to), { recursive: true })
    rmSync(`${to}.copy`, { force: true })
    // Without realpath a link would stay a link, into a folder that isn't ours.
    const real = await realpath(from)
    // Node's own copyFile makes a real copy on macOS 27, whatever it is asked for. Between two disks there is no other way.
    await run('/bin/cp', ['-c', real, `${to}.copy`], { timeoutMs: 600_000 }).catch(() => copyFile(real, `${to}.copy`))
    const right = (await sha256(`${to}.copy`)) === sum
    if (right) renameSync(`${to}.copy`, to)
    else rmSync(`${to}.copy`)
    return right
  } catch {
    return false
  }
}

function enoughRoom(bytes: number): void {
  const free = statfsSync(base())
  if (free.bavail * free.bsize < bytes) throw new Error('not enough room')
}

async function getUv(signal: AbortSignal): Promise<void> {
  if (existsSync(uvProgram())) return
  const theirs = which('uv')
  if (theirs && (await take(theirs, uvProgram(), UV.sum))) return
  const pack = fetched('uv.tar.gz')
  await download(pack, { url: `https://github.com/astral-sh/uv/releases/download/${UV.version}/uv-aarch64-apple-darwin.tar.gz`, sha256: UV.pack, signal })
  await run('/usr/bin/tar', ['-xzf', pack, '-C', fetched(), '--strip-components', '1', 'uv-aarch64-apple-darwin/uv'], { timeoutMs: 60_000, signal })
  if (!(await take(fetched('uv'), uvProgram(), UV.sum))) throw new Error('uv is not the program it should be')
}

/** Every file of the clean earshot with its checksum. */
const earshotFiles = () => readFileSync(join(EAR_DIR, 'earshot.sha256'), 'utf8').trim().split('\n').map(line => ({ sum: line.slice(0, 64), name: line.slice(66) }))

/** Takes the files of our list out of a folder, and nothing else that lies there. When one is missing or different, none of them. */
async function takeEarshot(from: string): Promise<void> {
  const half = `${earshotFolder()}.part`
  rmSync(half, { recursive: true, force: true })
  for (const f of earshotFiles()) if (!(await take(join(from, f.name), join(half, f.name), f.sum))) throw new Error(`${f.name} of earshot is missing or not the file it should be`)
  rmSync(earshotFolder(), { recursive: true, force: true })
  renameSync(half, earshotFolder())
}

async function getEarshot(signal: AbortSignal): Promise<void> {
  try {
    return await takeEarshot(join(homedir(), '.local', 'share', 'earshot'))
  } catch {}
  const pack = await download(fetched('earshot.tar.gz'), { url: `https://codeload.github.com/Leonxlnx/earshot/tar.gz/${EARSHOT.commit}`, signal })
  const from = fetched('earshot')
  mkdirSync(from, { recursive: true })
  await run('/usr/bin/tar', ['-xzf', pack, '-C', from, '--strip-components', '1', ...['earshot', 'LICENSE'].map(f => `earshot-${EARSHOT.commit}/${f}`)], { timeoutMs: 120_000, signal })
  await takeEarshot(from).finally(() => rmSync(pack))
}

/** Whether it is there and nobody has changed anything in it since. */
async function earshotIsRight(): Promise<boolean> {
  for (const f of earshotFiles()) if ((await sha256(join(earshotFolder(), f.name)).catch(() => '')) !== f.sum) return false
  return true
}

/** The settings somebody has for their own Python and uv are none of our business. */
const env = (more: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(UV_|PIP_|PYTHON|VIRTUAL_ENV|CONDA|HF_|TRANSFORMERS_|EARSHOT_|NUMBA_)/.test(k))), ...more })
const theirCache = () => process.env.UV_CACHE_DIR?.trim() || join(homedir(), '.cache', 'uv')

/** Runs uv: first with what is on this computer already, when somebody here uses uv, then with the internet. Everything it fetches goes into our folder. */
async function uv(level: 'makes' | 'listens', args: string[], signal: AbortSignal): Promise<void> {
  const settings = { UV_NO_CONFIG: '1', UV_PYTHON_INSTALL_DIR: join(base(), 'python'), UV_PYTHON_PREFERENCE: 'only-managed', UV_NO_PROGRESS: '1' }
  const go = (more: NodeJS.ProcessEnv) => run(uvProgram(), args, { env: env({ ...settings, ...more }), timeoutMs: 60 * 60_000, sameGroup: true, signal })
  if (existsSync(theirCache())) {
    try {
      return void (await go({ UV_OFFLINE: '1', UV_CACHE_DIR: theirCache() }))
    } catch {
      signal.throwIfAborted()
    }
  }
  const timer = setInterval(() => void look(level), 2000)
  timer.unref()
  await go({ UV_CACHE_DIR: fetched(level) }).finally(() => clearInterval(timer))
}

/** uv says nothing on the way, but what it has unpacked lies on the disk. */
async function look(level: 'makes' | 'listens'): Promise<void> {
  const r = await run('/usr/bin/du', ['-skc', fetched(level), ...(level === 'makes' ? [join(base(), 'python')] : [])], { allowFail: true, timeoutMs: 20_000, sameGroup: true }).catch(() => null)
  now().disk[level] = Number(r?.stdout.trim().split('\n').at(-1)?.split(/\s/)[0]) || 0
}

/** Only finished packages with the checksums we know: nothing is built here, and nothing else gets in. */
const install = (level: 'makes' | 'listens', signal: AbortSignal) => uv(level, ['pip', 'install', '--python', python(), '--require-hashes', '--no-deps', '--only-binary', ':all:', '-r', requirements(level)], signal)

async function newPython(signal: AbortSignal): Promise<void> {
  rmSync(earFolder(), { recursive: true, force: true })
  mkdirSync(join(base(), 'python'), { recursive: true })
  // The very same Python may be here already.
  const name = `cpython-${PYTHON}-macos-aarch64-none`
  const theirs = join(homedir(), '.local', 'share', 'uv', 'python', name)
  const ours = join(base(), 'python', name)
  if (!existsSync(ours) && existsSync(join(theirs, 'bin', 'python3.12'))) {
    await run('/bin/cp', ['-cR', theirs, `${ours}.part`]).then(() => renameSync(`${ours}.part`, ours), () => rmSync(`${ours}.part`, { recursive: true, force: true }))
  }
  await uv('makes', ['venv', '--python', PYTHON, join(earFolder(), 'venv')], signal)
}

async function getSounds(signal: AbortSignal): Promise<void> {
  if (!done().makes) enoughRoom(1_000_000_000)
  if (!(await earshotIsRight())) {
    now().makes = false
    await getEarshot(signal)
  }
  const d = done()
  if (!d.makes) {
    await getUv(signal)
    await newPython(signal)
    await install('makes', signal)
  }
  if (!d.makes || d.warm !== copy()) {
    await ask('warm', {}, { minutes: 15, signal })
    markDone({ makes: true, warm: copy() })
  }
  now().makes = true
}

async function getListens(signal: AbortSignal): Promise<void> {
  if (now().listens) return
  enoughRoom(2_500_000_000)
  for (const f of CLAP.files) {
    const to = join(modelFolder(), f.name)
    // Whoever has earshot installed has its model too.
    const theirs = ['.local/share/earshot/.cache/hf', '.cache/earshot/hf'].map(hf => join(modelFolder(join(homedir(), hf)), f.name)).filter(existsSync)
    if (existsSync(to) || (theirs[0] && (await take(theirs[0], to, f.sum)))) continue
    mkdirSync(dirname(to), { recursive: true })
    await download(to, { url: `https://huggingface.co/${CLAP.name}/resolve/${CLAP.commit}/${f.name}`, sha256: f.sum, signal })
  }
  if (!now().makes) throw new Error('its Python isn’t there yet')
  await getUv(signal)
  await install('listens', signal)
  const { listens } = await ask<{ listens: boolean }>('warm', {}, { minutes: 15, signal })
  if (!listens) throw new Error('the listening model is there, but nothing is heard')
  markDone({ listens: true })
  now().listens = true
}

const GET: Record<Part['id'], (signal: AbortSignal) => Promise<void>> = { sounds: getSounds, music: signal => fetchFirst(signal), listens: getListens }
const SORRY: Record<Part['id'], string> = {
  sounds: 'The part that makes the sounds couldn’t be downloaded yet.',
  music: 'The music couldn’t be downloaded yet.',
  listens: 'The part that listens to the videos couldn’t be downloaded yet.',
}

/** One after the other. One that fails doesn't stop the next. */
async function setUp(signal: AbortSignal): Promise<void> {
  const { problems } = now()
  mkdirSync(fetched(), { recursive: true })
  await Promise.all([look('makes'), look('listens')])
  for (const id of wanted()) {
    delete problems[id]
    try {
      await GET[id](signal)
    } catch (err) {
      if (signal.aborted) return
      const said = err instanceof Error ? err.message : String(err)
      console.error(`${SORRY[id]} ${said}`)
      problems[id] = /not enough room|ENOSPC/.test(said) ? 'There is not enough free space on this Mac.' : SORRY[id]
    }
  }
  // Nothing of the way here is needed any more, and no older version either.
  const stay = ['python', 'models', 'cache', version(), basename(earshotFolder()), basename(dirname(uvProgram()))]
  if (earParts().every(p => p.done)) for (const f of readdirSync(base())) if (!stay.includes(f)) rmSync(join(base(), f), { recursive: true, force: true })
}

let setting: Promise<EarState> | null = null
let quit = new AbortController()
/** Gets everything into ~/.yapperboard, once, in the background, and again after an update of the app. What is here already is never fetched
 *  again, and what was cut short goes on. Safe to call often. */
export function ensureEar(): Promise<EarState> {
  if (!wanted().length || !existsSync(EAR_DIR)) return Promise.resolve(ear())
  setting ??= setUp(quit.signal)
    .catch((err: Error) => console.error(`The ear couldn't be set up: ${err.message}`))
    .then(() => {
      setting = null
      return ear()
    })
  return setting
}

// ---------------------------------------------------------------------------------------------- the process that works

interface Job { resolve: (answer: any) => void; reject: (err: Error) => void }
interface Worker { p: ChildProcess; jobs: Map<number, Job>; said: string }
let worker: Worker | null = null
let idle: NodeJS.Timeout | null = null
let count = 0

/** It ended by itself in the middle of the work. Whoever asked may ask once more. */
class Gone extends Error {}

/** Only what it needs: none of the keys and names that are in our own surroundings. */
function workerEnv(): NodeJS.ProcessEnv {
  const cache = join(base(), 'cache')
  mkdirSync(cache, { recursive: true })
  return {
    PATH: fullPath(), HOME: cache, TMPDIR: tmpdir(), LANG: 'en_US.UTF-8', PYTHONUNBUFFERED: '1', PYTHONNOUSERSITE: '1',
    PYTHONPATH: earshotFolder(),
    // The app is signed: nothing may be written next to the program.
    PYTHONPYCACHEPREFIX: join(cache, 'python'), NUMBA_CACHE_DIR: join(cache, 'numba'),
    EARSHOT_HOME: join(base(), 'models'), HF_HOME: join(cache, 'hf'), EARSHOT_OFFLINE: '1', HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1',
    EARSHOT_THREADS: THREADS, OMP_NUM_THREADS: THREADS, VECLIB_MAXIMUM_THREADS: THREADS, OPENBLAS_NUM_THREADS: '1', TOKENIZERS_PARALLELISM: 'false',
  }
}

/** For tests: another program that speaks the same lines. */
const program = (): [string, string[]] => {
  const other = process.env.YAPPERBOARD_EAR_WORKER?.trim()
  return other ? [process.execPath, [other]] : [python(), [join(EAR_DIR, 'worker.py')]]
}

/** While it works it keeps us running. When it has nothing to do it doesn't. */
function hold(w: Worker, on: boolean): void {
  for (const x of [w.p, w.p.stdout, w.p.stderr, w.p.stdin] as unknown as ({ ref?: () => void; unref?: () => void } | null)[]) on ? x?.ref?.() : x?.unref?.()
  if (idle) clearTimeout(idle)
  idle = null
  if (!on) (idle = setTimeout(letGo, IDLE)).unref()
}

function start(): Worker {
  const [cmd, args] = program()
  const w: Worker = { p: spawn(cmd, args, { cwd: homeDir(), env: workerEnv(), stdio: ['pipe', 'pipe', 'pipe'] }), jobs: new Map(), said: '' }
  let half = ''
  w.p.stdout!.setEncoding('utf8').on('data', (text: string) => {
    const lines = (half + text).split('\n')
    half = lines.pop()!
    for (const line of lines) {
      let a: { n?: number; ok?: unknown; no?: string }
      try {
        a = JSON.parse(line)
      } catch {
        continue
      }
      const job = w.jobs.get(a?.n as number)
      if (!job) continue
      if ('ok' in a) job.resolve(a.ok)
      else job.reject(new Error(a.no ?? 'it gave no reason'))
    }
  })
  w.p.stderr!.on('data', (d: Buffer) => (w.said = (w.said + d.toString()).slice(-3000)))
  // It may be gone before it has read everything. What went wrong is told by its end, not here.
  w.p.stdin!.on('error', () => {})
  const over = (why: string) => {
    if (worker === w) worker = null
    const last = w.said.trim().split('\n').at(-1)
    for (const job of [...w.jobs.values()]) job.reject(new Gone(why + (last ? `: ${last}` : '')))
  }
  w.p.on('error', err => over(`it couldn't start (${err.message})`))
  w.p.on('exit', (code, signal) => over(`it ended in the middle of the work (${signal ?? code})`))
  return w
}

/** When the studio ends: whatever is being fetched or listened to right now is left. */
export function stopEar(): void {
  quit.abort()
  quit = new AbortController()
  letGo()
}

function letGo(): void {
  const w = worker
  worker = null
  if (idle) clearTimeout(idle)
  idle = null
  w?.p.kill('SIGKILL')
}

function once<T>(what: string, more: object, o: { minutes: number; signal?: AbortSignal }): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (o.signal?.aborted) return reject(new Error('it isn’t needed any more'))
    const w = (worker ??= start())
    const n = ++count
    const end = <V>(then: (v: V) => void) => (v: V) => {
      if (!w.jobs.delete(n)) return
      clearTimeout(late)
      o.signal?.removeEventListener('abort', stop)
      if (!w.jobs.size && worker === w) hold(w, false)
      then(v)
    }
    const job: Job = { resolve: end(resolve), reject: end(reject) }
    const stop = () => {
      w.p.stdin!.write(`${JSON.stringify({ n, do: 'forget' })}\n`)
      job.reject(new Error('it isn’t needed any more'))
    }
    const late = setTimeout(() => {
      job.reject(new Error('it took too long'))
      // It hangs. The others that wait for it ask the next one.
      if (worker === w) letGo()
    }, o.minutes * patience.minute)
    hold(w, true)
    w.jobs.set(n, job)
    o.signal?.addEventListener('abort', stop, { once: true })
    w.p.stdin!.write(`${JSON.stringify({ n, do: what, ...more })}\n`)
  })
}

const ask = <T>(what: string, more: object, o: { minutes: number; signal?: AbortSignal }): Promise<T> =>
  once<T>(what, more, o).catch(err => {
    if (!(err instanceof Gone)) throw err
    console.error(`The ear is started again: ${err.message}`)
    return once<T>(what, more, o)
  })

/** What didn't work is written down, and the film goes on without it. */
const orNothing = <T>(what: string, nothing: T, signal?: AbortSignal) => (err: Error): T => {
  if (!signal?.aborted) console.error(`The ear couldn't ${what}: ${err.message}`)
  return nothing
}

// ---------------------------------------------------------------------------------------------- what it does

/** 48 kHz stereo WAVs. What can't be made is missing in the answer, with a line in the log. */
export async function makeSounds(asks: MakeAsk[], signal?: AbortSignal): Promise<Made[]> {
  if (!asks.length || !now().makes) return []
  const got = await ask<{ made: Made[]; failed: { key: string; why: string }[] }>('make', { asks }, { minutes: 1 + asks.length / 10, signal }).catch(orNothing('make the sounds', { made: [], failed: [] }, signal))
  for (const f of got.failed) console.error(`A sound couldn't be made, ${f.why}`)
  return got.made
}

/** Music that fits the words best, best first, out of the library or out of another one. `from`: where in the piece to begin, in seconds of the original. */
export async function rankMusic(what: { words: string; energy: number[]; mood: string; seconds: number; not?: string[] }, signal?: AbortSignal, library = join(KIT_DIR, 'music', 'library.json')): Promise<Fits[]> {
  if (!now().makes || !existsSync(library)) return []
  return ask<Fits[]>('rank', { ...what, library }, { minutes: 3, signal }).catch(orNothing('look for music', [] as Fits[], signal))
}

/** Listens to one of the person's own songs. null: it can't be read. undefined: the ear didn't answer, and it can be asked again. */
export async function hearSong(file: string): Promise<SongHeard | null | undefined> {
  if (!now().makes) return undefined
  return ask<SongHeard | null>('song', { file }, { minutes: 3 }).catch(orNothing<undefined>(`listen to "${basename(file)}"`, undefined))
}

export async function hearFilm(files: { fx: string; music: string | null; voice: string; mix: string }, signal?: AbortSignal): Promise<Heard> {
  const nothing: Heard = { repeats: [], sounds: 0, different: 0, overVoice: [], feels: null, energy: [] }
  if (!now().makes) return nothing
  return ask<Heard>('hear', { files }, { minutes: 4, signal }).catch(orNothing('listen to the film', nothing, signal))
}
