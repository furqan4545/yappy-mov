// The studio voice. From the first note a copy of the person's voice is made, once they have said yes. After that every
// note is spoken again in that voice, and what was spoken is heard again before it is used.
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homeDir } from '../config.ts'
import type { Word } from '../types.ts'
import { envelope, quantile, readSamples, readWav, HOP, type Samples } from './audio.ts'
import { writeWav } from './cut.ts'
import { hear, isPacked, joinWords, type Heard } from './listen.ts'
import { measureTone } from './tone.ts'
import { MODELS, chosenVoiceModel } from '../voice-models.ts'
import { engineOf, findEngine, findService, studioVoice, type EngineId } from './voice-engines.ts'
import { BETWEEN, chain, finishVoice, trimTake } from './voice-finish.ts'
import { checkWords, speakable, spokenText, type Check } from './voice-words.ts'

export interface Speaker {
  id: string
  name: string
  engine: EngineId
  /** What the voice is called at the engine. */
  profile: string
  made: string
  agreedAt: string
  /** As in Heard: "en". */
  language: string
  /** It was in VoiceStudio before us, so it isn't ours to delete there. */
  taken?: boolean
}

export interface Agreed {
  agreedAt: string
  /** The sentence that was agreed to. */
  what: string
  engine: EngineId
}

export interface VoiceState {
  /** off: nobody has said yes yet. none: there was a yes, but no note to make it from. unavailable: see `reason`. */
  state: 'off' | 'none' | 'making' | 'ready' | 'unavailable'
  name: string | null
  engine: EngineId | null
  /** One plain sentence. Null when there is nothing to say. */
  reason: string | null
  made: string | null
  /** When the yes was given, or null. No voice is made without it. */
  agreedAt: string | null
  /** Off: the sentence the yes belongs to. */
  ask: string | null
  /** A voice that is already in VoiceStudio and can be taken with takeVoice(), instead of making a new one. */
  offer: { profile: string; name: string } | null
}

const STAYS = 'Yappy.mov makes a copy of my voice from my first voice note and speaks my videos with it. The copy stays on this computer, and I can delete it at any time.'
/** What somebody says yes to. */
export const ASK: Record<EngineId, string> = {
  local: STAYS,
  voicestudio: STAYS,
  fish: 'Yappy.mov makes a copy of my voice from my first voice note and speaks my videos with it. The copy is kept privately at Fish Audio, and I can delete it at any time.',
}

/** One folder for the owner of this computer. In our cloud studio everybody has their own. */
const folder = (owner?: string): string => join(homeDir(), 'voice', owner === undefined ? '' : createHash('sha256').update(owner).digest('hex').slice(0, 32))
const readFile = <T>(file: string): T | null => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return null
  }
}
function saveFile(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 1), { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}

/** Two voices may lie here: the one for the models on this computer, and the one that VoiceStudio or Fish Audio speaks with. Choosing a model
 *  takes nothing away, so whoever goes back to what they had before finds it as it was. */
const LOCAL = 'local.json'
const SERVICE = 'speaker.json'
const saved = (owner: string | undefined, file: string): Speaker | null => readFile<Speaker>(join(folder(owner), file))
/** In our cloud studio nobody has a model of their own. */
const withModel = (owner?: string): boolean => owner === undefined && !!chosenVoiceModel()

/** Who speaks the next video. Null: nobody yet. Then the next note makes the voice first, also when there was another one before. */
export const speaker = (owner?: string): Speaker | null => saved(owner, withModel(owner) ? LOCAL : SERVICE)
/** Somebody chose a model and hasn't sent a note since: the voice from before, which goes on until the new one is made. */
const before = (owner?: string): Speaker | null => (withModel(owner) ? saved(owner, SERVICE) : null)
/** For the window: who speaks as things are now. */
export const speaksNow = (): Speaker | null => speaker() ?? before()
export const agreed = (owner?: string): Agreed | null => readFile<Agreed>(join(folder(owner), 'agreed.json'))

/** What speaks when no model is chosen: what a voice was made with, or what would make one from the next note. Without a yes nothing does. */
export const otherEngine = async (): Promise<EngineId | null> => saved(undefined, SERVICE)?.engine ?? (agreed() ? (await findService()).engine?.id : null) ?? null

/** Remembers the yes, with the time and the sentence it was given for. */
export async function agree(owner?: string): Promise<Agreed> {
  const { engine } = await findEngine()
  const id = engine?.id ?? 'voicestudio'
  const yes: Agreed = { agreedAt: new Date().toISOString(), what: ASK[id], engine: id }
  saveFile(join(folder(owner), 'agreed.json'), yes)
  return yes
}

const making = new Map<string, AbortController>()

