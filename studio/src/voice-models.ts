// The models that can speak with somebody's own voice on their own Mac: what each one needs, getting them, and the one program that runs
// them all, audio.cpp. The agreement with the window is docs/voice-models.md. Nobody has to have one: without it every video keeps the
// recording. Our cloud studio has nothing to do with this file.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { homedir, tmpdir, totalmem } from 'node:os'
import { join } from 'node:path'
import { homeDir, isCloud } from './config.ts'
import { download, sha256, sizeOf } from './download.ts'
import { fullPath, run } from './exec.ts'
import { findBySize } from './voice-finder.ts'

export type VoiceModelId = 'drama3' | 'voxcpm2' | 'qwen3' | 'zonos3'
export interface Machine { chip: string; memoryGB: number; freeGB: number; macos: string }
export interface VoiceModel {
  id: VoiceModelId
  name: string
  maker: string
  /** One short sentence. */
  about: string
  languages: string
  /** What is downloaded, the program not counted. */
  bytes: number
  /** The least memory a Mac must have. */
  needsGB: number
  /** The memory it takes while it speaks. */
  takesGB: number
  /** The line its licence wants to see. */
  credit: string | null
  can: boolean
  /** Why not, in one or two plain sentences. */
  why: string | null
  /** Exactly one, or none when nothing fits. */
  recommended: boolean
  state: 'none' | 'loading' | 'ready' | 'problem'
  share: number
  problem: string | null
  /** Speaks the videos. */
  chosen: boolean
  /** Another program has fetched the very same files already. Nothing of it is downloaded again. */
  here: boolean
}

interface ModelFile { name: string; bytes: number; sha256: string }
interface Fixed extends Pick<VoiceModel, 'name' | 'maker' | 'about' | 'languages' | 'needsGB' | 'takesGB' | 'credit'> {
  /** Recommended for a Mac with at least so much memory, until another one is. null: never. */
  bestFrom: number | null
  /** Knows the tone words in square brackets. */
  tones: boolean
  /** The languages it was made for, as Whisper calls them. null: too many to list, and it finds out by itself which one it is. */
  speaks: string[] | null
  /** What audio.cpp calls this kind of model, and how it wants to be asked where that is different: without the words of the sample, with the
   *  language, with settings of its own for every sentence and for when it is loaded. */
  family: string
  noWords?: true
  wantsLanguage?: true
  options?: Record<string, unknown>
  loadedWith?: Record<string, unknown>
  /** At Hugging Face, fixed to one revision. The first file is the one the program is given, it finds the others next to it. */
  repo: string
  revision: string
  folder: string
  files: ModelFile[]
}

