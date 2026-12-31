// The places a voice can be copied and spoken: a model that was chosen in the window (voice-models.ts), VoiceStudio on this computer, or
// Fish Audio with a key of one's own.
import { randomInt, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { homeDir, isCloud } from '../config.ts'
import { MODELS, STUDIO_MODELS, askVoiceModel, chosenVoiceModel, knowsLanguage, studioHasFiles, studioModel, type StudioModel, type VoiceModelId } from '../voice-models.ts'
import { readSamples, readWav } from './audio.ts'
import { paceOf } from './voice-finish.ts'
import { spokenText } from './voice-words.ts'

export type EngineId = 'local' | 'voicestudio' | 'fish'

export interface Engine {
  id: EngineId
  /** Which model speaks, where there is more than one. */
  model?: VoiceModelId
  /** Makes a private copy of the voice in `sample` and gives back its name at the service. */
  make(o: { sample: string; transcript: string; name: string; language: string; signal?: AbortSignal }): Promise<string>
  /** Writes one spoken take to `out`. */
  say(o: { text: string; profile: string; language: string; out: string; signal?: AbortSignal }): Promise<void>
  /** How fast the person talks in the sample, see paceOf(). Not known where the sample isn't ours. */
  pace?(profile: string): number | Promise<number>
  /** Deletes the copy. Fine when it is already gone. */
  forget(profile: string): Promise<void>
}

const STUDIO = () => process.env.YAPPERBOARD_VOICESTUDIO?.trim() || 'http://localhost:3900'
const FISH = () => process.env.YAPPERBOARD_FISH?.trim() || 'https://api.fish.audio'

const limit = (ms: number, signal?: AbortSignal): AbortSignal => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms))
const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((ok, no) => {
    const stop = () => (clearTimeout(t), no(new Error('Cancelled')))
    const t = setTimeout(() => (signal?.removeEventListener('abort', stop), ok()), ms)
    if (signal?.aborted) return stop()
    signal?.addEventListener('abort', stop, { once: true })
  })

/** Sends it, and waits a little and tries again when the service is busy. */
async function send(url: string, init: () => RequestInit, ms: number, signal?: AbortSignal): Promise<Response> {
  for (let k = 0; ; k++) {
    const res = await fetch(url, { ...init(), signal: limit(ms, signal) })
    if (![409, 423, 429, 503].includes(res.status) || k === 3) return res
    await res.body?.cancel()
    await pause(3000 * (k + 1), signal)
  }
}

/** The service's own words go to the log, never the key. */
const said = async (res: Response): Promise<string> => `${res.status} ${(await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)}`

const save = async (res: Response, out: string): Promise<void> => {
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes.toString('latin1', 0, 4) !== 'RIFF') throw new Error('The studio voice sent something that isn’t sound.')
  writeFileSync(out, bytes)
}

/** VoiceStudio wants "English", not "en". */
export const languageName = (code: string): string => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? 'Auto'
  } catch {
    return 'Auto'
  }
}