export async function voiceState(owner?: string): Promise<VoiceState> {
  deleteLeftovers().catch(() => {})
  const none = { name: null, engine: null, reason: null, made: null, agreedAt: null, ask: null, offer: null }
  const have = speaker(owner)
  // Whoever has a voice from before has said yes to it.
  const yes = agreed(owner) ?? before(owner)
  if (have) {
    const { engine, reason } = await findEngine(have.engine)
    return { ...none, state: engine ? 'ready' : 'unavailable', name: have.name, engine: have.engine, reason, made: have.made, agreedAt: have.agreedAt }
  }
  const { engine, reason } = await findEngine()
  if (making.has(folder(owner))) return { ...none, state: 'making', engine: engine?.id ?? null, reason: 'Your studio voice is being made.', agreedAt: yes?.agreedAt ?? null }
  // The name says that there is a voice, and only the model for it is gone.
  if (!engine) return { ...none, state: 'unavailable', name: saved(owner, LOCAL)?.name ?? null, reason, agreedAt: yes?.agreedAt ?? null }
  const offer = engine.id === 'voicestudio' && owner === undefined ? await studioVoice() : null
  // A yes for a voice that stays here is not a yes for sending it to somebody else.
  if (!yes || (engine.id === 'fish' && yes.engine !== 'fish')) return { ...none, state: 'off', engine: engine.id, ask: ASK[engine.id], offer }
  return { ...none, state: 'none', engine: engine.id, reason: offer ? `VoiceStudio already has the voice “${offer.name}”.` : 'Your studio voice is made from your next voice note.', agreedAt: yes.agreedAt, offer }
}

const isTime = (s: unknown): s is string => typeof s === 'string' && Number.isFinite(Date.parse(s))
const NO_YES = 'No voice is made without a yes.'

/** Uses a voice that is in VoiceStudio already: the `offer` of voiceState(). */
export function takeVoice(o: { profile: string; name: string; agreedAt: string; language?: string; owner?: string }): Speaker {
  if (!isTime(o.agreedAt)) throw new Error(NO_YES)
  const s: Speaker = { id: randomUUID(), name: o.name, engine: 'voicestudio', profile: o.profile, made: new Date().toISOString(), agreedAt: o.agreedAt, language: o.language ?? 'en', taken: true }
  saveFile(join(folder(o.owner), 'speaker.json'), s)
  return s
}

const SHORTEST = 12
const LONGEST = 25
const FILLER = /^(um+|uh+|erm*|hmm+|ah+|äh+m*|ehm*)$/