/** The only place where a model is described, in the order of the list: the usual one first. The memory is measured with dev/voice/measure.py, see the table in docs/voice-models.md. */
export const MODELS: Record<VoiceModelId, Fixed> = {
  qwen3: {
    name: 'Qwen3-TTS', maker: 'Alibaba', about: 'Close to your real voice, and quick.', languages: 'English and 9 more',
    needsGB: 16, takesGB: 4.8, bestFrom: 16, credit: null, tones: false, family: 'qwen3_tts',
    speaks: ['zh', 'en', 'ja', 'ko', 'de', 'fr', 'ru', 'pt', 'es', 'it'],
    repo: 'audio-cpp/audio.cpp-gguf', revision: 'b0cc520b36ebcf0434a97184224a670677379895', folder: 'Qwen3-TTS-12Hz-1.7B-Base-GGUF/',
    files: [{ name: 'qwen3-tts-12hz-1.7b-base-q8_0_v2.gguf', bytes: 2_695_186_240, sha256: '92641a8022d521efd79a5db45e952589b3f2b781680f9abfcf26f075d37b86c6' }],
  },
  drama3: {
    name: 'Drama 3', maker: 'Fish Audio', about: 'The most lively voice. It follows the mood of every video.', languages: '83 languages',
    needsGB: 36, takesGB: 20, bestFrom: null, credit: 'Built with Fish Audio', tones: true, speaks: null, family: 'fish_drama3',
    repo: 'Jmica/Drama-3-GGUF', revision: '060acc8e5d9e5d16baf647c775dfe1a1438f5f35', folder: '',
    files: [{ name: 'drama-3-backbone-8bit-experts-Q3_K_S.gguf', bytes: 20_325_204_480, sha256: 'c3f86b7e831e05769f21561950d6604d48edda684aa123b7ca763314fc5a6223' }],
  },
  voxcpm2: {
    name: 'VoxCPM2', maker: 'OpenBMB', about: 'Closest to your real voice.', languages: '30 languages',
    needsGB: 16, takesGB: 3.7, bestFrom: null, credit: null, tones: false, family: 'voxcpm2',
    // Without the first one it is much less like the person, and without the second one a sample of more than 15 seconds fails.
    options: { ultimate_clone: true }, loadedWith: { 'voxcpm2.audiovae_encoder_sample_capacity': 512_000 },
    speaks: ['ar', 'my', 'zh', 'yue', 'da', 'nl', 'en', 'fi', 'fr', 'de', 'el', 'he', 'hi', 'id', 'it', 'ja', 'km', 'ko', 'lo', 'ms', 'no', 'pl', 'pt', 'ru', 'es', 'sw', 'sv', 'tl', 'th', 'tr', 'vi'],
    repo: 'audio-cpp/audio.cpp-gguf', revision: 'b0cc520b36ebcf0434a97184224a670677379895', folder: 'VoxCPM2-GGUF/',
    files: [{ name: 'voxcpm2-q8_0.gguf', bytes: 2_955_007_488, sha256: '8df1faf274e1bdeedef1fd9ddd6aba6632536f66f2e080991d2352af35ceef72' }],
  },
  // Copies a voice from what its small speaker encoder hears. With the big one it would be 6.7 GB instead of 1.2.
  zonos3: {
    name: 'ZONOS3-Mini', maker: 'Zyphra', about: 'The smallest and by far the fastest.', languages: 'English and 8 more',
    needsGB: 8, takesGB: 1.9, bestFrom: 8, credit: null, tones: false, family: 'zonos3', noWords: true, wantsLanguage: true,
    speaks: ['en', 'fr', 'de', 'es', 'it', 'pt', 'ja', 'zh', 'ko'],
    repo: 'Zyphra/ZONOS3-Mini', revision: '8843977b1f3340c2bd8d7082692809ad5189e33c', folder: 'gguf/',
    files: [
      { name: 'backbone-ptq.gguf', bytes: 663_150_624, sha256: '66fceb6d73a8c30bde80249e4112bb308380ab7f3384fa11c8e4048115e4ceec' },
      { name: 'zac-keep2.gguf', bytes: 452_325_440, sha256: '834e5b70b88294afc3c702a478487e0664dcc6b574c16fc6167d72444aabeafd' },
      { name: 'spk-encoder.gguf', bytes: 45_385_728, sha256: '9539f340b70be246005403b9c254732e180e85e0b3c57fb1973f0d6bc6c59bdc' },
    ],
  },
}
const IDS = Object.keys(MODELS) as VoiceModelId[]
/** Whether it was made for this language, as Whisper calls it. */
export const knowsLanguage = (id: VoiceModelId, language: string): boolean => MODELS[id].speaks?.includes(language.toLowerCase().split('-')[0]!) ?? true
export const isVoiceModel = (x: string): x is VoiceModelId => IDS.includes(x as VoiceModelId)

/** The program, as its makers publish it. */
export const PROGRAM = {
  version: '0.9.9', bytes: 46_786_811, sha256: 'bf02f66333e74a22cf30423e9780e4a00f6de9c61ca3236073895c3ef4098e25',
  url: 'https://github.com/0xShug0/audio.cpp/releases/download/v0.9.9/audio-v0.9.9-bin-macos-arm64-metal.tar.gz',
}
/** It isn't written for older ones. */
const OLDEST_MACOS = 13.3
/** What has to stay free when everything is here: a film needs room too. */
const ROOM = 5e9