/** How fast somebody talks in the sample that VoiceStudio keeps. 0 when it doesn't say: then a take stays as fast as it was spoken. */
const paces = new Map<string, number>()
async function studioPace(profile: string): Promise<number> {
  const known = paces.get(profile)
  if (known !== undefined) return known
  const dir = mkdtempSync(join(tmpdir(), 'yappy-pace-'))
  try {
    const at = `${STUDIO()}/profiles/${encodeURIComponent(profile)}`
    const { ref_text } = (await (await fetch(at, { signal: limit(8000) })).json()) as { ref_text?: string }
    const sound = await fetch(`${at}/audio`, { signal: limit(20_000) })
    if (!ref_text || !sound.ok) return 0
    writeFileSync(join(dir, 'sample'), Buffer.from(await sound.arrayBuffer()))
    const pace = paceOf(ref_text, await readSamples(join(dir, 'sample'), join(dir, 'sample.wav'), 48_000))
    paces.set(profile, pace)
    return pace
  } catch {
    return 0
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Drama 3 is what it always was: no `model`, because its pace and its credit are the usual ones. Another one is held back to the person's own pace. */
const voicestudio = (model: StudioModel = studioModel()): Engine => ({
  id: 'voicestudio',
  ...(model === 'drama3' ? {} : { model, pace: studioPace }),
  async make(o) {
    const form = new FormData()
    form.set('name', o.name)
    form.set('kind', 'clone')
    form.set('engine', STUDIO_MODELS[model])
    form.set('language', languageName(o.language))
    form.set('ref_text', o.transcript)
    form.set('ref_audio', new Blob([readFileSync(o.sample)], { type: 'audio/wav' }), 'sample.wav')
    const res = await send(`${STUDIO()}/profiles`, () => ({ method: 'POST', body: form }), 120_000, o.signal)
    if (!res.ok) throw new Error(`VoiceStudio couldn’t make the voice: ${await said(res)}`)
    const id = ((await res.json()) as { id?: string }).id
    if (!id) throw new Error('VoiceStudio didn’t say what the new voice is called.')
    return id
  },
  async say(o) {
    const form = new FormData()
    for (const [k, v] of Object.entries({ engine: STUDIO_MODELS[model], language: languageName(o.language), profile_id: o.profile, max_chunk_chars: '3000', text: MODELS[model].tones ? o.text : spokenText(o.text) })) form.set(k, v)
    const res = await send(`${STUDIO()}/generate`, () => ({ method: 'POST', body: form }), 280_000, o.signal)
    if (!res.ok) throw new Error(`VoiceStudio couldn’t speak: ${await said(res)}`)
    await save(res, o.out)
  },
  async forget(profile) {
    const res = await fetch(`${STUDIO()}/profiles/${encodeURIComponent(profile)}`, { method: 'DELETE', signal: limit(20_000) })
    if (!res.ok && res.status !== 404) throw new Error(`VoiceStudio couldn’t delete the voice: ${await said(res)}`)
  },
})

/** The key is only read, never asked for, shown or written down. */
function fishKey(): string | null {
  const env = process.env.FISH_AUDIO_API_KEY?.trim()
  if (env) return env
  const file = join(homeDir(), 'fish.key')
  return (existsSync(file) && readFileSync(file, 'utf8').trim()) || null
}

/** Why Fish Audio turned the key away, until the key changes or ten minutes have gone by. */
let refused: { key: string; why: string; at: number } | null = null

async function fishCall(path: string, init: RequestInit & { headers?: Record<string, string> }, ms: number, signal?: AbortSignal): Promise<Response> {
  const key = fishKey()
  if (!key) throw new Error('There is no Fish Audio key on this computer any more.')
  const res = await send(`${FISH()}${path}`, () => ({ ...init, headers: { ...init.headers, authorization: `Bearer ${key}` } }), ms, signal)
  if (res.status === 401 || res.status === 402) {
    const why = res.status === 401 ? 'Fish Audio doesn’t accept the key on this computer.' : 'There is no credit left at Fish Audio.'
    refused = { key, why, at: Date.now() }
    throw new Error(why)
  }
  return res
}

const fish: Engine = {
  id: 'fish',
  async make(o) {
    const form = new FormData()
    for (const [k, v] of Object.entries({ type: 'tts', title: o.name, train_mode: 'fast', visibility: 'private', texts: o.transcript })) form.set(k, v)
    form.set('voices', new Blob([readFileSync(o.sample)], { type: 'audio/wav' }), 'sample.wav')
    const res = await fishCall('/model', { method: 'POST', body: form }, 120_000, o.signal)
    if (!res.ok) throw new Error(`Fish Audio couldn’t make the voice: ${await said(res)}`)
    const made = (await res.json()) as { _id?: string; visibility?: string }
    if (!made._id) throw new Error('Fish Audio didn’t say what the new voice is called.')
    if (made.visibility !== 'private') {
      await fish.forget(made._id)
      throw new Error('Fish Audio didn’t keep the voice private, so it was deleted again.')
    }
    return made._id
  },
  async say(o) {
    // Without the right model in the header Fish Audio quietly takes another one.
    const body = JSON.stringify({ text: o.text, reference_id: o.profile, format: 'wav', sample_rate: 44_100, language: o.language, latency: 'normal' })
    const res = await fishCall('/v1/tts', { method: 'POST', body, headers: { 'content-type': 'application/json', model: 'drama-3' } }, 180_000, o.signal)
    if (!res.ok) throw new Error(`Fish Audio couldn’t speak: ${await said(res)}`)
    await save(res, o.out)
  },
  async forget(profile) {
    const res = await fishCall(`/model/${encodeURIComponent(profile)}`, { method: 'DELETE' }, 20_000)
    if (!res.ok && res.status !== 404) throw new Error(`Fish Audio couldn’t delete the voice: ${await said(res)}`)
  },
}

/** Where the voices for the models on this computer lie: for each a folder with the sample and its words, and nothing else. */
const localVoice = (profile: string) => join(homeDir(), 'voice', 'local', basename(profile))

/** Nothing is learned from the sample, and nothing is sent anywhere: the model listens to it again before every sentence. So one voice is good
 *  for all of the models, and nobody has to record again for another one. */
const local = (model: VoiceModelId | null): Engine => ({
  id: 'local',
  ...(model ? { model } : {}),
  async make(o) {
    const profile = randomUUID()
    mkdirSync(localVoice(profile), { recursive: true, mode: 0o700 })
    copyFileSync(o.sample, join(localVoice(profile), 'sample.wav'))
    writeFileSync(join(localVoice(profile), 'words.txt'), o.transcript, { mode: 0o600 })
    return profile
  },
  async say(o) {
    if (!model) throw new Error('No voice model is chosen.')
    const { name, tones, noWords, wantsLanguage, options } = MODELS[model]
    const language = o.language.toLowerCase().split('-')[0]!
    if (!knowsLanguage(model, language)) throw new Error(`${name} doesn’t speak ${languageName(o.language)}.`)
    writeFileSync(o.out, await askVoiceModel(model, {
      // The others would read the tone words aloud.
      input: tones ? o.text : spokenText(o.text),
      voice_ref: { type: 'path', path: join(localVoice(o.profile), 'sample.wav') },
      ...(noWords ? {} : { reference_text: readFileSync(join(localVoice(o.profile), 'words.txt'), 'utf8') }),
      ...(wantsLanguage ? { language } : {}),
      ...(options ? { options } : {}),
      // Another one each time: a wrong take would come out just as wrong again.
      seed: randomInt(2 ** 31),
    }, o.signal))
  },
  pace: profile => paceOf(readFileSync(join(localVoice(profile), 'words.txt'), 'utf8'), readWav(join(localVoice(profile), 'sample.wav'))),
  async forget(profile) {
    rmSync(localVoice(profile), { recursive: true, force: true })
  },
})

export const engineOf = (id: EngineId): Engine => (id === 'local' ? local(null) : id === 'fish' ? fish : voicestudio())

let looked: { at: number; url: string; has: StudioModel[] | null } | null = null
/** The models VoiceStudio can speak with right now. Null: it isn't open here. It is never started from here. */
export async function studioModels(): Promise<StudioModel[] | null> {
  if (isCloud()) return null
  const url = STUDIO()
  if (looked && looked.url === url && Date.now() - looked.at < 10_000) return looked.has
  let has: StudioModel[] | null = null
  try {
    if (!(await fetch(`${url}/health`, { signal: limit(4000) })).ok) throw new Error()
    const { backends } = (await (await fetch(`${url}/engines/tts`, { signal: limit(8000) })).json()) as { backends?: { id: string; available?: boolean }[] }
    has = (Object.keys(STUDIO_MODELS) as StudioModel[]).filter(id => backends?.some(b => b.id === STUDIO_MODELS[id] && b.available) && studioHasFiles(id))
  } catch {}
  looked = { at: Date.now(), url, has }
  return has
}
/** null when VoiceStudio is open here and can speak with the model that is wanted, else why not. */
async function studioProblem(): Promise<string | null> {
  const has = await studioModels()
  if (!has) return 'closed'
  const model = studioModel()
  return has.includes(model) ? null : `VoiceStudio is open, but ${model === 'drama3' ? 'Fish Audio ' : ''}${MODELS[model].name} isn’t installed in it.`
}

type Found = { engine: Engine; reason: null } | { engine: null; reason: string }

/** Which engine can be used right now, or why none. `only`: the one a voice was made with. A model that somebody has chosen comes first. */
export async function findEngine(only?: EngineId): Promise<Found> {
  const model = only && only !== 'local' ? null : chosenVoiceModel()
  if (model) return { engine: local(model), reason: null }
  if (only === 'local') return { engine: null, reason: 'The voice model isn’t on this computer any more. Videos keep the voice you recorded.' }
  return findService(only)
}

/** The same without the models of our own: what somebody already had. */
export async function findService(only?: EngineId): Promise<Found> {
  const studio = only === 'fish' ? 'closed' : await studioProblem()
  if (!studio) return { engine: voicestudio(), reason: null }
  const closed = 'VoiceStudio isn’t open on this computer. Until it is, videos keep the voice you recorded.'
  if (only === 'voicestudio') return { engine: null, reason: studio === 'closed' ? closed : studio }
  const key = fishKey()
  if (key && refused?.key === key && Date.now() - refused.at < 600_000) return { engine: null, reason: refused.why }
  if (key) return { engine: fish, reason: null }
  if (isCloud()) return { engine: null, reason: 'Our studio doesn’t have studio voices yet. Your own computer does.' }
  if (only === 'fish') return { engine: null, reason: 'The Fish Audio key isn’t on this computer any more. Videos keep the voice you recorded.' }
  return { engine: null, reason: studio === 'closed' ? 'A cloned voice needs a voice model. You can choose one in the settings of Yappy on your computer. Videos keep the voice you recorded.' : studio }
}

/** The Drama 3 voice somebody made in VoiceStudio before. With two of them nobody knows which is theirs, so none is offered. */
export async function studioVoice(): Promise<{ profile: string; name: string } | null> {
  try {
    const { voices } = (await (await fetch(`${STUDIO()}/v1/audio/voices`, { signal: limit(8000) })).json()) as { voices: { id: string; name: string; type: string }[] }
    const [v, second] = voices.filter(x => x.type === 'profile' && /drama ?3/i.test(x.name) && !/^(Yapperboard|Yappy\.mov) voice/.test(x.name))
    return v && !second ? { profile: v.id, name: v.name.replace(/\s*\(.*\)\s*$/, '') || v.name } : null
  } catch {
    return null
  }
}