/** The best 12 to 25 seconds of somebody talking on: whole sentences, no long breaks, no "um", as little noise as possible. */
export function bestStretch(words: Word[], voice: Samples): { from: number; to: number; words: Word[] } | null {
  const env = envelope(voice)
  const gap = (k: number) => (k <= 0 || k >= words.length ? 9 : words[k]!.start - words[k - 1]!.end)
  const ends = (k: number) => /[.!?…。？！]["'”’)]*$/.test(words[k]!.text)
  let best: { from: number; to: number; words: Word[] } | null = null
  let top = -Infinity
  for (let a = 0; a < words.length; a++) {
    const begins = a === 0 || ends(a - 1)
    if (!begins && gap(a) < 0.25) continue
    let hums = 0
    let quiet = 0
    for (let b = a; b < words.length; b++) {
      const between = b > a ? gap(b) : 0
      const long = words[b]!.end - words[a]!.start
      if (between > 1.2 || long > LONGEST) break
      quiet += Math.max(0, between - 0.4)
      if (FILLER.test(words[b]!.text.toLowerCase().replace(/[^\p{L}]/gu, ''))) hums++
      if (long < SHORTEST || (gap(b + 1) < 0.12 && b < words.length - 1)) continue
      const level = env.subarray(Math.floor(words[a]!.start / HOP), Math.ceil(words[b]!.end / HOP))
      // How far the voice stands out of the room.
      const clear = Math.min(45, quantile(level, 0.9) - quantile(level, 0.05))
      const score = clear - hums * 4 - quiet * 3 - Math.abs(long - 18) * 0.4 + (begins ? 4 : 0) + (ends(b) ? 4 : 0)
      if (score > top) {
        top = score
        const room = (g: number) => Math.min(0.15, Math.max(0, g / 2))
        best = { from: Math.max(0, words[a]!.start - room(a ? gap(a) : 0.3)), to: Math.min(voice.data.length / voice.rate, words[b]!.end + room(gap(b + 1))), words: words.slice(a, b + 1) }
      }
    }
  }
  return best
}

/**
 * Makes the copy of the voice. `sample` is the cleaned recording (voice.wav), `transcript` its words with their times.
 * Throws a plain sentence when it can't; the video then keeps the recorded voice and the next note is tried.
 */
export async function makeSpeaker(o: { sample: string; transcript: Word[]; agreedAt: string; language?: string; name?: string; owner?: string; signal?: AbortSignal }): Promise<Speaker> {
  if (!isTime(o.agreedAt)) throw new Error(NO_YES)
  const dir = folder(o.owner)
  if (making.has(dir)) throw new Error('Your studio voice is already being made.')
  const stop = new AbortController()
  const signal = o.signal ? AbortSignal.any([stop.signal, o.signal]) : stop.signal
  making.set(dir, stop)
  const part = join(dir, 'sample.part.wav')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  try {
    const { engine, reason } = await findEngine()
    if (!engine) throw new Error(reason)
    const voice = await readSamples(o.sample, part, 48_000)
    const best = bestStretch(o.transcript, voice)
    if (!best) throw new Error('For a studio voice, talk for at least 12 seconds without a long break.')
    const cut = voice.data.slice(Math.round(best.from * voice.rate), Math.round(best.to * voice.rate))
    writeWav(part, { rate: voice.rate, data: cut })
    const language = o.language ?? 'en'
    const transcript = joinWords(best.words.map(w => w.text), isPacked(language))
    // The service doesn't learn whose voice it is.
    const profile = await engine.make({ sample: part, transcript, name: `Yappy.mov voice (${MODELS[engine.model ?? 'drama3'].name})`, language, signal })
    // Taken back while it was being made.
    if (stop.signal.aborted) {
      await remove(engine.id, profile)
      throw new Error('Cancelled')
    }
    // On this computer it lies with its words already.
    if (engine.id !== 'local') renameSync(part, join(dir, 'sample.wav'))
    const made: Speaker = { id: randomUUID(), name: o.name?.trim() || before(o.owner)?.name || 'My voice', engine: engine.id, profile, made: new Date().toISOString(), agreedAt: o.agreedAt, language }
    saveFile(join(dir, engine.id === 'local' ? LOCAL : SERVICE), made)
    return made
  } catch (err) {
    // The note was too short, for example. Then the voice from before speaks this one too, if it can.
    const old = signal.aborted ? null : before(o.owner)
    if (!old || !(await findEngine(old.engine)).engine) throw err
    console.error(`No new voice yet: ${(err as Error).message}`)
    return old
  } finally {
    rmSync(part, { force: true })
    if (making.get(dir) === stop) making.delete(dir)
  }
}

interface Leftover {
  engine: EngineId
  profile: string
}

/** One list for everybody: whoever is gone doesn't come back to ask. */
const leftovers = () => join(folder(), 'to-delete.json')

/** Deletes a voice at the service. When that isn't there right now, it is remembered and deleted as soon as it is. */
async function remove(engine: EngineId, profile: string): Promise<boolean> {
  try {
    await engineOf(engine).forget(profile)
    return true
  } catch {
    const file = leftovers()
    saveFile(file, [...(readFile<Leftover[]>(file) ?? []).filter(x => x.profile !== profile), { engine, profile }])
    return false
  }
}

let cleaning = false
async function deleteLeftovers(): Promise<void> {
  const file = leftovers()
  const list = readFile<Leftover[]>(file)
  if (cleaning || !list?.length) return
  cleaning = true
  try {
    const left: Leftover[] = []
    for (const x of list) if (!(await findEngine(x.engine)).engine || !(await engineOf(x.engine).forget(x.profile).then(() => true, () => false))) left.push(x)
    if (left.length) saveFile(file, left)
    else rmSync(file, { force: true })
  } finally {
    cleaning = false
  }
}

/** Forgets the voice, its sample and the yes, here and at the service. `gone`: false when the service has to be told later. */
export async function forgetSpeaker(owner?: string): Promise<{ gone: boolean }> {
  const dir = folder(owner)
  making.get(dir)?.abort()
  const all = [LOCAL, SERVICE].map(f => saved(owner, f))
  for (const f of [LOCAL, SERVICE, 'agreed.json', 'sample.wav', 'sample.part.wav']) rmSync(join(dir, f), { force: true })
  if (owner !== undefined) rmSync(dir, { recursive: true, force: true })
  let gone = true
  // A voice that was in VoiceStudio before us stays there.
  for (const have of all) if (have && !have.taken && !(await remove(have.engine, have.profile))) gone = false
  return { gone }
}

export interface SpeakInput {
  /** The work folder of the video. Finished parts are kept there, so an interrupted video doesn't speak them again. */
  dir: string
  parts: string[]
  /** One of our tone words, put before every part that has none of its own: "confident". */
  tone?: string
  speaker: Speaker
  /** Of the script, when it isn't the speaker's own. */
  language?: string
  signal?: AbortSignal
  onPart?: (done: number, all: number) => void
  /** Hears a take. Replaced by a stand-in in tests. */
  hear?: typeof hear
}

const TAKES = 3
/** With more wrong words than this the recorded voice is better. One name that Whisper can't spell doesn't count as that. */
const tooWrong = (c: Check, language: string): boolean => c.errors > 2 && c.share > (isPacked(language) ? 0.25 : 0.12)

interface Take {
  file: string
  check: Check
}

let line: Promise<unknown> = Promise.resolve()
/** Speech models fill the whole memory: never two at once. */
function alone<T>(job: () => Promise<T>): Promise<T> {
  const mine = line.then(job, job)
  line = mine.catch(() => {})
  return mine
}

/** The line that VoiceStudio and Fish Audio want to see: both speak with Drama 3. */
export const DRAMA_CREDIT = MODELS.drama3.credit

/** Speaks the script in the copied voice, hears it again, and gives back the finished sound with the time of every word. `credit`: the line that
 *  the model which spoke wants to see, if any. Another one may be chosen in the window while this is going on. */
export async function speak(o: SpeakInput): Promise<{ file: string; heard: Heard; credit: string | null }> {
  const parts = o.parts.map(p => speakable(o.tone && !/^\s*\[/.test(p) ? `[${o.tone}] ${p}` : p)).filter(p => /[\p{L}\p{N}]/u.test(spokenText(p)))
  if (!parts.length) throw new Error('There is nothing to say.')
  const language = o.language ?? o.speaker.language
  const { engine, reason } = await findEngine(o.speaker.engine)
  if (!engine) throw new Error(reason)
  const credit = engine.model ? MODELS[engine.model].credit : DRAMA_CREDIT
  // Two languages can't be compared by their letters.
  const pace = engine.pace && (language === o.speaker.language ? await engine.pace(o.speaker.profile) : 0)
  const work = join(o.dir, 'say')
  mkdirSync(work, { recursive: true })

  return alone(async () => {
    const takes: Take[] = []
    for (const text of parts) {
      // The same voice sounds different with every model.
      const who = [o.speaker.profile, engine.model].filter(Boolean).join('/')
      const name = createHash('sha256').update(`${who}\n${language}\n${text}`).digest('hex').slice(0, 16)
      const file = join(work, `${name}.wav`)
      let best = existsSync(file) ? readFile<Check>(join(work, `${name}.json`)) : null
      for (let k = 1; !best?.ok && k <= TAKES; k++) {
        if (o.signal?.aborted) throw new Error('Cancelled')
        const raw = join(work, `${name}.raw.wav`)
        const take = join(work, `${name}.${k}.wav`)
        await engine.say({ text, profile: o.speaker.profile, language, out: raw, signal: o.signal })
        await trimTake(raw, take, o.signal, pace === undefined ? undefined : { text: spokenText(text), pace })
        const { words } = await (o.hear ?? hear)({ file: take, dir: work, name: `${name}.${k}`, language, signal: o.signal })
        const check = checkWords(text, words, language)
        if (check.notes.length) console.log(`${new Date().toISOString()} studio voice, take ${k}: ${check.notes.join('; ')}`)
        if (!best || check.errors < best.errors) {
          renameSync(take, file)
          saveFile(join(work, `${name}.json`), check)
          best = check
        }
        for (const x of [take, raw, join(work, `${name}.${k}.json`), join(work, `${name}.${k}.16.wav`)]) rmSync(x, { force: true })
      }
      if (tooWrong(best!, language)) {
        rmSync(file, { force: true })
        throw new Error('The studio voice didn’t say the words right.')
      }
      takes.push({ file, check: best! })
      o.onPart?.(takes.length, parts.length)
    }

    // The parts behind each other, then one finish for all of them, so nothing changes from part to part.
    const sounds = takes.map(t => readWav(t.file).data)
    const joined = chain(sounds, BETWEEN)
    const rough = join(work, 'joined.wav')
    const file = join(o.dir, 'spoken.wav')
    writeWav(rough, joined)
    await finishVoice(rough, file, o.signal)
    const words = takes.flatMap((t, k) => {
      const at = joined.at[k]!
      const over = sounds[k]!.length / joined.rate
      // A part ends right after its last word, so that word lasts until there: Whisper often lets go of it too early.
      return t.check.words.map((w, i, all) => ({ ...w, start: at + w.start, end: at + (i === all.length - 1 ? Math.max(w.end, Math.min(over - 0.1, w.end + 0.5)) : w.end) }))
    }).map((w, i): Word => ({ ...w, i }))
    const samples = await readSamples(file, join(work, 'spoken16.wav'))
    const heard: Heard = { language, seconds: joined.data.length / joined.rate, words, tone: measureTone(samples, words) }
    saveFile(join(o.dir, 'spoken.words.json'), heard)
    return { file, heard, credit }
  })
}