// ---------------------------------------------------------------------------------------------- this computer

const said = (cmd: string, ...args: string[]): string => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', timeout: 5000 }).trim()
  } catch {
    return ''
  }
}
let known: Pick<Machine, 'chip' | 'macos'> | null = null
/** Tests have other computers. */
export const pretend: Partial<Machine> = {}

export function machine(): Machine {
  known ??= { chip: said('/usr/sbin/sysctl', '-n', 'machdep.cpu.brand_string') || process.arch, macos: said('/usr/bin/sw_vers', '-productVersion') }
  const disk = statfsSync(homeDir())
  return { ...known, memoryGB: Math.round(totalmem() / 2 ** 30), freeGB: Math.floor((disk.bavail * disk.bsize) / 1e8) / 10, ...pretend }
}

// ---------------------------------------------------------------------------------------------- where everything lies

const base = () => join(homeDir(), 'voice-models')
const folder = (id: VoiceModelId) => join(base(), id)
const programFolder = () => join(base(), `audio.cpp-${PROGRAM.version}`)
const server = () => join(programFolder(), 'audiocpp_server')
/** For tests: another program that is asked the same way. */
const standIn = () => process.env.YAPPERBOARD_VOICE_PROGRAM?.trim() || null

const isThere = (id: VoiceModelId, f: ModelFile) => sizeOf(join(folder(id), f.name)) === f.bytes
const hasFiles = (id: VoiceModelId) => MODELS[id].files.every(f => isThere(id, f))
const isReady = (id: VoiceModelId) => hasFiles(id) && (!!standIn() || existsSync(server()))
const bytesOf = (id: VoiceModelId) => MODELS[id].files.reduce((sum, f) => sum + f.bytes, 0)
/** How much of a file is here, also while it is on its way. */
const got = (id: VoiceModelId, f: ModelFile) => Math.min(f.bytes, Math.max(...['', '.part', '.copy'].map(end => sizeOf(join(folder(id), f.name + end)))))
const gotAll = (id: VoiceModelId) => MODELS[id].files.reduce((sum, f) => sum + got(id, f), 0)
/** The very same file may be here already, from another program. There it is called by its checksum. */
const theirs = (id: VoiceModelId, f: ModelFile) => join(homedir(), '.cache', 'huggingface', 'hub', `models--${MODELS[id].repo.replace('/', '--')}`, 'blobs', f.sha256)
/** Or anywhere else on this Mac, see lookOnThisMac(): the places for each size. */
const seen = new Map<number, Set<string>>()
/** As big as the one that was meant, and yet another file. */
const wrong = new Set<string>()
/** The file as another program has it, whole and really on this disk: what only iCloud has would be a download too. */
function copyOf(id: VoiceModelId, f: ModelFile): { path: string; clone: boolean } | null {
  for (const path of [theirs(id, f), ...(seen.get(f.bytes) ?? [])]) {
    try {
      const s = statSync(path)
      if (!wrong.has(path) && s.size === f.bytes && s.blocks * 512 > f.bytes / 2) return { path, clone: s.dev === statSync(homeDir()).dev }
    } catch {}
  }
  return null
}
/** The room it still needs. What lies on the same disk is cloned, which takes no time and no room. */
const toCome = (id: VoiceModelId) => MODELS[id].files.reduce((sum, f) => sum + (copyOf(id, f)?.clone ? 0 : f.bytes - got(id, f)), 0)

/** What the last search found, and when: kept, so that the list is right at once and this Mac isn't searched all the time. `open`: everything
 *  that needs no permission. `guarded`: Downloads, Documents and Desktop. */
interface Looked { open: number; guarded: number; places: string[] }
const lookedFile = () => join(base(), 'seen.json')
let looked: Looked | null = null
const remember = (path: string) => {
  const size = sizeOf(path)
  if (size) seen.set(size, (seen.get(size) ?? new Set()).add(path))
}
function lastLook(): Looked {
  if (looked) return looked
  looked = { open: 0, guarded: 0, places: [] }
  try {
    const k = JSON.parse(readFileSync(lookedFile(), 'utf8')) as Partial<Looked>
    looked = { open: Number(k.open) || 0, guarded: Number(k.guarded) || 0, places: (k.places ?? []).filter(x => typeof x === 'string') }
  } catch {}
  looked.places.forEach(remember)
  return looked
}
function lookedNow(part: 'open' | 'guarded'): void {
  looked = { ...lastLook(), [part]: Date.now(), places: [...seen.values()].flatMap(x => [...x]) }
  try {
    mkdirSync(base(), { recursive: true })
    writeFileSync(`${lookedFile()}.part`, JSON.stringify(looked))
    renameSync(`${lookedFile()}.part`, lookedFile())
  } catch {}
}

const DAY = 24 * 60 * 60_000
let search: { at: number; first: boolean; over: Promise<void> } | null = null
let guarded = false
/** Only the very first time, and not for long: after that the list is known, and a new look goes on unseen. */
export const isLooking = (): boolean => !!search?.first && Date.now() - search.at < 40_000
/** Looks for the models everywhere on this Mac, when it hasn't for so long. The window asks for it when it shows them, as often as it likes.
 *  `all`: also where macOS asks for a permission, which the setup doesn't do to anybody, only the list of all models. */
export function lookOnThisMac(all = false, age = DAY): void {
  if (isCloud()) return
  const last = lastLook()
  const sizes = [...new Set(IDS.flatMap(id => MODELS[id].files.map(f => f.bytes)))]
  if (!search && Date.now() - last.open >= age) {
    const over = findBySize(sizes, remember, 'open').then(() => {
      lookedNow('open')
      search = null
    })
    search = { at: Date.now(), first: !last.open, over }
  }
  if (!all || guarded || Date.now() - last.guarded < DAY) return
  guarded = true
  // Nobody waits for this one: what macOS asks may never be answered.
  void (search?.over ?? Promise.resolve()).then(() => findBySize(sizes, remember, 'guarded')).then(() => {
    lookedNow('guarded')
    guarded = false
  })
}

/** Which model speaks, and which ones somebody has asked for that aren't here yet: the next start goes on with those. */
interface Kept { chosen: VoiceModelId | null; getting: VoiceModelId[]; /** Which one VoiceStudio speaks with, when somebody chose that. */ studio?: StudioModel }
const keptFile = () => join(base(), 'chosen.json')
function kept(): Kept {
  let k: Partial<Kept> = {}
  try {
    k = JSON.parse(readFileSync(keptFile(), 'utf8')) as Partial<Kept>
  } catch {}
  return { chosen: isVoiceModel(k.chosen ?? '') ? k.chosen! : null, getting: (k.getting ?? []).filter(isVoiceModel), ...(inStudio(k.studio ?? '') ? { studio: k.studio! } : {}) }
}
function keep(more: Partial<Kept>): void {
  mkdirSync(base(), { recursive: true })
  writeFileSync(`${keptFile()}.part`, JSON.stringify({ ...kept(), ...more }))
  renameSync(`${keptFile()}.part`, keptFile())
}

// ---------------------------------------------------------------------------------------------- what VoiceStudio has already

/** The models that VoiceStudio can speak with too, and what it calls them. Who has one there needs no second copy for us. */
export const STUDIO_MODELS = { drama3: 'audiocpp-drama3', voxcpm2: 'voxcpm2' } as const satisfies Partial<Record<VoiceModelId, string>>
export type StudioModel = keyof typeof STUDIO_MODELS
const inStudio = (x: string): x is StudioModel => Object.hasOwn(STUDIO_MODELS, x)
/** VoiceStudio calls VoxCPM2 available as soon as it could run it, also before it is downloaded: this is its weights. */
const VOX_WEIGHTS = { at: 'models--openbmb--VoxCPM2', name: 'model.safetensors', most: 4e9 }
export function studioHasFiles(id: StudioModel): boolean {
  if (id !== 'voxcpm2') return true
  const at = join(homedir(), '.cache', 'huggingface', 'hub', VOX_WEIGHTS.at, 'snapshots')
  return existsSync(at) && readdirSync(at).some(x => sizeOf(join(at, x, VOX_WEIGHTS.name)) >= VOX_WEIGHTS.most)
}
/** The one VoiceStudio speaks with. Drama 3 until somebody chooses another one. */
export const studioModel = (): StudioModel => kept().studio ?? 'drama3'
/** Somebody chose VoiceStudio in our list, and didn't only have it from before. */
export const studioWanted = (): boolean => !isCloud() && !!kept().studio
export function chooseStudioModel(id: VoiceModelId): void {
  if (!inStudio(id)) throw new Error(`VoiceStudio can’t speak with ${MODELS[id].name} for Yappy.`)
  chooseVoiceModel(null)
  keep({ studio: id })
}

// ---------------------------------------------------------------------------------------------- what this Mac can have

/** Why this Mac can never have it. */
function tooWeak(id: VoiceModelId, m: Machine): string | null {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') return 'Needs a Mac with a chip from Apple.'
  if (parseFloat(m.macos) < OLDEST_MACOS) return `Needs macOS ${OLDEST_MACOS} or newer. This Mac has ${m.macos}.`
  const { needsGB } = MODELS[id]
  return m.memoryGB < needsGB ? `Needs a Mac with ${needsGB} GB of memory. This one has ${m.memoryGB} GB.` : null
}

/** Why it can't be downloaded now. Null: it can, or it is here already. */
function whyNot(id: VoiceModelId, m: Machine): string | null {
  const weak = tooWeak(id, m)
  if (weak || isReady(id) || isComing(id)) return weak
  // What the others that are on their way still need isn't free any more.
  const needs = (IDS.filter(x => x !== id && isComing(x)).reduce((sum, x) => sum + toCome(x), toCome(id)) + ROOM) / 1e9
  return m.freeGB < needs ? `Needs ${Math.ceil(needs)} GB of free space. There are ${Math.floor(m.freeGB)} GB.` : null
}

export function voiceModels(): VoiceModel[] {
  lastLook()
  goOn()
  const m = machine()
  const chosen = chosenVoiceModel()
  const all = IDS.map((id): VoiceModel => {
    const { name, maker, about, languages, needsGB, takesGB, credit } = MODELS[id]
    const why = whyNot(id, m)
    const problem = isComing(id) ? null : (problems.get(id) ?? null)
    const state = isReady(id) ? 'ready' : isComing(id) ? 'loading' : problem ? 'problem' : 'none'
    return { id, name, maker, about, languages, bytes: bytesOf(id), needsGB, takesGB, credit, can: !why, why, recommended: false, state, share: state === 'ready' ? 1 : Math.min(0.99, gotAll(id) / bytesOf(id)), problem: state === 'problem' ? problem : null, chosen: id === chosen, here: state !== 'ready' && MODELS[id].files.every(f => isThere(id, f) || !!copyOf(id, f)) }
  })
  const from = (x: VoiceModel) => MODELS[x.id].bestFrom ?? Infinity
  const best = all.filter(x => x.can && from(x) <= m.memoryGB).sort((a, b) => from(b) - from(a))[0]
  if (best) best.recommended = true
  return all
}

/** The model that speaks the videos. Null: none was chosen, or it isn't here any more. */
export function chosenVoiceModel(): VoiceModelId | null {
  if (isCloud()) return null
  const { chosen } = kept()
  return chosen && isReady(chosen) && !tooWeak(chosen, machine()) ? chosen : null
}

export function chooseVoiceModel(id: VoiceModelId | null): void {
  if (id) {
    const weak = tooWeak(id, machine())
    if (weak) throw new Error(weak)
    if (!isReady(id)) throw new Error(`${MODELS[id].name} isn’t on this Mac yet.`)
  }
  // Never in the middle of a sentence: that video would lose its voice. The next sentence, or the rest after it, ends the program then.
  if (id !== kept().chosen && !speaking) void stopVoiceProgram()
  // What failed before isn't wanted any more: it would come by itself at the next start, and take the voice over.
  keep({ chosen: id, getting: kept().getting.filter(x => x !== id && isComing(x)) })
}

// ---------------------------------------------------------------------------------------------- getting them

interface Coming { stop: AbortController; over: Promise<void> }
const coming = new Map<VoiceModelId, Coming>()
const problems = new Map<VoiceModelId, string>()
const isComing = (id: VoiceModelId) => coming.get(id)?.stop.signal.aborted === false
/** How long it waits before it goes on after a line that broke. Tests don't wait. */
export const breath = { ms: 5000 }

const sayWhy = (why: string): string =>
  /ENOSPC|no space/i.test(why) ? 'There is not enough free space on this Mac.'
  : /another file|too big/.test(why) ? 'What came was not the right file, so it was thrown away. Try again later.'
  : /answers \d/.test(why) ? 'The place it comes from doesn’t answer right now. Try again later.'
  : 'The download stopped. Check the internet connection and try again.'

/** Downloads it and chooses it when it is there. Throws a plain sentence when this Mac can't have it. */
export function getVoiceModel(id: VoiceModelId): void {
  if (isComing(id)) return
  if (isReady(id)) return chooseVoiceModel(id)
  const why = whyNot(id, machine())
  if (why) throw new Error(why)
  problems.delete(id)
  keep({ getting: [...kept().getting.filter(x => x !== id), id] })
  const stop = new AbortController()
  const before = coming.get(id)?.over
  const over = (async () => {
    // One that was just stopped may still be putting its things away.
    await before
    try {
      await fetchAll(id, stop.signal)
      stop.signal.throwIfAborted()
      chooseVoiceModel(id)
    } catch (err) {
      if (stop.signal.aborted) return throwAway(id)
      const why = err instanceof Error ? err.message : String(err)
      console.error(`${MODELS[id].name} couldn't be downloaded: ${why}`)
      problems.set(id, sayWhy(why))
    } finally {
      if (coming.get(id)?.stop === stop) coming.delete(id)
    }
  })()
  coming.set(id, { stop, over })
}

/** What was on its way when the studio ended. Looked at once, when the window asks for the first time. */
let wentOn = false
function goOn(): void {
  if (wentOn || isCloud()) return
  wentOn = true
  const { chosen, getting } = kept()
  // After an update of the app only the program may be missing, because it needs a newer one.
  const again = chosen && hasFiles(chosen) && !isReady(chosen) ? [chosen] : []
  for (const id of new Set([...again, ...getting])) {
    try {
      getVoiceModel(id)
    } catch (err) {
      problems.set(id, (err as Error).message)
    }
  }
}

async function fetchAll(id: VoiceModelId, signal: AbortSignal): Promise<void> {
  const came = () => gotAll(id) + (existsSync(server()) ? PROGRAM.bytes : sizeOf(`${programFolder()}.tar.gz.part`))
  for (;;) {
    const before = came()
    try {
      await getProgram()
      for (const f of MODELS[id].files) if (!isThere(id, f)) await getFile(id, f, signal)
      return
    } catch (err) {
      // 20 GB rarely come without a break. As long as something new has come, it goes on by itself.
      if (signal.aborted || came() <= before) throw err
      await new Promise(r => setTimeout(r, breath.ms))
    }
  }
}

async function getFile(id: VoiceModelId, f: ModelFile, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  const { repo, revision, folder: at } = MODELS[id]
  const to = join(folder(id), f.name)
  mkdirSync(folder(id), { recursive: true })
  // It may have come here since the last look. A few seconds now are better than gigabytes for nothing.
  if (!copyOf(id, f)) lookOnThisMac(false, 10 * 60_000)
  await search?.over
  signal.throwIfAborted()
  for (let copy = copyOf(id, f); copy; copy = copyOf(id, f)) {
    try {
      // Not Node's own copyFile: on macOS 27 it makes a real copy, whatever it is asked for. From another disk this makes one too.
      await run('/bin/cp', ['-c', copy.path, `${to}.copy`], { timeoutMs: 600_000, signal })
      if ((await sha256(`${to}.copy`)) === f.sha256) return renameSync(`${to}.copy`, to)
    } catch {}
    rmSync(`${to}.copy`, { force: true })
    signal.throwIfAborted()
    wrong.add(copy.path)
  }
  await download(to, { url: `https://huggingface.co/${repo}/resolve/${revision}/${at}${f.name}`, sha256: f.sha256, most: f.bytes, signal })
}

let program_: Promise<void> | null = null
/** Every model needs the program, so it is the same for all that ask at the same time. */
function getProgram(): Promise<void> {
  if (standIn() || existsSync(server())) return Promise.resolve()
  return (program_ ??= (async () => {
    mkdirSync(base(), { recursive: true })
    const pack = await download(`${programFolder()}.tar.gz`, { url: PROGRAM.url, sha256: PROGRAM.sha256, most: PROGRAM.bytes })
    const half = `${programFolder()}.part`
    rmSync(half, { recursive: true, force: true })
    mkdirSync(half)
    // The server is all we use of it. Its other programs would be 60 MB more.
    await run('/usr/bin/tar', ['-xzf', pack, '-C', half, './audiocpp_server', './model_specs', './LICENSE'], { timeoutMs: 120_000 })
    for (const f of readdirSync(base())) if (f.startsWith('audio.cpp-') && join(base(), f) !== half) rmSync(join(base(), f), { recursive: true, force: true })
    renameSync(half, programFolder())
  })().finally(() => (program_ = null)))
}

/** Without any model the program isn't needed either. */
function throwAway(id: VoiceModelId): void {
  rmSync(folder(id), { recursive: true, force: true })
  if (!program_ && existsSync(base()) && !IDS.some(x => hasFiles(x) || isComing(x))) for (const f of readdirSync(base())) if (f.startsWith('audio.cpp-')) rmSync(join(base(), f), { recursive: true, force: true })
}

/** Deletes its files again, and stops a download. The person's voice stays: it doesn't belong to a model. */
export function dropVoiceModel(id: VoiceModelId): void {
  coming.get(id)?.stop.abort()
  problems.delete(id)
  if (program?.id === id) void stopVoiceProgram()
  throwAway(id)
  const { chosen, getting } = kept()
  keep({ chosen: chosen === id ? null : chosen, getting: getting.filter(x => x !== id) })
}

// ---------------------------------------------------------------------------------------------- the program that speaks

interface Program { id: VoiceModelId; p: ChildProcess; url: string; over: Promise<void>; said: string }
let program: Program | null = null
let resting: NodeJS.Timeout | undefined
/** Sentences that are being spoken right now. */
let speaking = 0
/** So long after the last sentence it is ended: until then it holds the memory of the whole model. Tests have a shorter one. */
export const rest = { ms: 120_000 }
/** One sentence, with loading the model before the first one. */
const LONGEST = 290_000

/** The program doesn't notice when we are gone, and would hold up to 20 GB for ever. So a small watcher sits in front of it: it reads from
 *  us, and when nothing more can come, however that happened, it ends the program. */
const WATCHED = 'exec 3<&0; "$@" 3<&- & p=$!; (cat <&3 >/dev/null; kill -9 $p) 2>/dev/null & exec 3<&-; wait $p'

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const s = createServer().on('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo
      s.close(() => resolve(port))
    })
  })

async function start(id: VoiceModelId): Promise<Program> {
  const port = await freePort()
  const { family, files, loadedWith } = MODELS[id]
  const config = join(base(), 'server.json')
  writeFileSync(config, JSON.stringify({
    host: '127.0.0.1', port, backend: 'metal', device: 0, threads: 4, lazy_load: true, max_loaded_models: 1,
    models: [{ id: 'voice', family, path: join(folder(id), files[0]!.name), task: 'clon', mode: 'offline', ...(loadedWith ? { session_options: loadedWith } : {}) }],
  }))
  const other = standIn()
  const p = spawn('/bin/sh', ['-c', WATCHED, 'sh', ...(other ? [process.execPath, other] : [server()]), '--config', config, '--no-ui'], {
    // It looks for its descriptions of the models where it is started. None of our own keys and names go along.
    cwd: other ? base() : programFolder(), env: { PATH: fullPath(), HOME: homedir(), TMPDIR: tmpdir(), LANG: 'en_US.UTF-8' }, stdio: ['pipe', 'ignore', 'pipe'],
  })
  const now: Program = { id, p, url: `http://127.0.0.1:${port}`, said: '', over: new Promise(r => p.on('exit', () => r()).on('error', () => r())) }
  p.stderr!.on('data', (d: Buffer) => (now.said = (now.said + d.toString()).slice(-3000)))
  p.stdin!.on('error', () => {})
  // It never keeps the studio from ending.
  for (const x of [p, p.stdin, p.stderr] as unknown as { unref?: () => void }[]) x.unref?.()
  void now.over.then(() => program === now && (program = null))
  return now
}

/** Waits until it answers. The model itself is only loaded with the first sentence. */
async function answers(w: Program, signal: AbortSignal): Promise<void> {
  let gone = false
  void w.over.then(() => (gone = true))
  for (let k = 0; k < 150; k++) {
    signal.throwIfAborted()
    if (gone) break
    if (await fetch(`${w.url}/health`, { signal: AbortSignal.timeout(2000) }).then(r => (void r.body?.cancel(), r.ok), () => false)) return
    await new Promise(r => setTimeout(r, 200))
  }
  throw new Error(`it doesn't start: ${w.said.trim().split('\n').at(-1) ?? ''}`)
}

/** Ends it now, and with that gives the memory back. */
export function stopVoiceProgram(): Promise<void> {
  const w = program
  program = null
  clearTimeout(resting)
  w?.p.stdin!.end()
  return w?.over ?? Promise.resolve()
}

/** Lets the model speak one text and gives back the sound, a WAV file. Whoever asks waits for one before the next: see speak() in voice.ts, which
 *  also only listens to a sentence with Whisper when it is finished. */
export async function askVoiceModel(id: VoiceModelId, what: object, signal?: AbortSignal): Promise<Buffer> {
  clearTimeout(resting)
  speaking++
  const late = AbortSignal.any([AbortSignal.timeout(LONGEST), ...(signal ? [signal] : [])])
  try {
    // Never two at once: they would fill the memory.
    if (program && program.id !== id) await stopVoiceProgram()
    let w = program
    if (!w) {
      w = program = await start(id)
      await answers(w, late)
    }
    const res = await fetch(`${w.url}/v1/audio/speech`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'voice', response_format: 'json', ...what }), signal: late })
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).replace(/\s+/g, ' ').slice(0, 200)}`)
    const { audio } = (await res.json()) as { audio?: string }
    const sound = Buffer.from(audio ?? '', 'base64')
    if (sound.toString('latin1', 0, 4) !== 'RIFF') throw new Error('it sent something that isn’t sound')
    clearTimeout(resting)
    ;(resting = setTimeout(() => void stopVoiceProgram(), rest.ms)).unref()
    return sound
  } catch (err) {
    // Also when somebody has stopped the video: it would go on with the sentence by itself.
    void stopVoiceProgram()
    if (signal?.aborted) throw new Error('Cancelled')
    throw new Error(`${MODELS[id].name} couldn’t speak: ${(err as Error).message}`)
  } finally {
    speaking--
  }
}
