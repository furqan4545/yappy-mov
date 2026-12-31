// Step 1: clean up the voice, write down every word with its time, and measure how it was said.
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { modelsDir } from '../config.ts'
import { download, sizeOf } from '../download.ts'
import { ffmpeg, probe, run, which } from '../exec.ts'
import type { Word } from '../types.ts'
import { HOP, envelope, quantile, readSamples, type Samples } from './audio.ts'
import { measureTone, type Tone } from './tone.ts'

export interface Heard {
  language: string
  seconds: number
  words: Word[]
  tone: Tone
}

const MODEL = { file: 'ggml-large-v3-turbo-q5_0.bin', bytes: 574_041_195, sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin' }

export const speechModelReady = (): boolean => {
  const f = join(modelsDir(), MODEL.file)
  return existsSync(f) && statSync(f).size === MODEL.bytes
}

/** The speech model (574 MB) is downloaded once and kept. */
export function speechModel(onProgress?: (share: number) => void): Promise<string> {
  const file = join(modelsDir(), MODEL.file)
  if (speechModelReady()) return Promise.resolve(file)
  const timer = setInterval(() => onProgress?.(sizeOf(`${file}.part`) / MODEL.bytes), 500)
  return download(file, { url: MODEL.url, sha256: MODEL.sha256 }).finally(() => clearInterval(timer))
}

/** Takes the rumble, hiss and big level jumps out, and brings every voice to the same loudness. */
export async function cleanVoice(input: string, output: string, signal?: AbortSignal): Promise<void> {
  const chain = [
    'highpass=f=75',
    'afftdn=nr=10:nf=-38:tn=1',
    'equalizer=f=320:t=q:w=1.1:g=-2',
    'equalizer=f=3400:t=q:w=0.9:g=2',
    'acompressor=threshold=-22dB:ratio=3:attack=12:release=160:makeup=2',
    'deesser=i=0.25',
    'loudnorm=I=-16:TP=-2:LRA=9',
  ].join(',')
  await ffmpeg(['-i', input, '-vn', '-af', chain, '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', output], { signal })
}

interface WhisperToken {
  text: string
  /** When this piece of the word was finished being said, in hundredths of a second. -1 when unknown. */
  t_dtw?: number
}
interface WhisperJson {
  result?: { language?: string }
  transcription: { text: string; offsets: { from: number; to: number }; tokens?: WhisperToken[] }[]
}

/**
 * Reads Whisper's file. It cuts letters like 降 in the middle of their bytes, so the pieces are put together here
 * before they are read as text.
 */
export function readWhisper(bytes: Buffer): WhisperJson {
  const raw = JSON.parse(bytes.toString('latin1')) as WhisperJson
  const text = (s: string) => Buffer.from(s, 'latin1').toString('utf8')
  return {
    result: raw.result,
    transcription: raw.transcription.map(seg => {
      const tokens: WhisperToken[] = []
      let half = ''
      for (const t of seg.tokens ?? []) {
        half += t.text
        if (text(half).includes('\uFFFD')) continue
        tokens.push({ text: text(half), t_dtw: t.t_dtw })
        half = ''
      }
      return { text: text(seg.text), offsets: seg.offsets, tokens }
    }),
  }
}

/** Languages written without spaces between words. */
export const isPacked = (language: string): boolean => /^(zh|yue|ja|th|lo|km|my)\b/.test(language)

/** Whether a space belongs between two words: always, but in languages without spaces only between two English ones. */
export const spaced = (before: string, after: string, packed: boolean): boolean =>
  !packed || (/[\p{Script=Latin}\p{N}][,.!?;:'"’”)]*$/u.test(before) && /^['"“(]*[\p{Script=Latin}\p{N}]/u.test(after))

export const joinWords = (words: string[], packed: boolean): string => words.reduce((all, w, k) => all + (k && spaced(words[k - 1]!, w, packed) ? ' ' : '') + w, '')

/** Whisper gives these back as one long piece, so the words are found with the dictionary every Node has. */
function packedWords(seg: WhisperJson['transcription'][number], language: string): Anchored[] {
  const tokens = (seg.tokens ?? []).filter(t => t.text && !/^\[_/.test(t.text))
  const whole = tokens.map(t => t.text).join('')
  const starts = new Set([...new Intl.Segmenter(language, { granularity: 'word' }).segment(whole)].map(s => s.index))
  const out: Anchored[] = []
  let at = 0
  for (const t of tokens) {
    const word = t.text.trim()
    const time = (t.t_dtw ?? -1) >= 0 ? t.t_dtw! / 100 : (out[out.length - 1]?.last ?? seg.offsets.from / 1000)
    const last = out[out.length - 1]
    const mark = !/[\p{L}\p{N}]/u.test(word)
    if (word && last && (mark || !starts.has(at))) {
      last.text += word
      if (!mark) last.last = Math.max(last.last, time)
    } else if (word && !mark) out.push({ text: word, first: time, last: time })
    at += t.text.length
  }
  return out
}

/** A word with the two moments Whisper is sure about: when its first and its last piece had been said. */
export interface Anchored {
  text: string
  first: number
  last: number
}

/**
 * Reads the words. Whisper's own start and end times drift by up to a second, so only the times it gets by
 * lining the sound up with the text (t_dtw) are used.
 */
export function parseWhisper(json: WhisperJson): Anchored[] {
  const out: Anchored[] = []
  const language = json.result?.language ?? 'en'
  for (const seg of json.transcription) {
    const raw = seg.text
    const text = raw.trim()
    // Sounds in brackets, music notes and lone punctuation aren't words.
    if (!text || /^[\[(♪*].*[\])♪*]$/.test(text)) continue
    if (!/[\p{L}\p{N}]/u.test(text)) {
      const last = out[out.length - 1]
      if (last && /^[.,!?…;:。，！？、]+$/.test(text)) last.text += text
      continue
    }
    // One Japanese sentence in an English recording has no spaces either.
    const script = /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? 'ja' : /\p{Script=Han}/u.test(text) ? 'zh' : /\p{Script=Thai}/u.test(text) ? 'th' : null
    if (isPacked(language) || (script && text.length > 3)) {
      out.push(...packedWords(seg, isPacked(language) ? language : script!))
      continue
    }
    const said = (seg.tokens ?? []).filter(t => /[\p{L}\p{N}\p{M}\uFFFD]/u.test(t.text) && !/^\[_/.test(t.text) && (t.t_dtw ?? -1) >= 0).map(t => t.t_dtw! / 100)
    const first = said[0] ?? seg.offsets.from / 1000
    const last = said[said.length - 1] ?? seg.offsets.to / 1000
    const prev = out[out.length - 1]
    // Whisper splits "don't" into pieces that have no space in front.
    if (prev && !/^\s/.test(raw) && /^['’\-]/.test(text) && !/[.!?]$/.test(prev.text)) {
      prev.text += text
      prev.last = Math.max(prev.last, last)
      continue
    }
    out.push({ text, first, last })
  }
  // The moments must go forward.
  for (let k = 1; k < out.length; k++) {
    out[k]!.first = Math.max(out[k]!.first, out[k - 1]!.last)
    out[k]!.last = Math.max(out[k]!.last, out[k]!.first)
  }
  return out
}

/** Nobody needs longer than this for the first piece of a word, or lets the last one ring longer than that. */
const FIRST_PIECE = 0.6
const RINGING = 0.5

/** Turns the anchors into a start and an end for each word, using the real silences between them. */
export function placeWords(anchors: Anchored[], env: Float32Array, seconds: number): Word[] {
  const floor = quantile(env, 0.05)
  const loud = quantile(env, 0.95)
  const gate = Math.min(loud - 18, Math.max(loud - 34, floor + 0.35 * (loud - floor)))
  const words = anchors.map((a, i): Word => ({ i, text: a.text, start: 0, end: 0 }))
  /** Every quiet stretch between two moments. */
  const silences = (from: number, to: number): [number, number][] => {
    const a = Math.max(0, Math.round(from / HOP))
    const b = Math.min(env.length, Math.round(to / HOP))
    const all: [number, number][] = []
    let at = -1
    for (let k = a; k <= b; k++) {
      const quiet = k < b && env[k]! < gate
      if (quiet && at < 0) at = k
      if (!quiet && at >= 0) {
        if (k - at >= 9) all.push([at * HOP, k * HOP])
        at = -1
      }
    }
    return all
  }
  const length = (s: [number, number]) => s[1] - s[0]
  /** Longer than any gap inside a word, so somebody really stopped talking. */
  const PAUSE = 0.25
  if (!words.length) return words
  // The first word starts after the last pause before it, not at the tap on the button or a cough.
  const before = silences(0, anchors[0]!.first).filter(s => length(s) >= PAUSE).pop()
  const firstLoud = env.findIndex(v => v > gate) * HOP
  words[0]!.start = Math.max(0, anchors[0]!.first - FIRST_PIECE, Math.min(before ? before[1] : firstLoud, anchors[0]!.first) - 0.03)
  for (let k = 0; k < words.length; k++) {
    const next = anchors[k + 1]
    const from = anchors[k]!.last - 0.04
    if (!next) {
      // The last word rings out until it goes quiet.
      let end = Math.max(0, Math.round(anchors[k]!.last / HOP))
      while (end < env.length && env[end]! > gate) end++
      words[k]!.end = Math.min(seconds, anchors[k]!.last + RINGING, Math.max(end * HOP + 0.03, words[k]!.start + 0.08))
      break
    }
    const to = Math.max(from + 0.04, next.first - 0.02)
    const quiet = silences(from, to)
    if (quiet.length) {
      const longest = quiet.reduce((a, b) => (length(b) > length(a) ? b : a))
      // A tap or a cough in the middle of a pause belongs to neither word.
      const first = length(quiet[0]!) >= PAUSE ? quiet[0]! : longest
      const last = length(quiet[quiet.length - 1]!) >= PAUSE ? quiet[quiet.length - 1]! : longest
      words[k]!.end = Math.min(first[0] + 0.02, anchors[k]!.last + RINGING)
      words[k + 1]!.start = Math.max(last[1] - 0.02, next.first - FIRST_PIECE)
    } else {
      // Said without a pause: the next word starts right after the last piece of this one was finished. Looking for a
      // quieter spot lands inside the next word and takes its beginning away.
      const spot = Math.max(from, Math.min(anchors[k]!.last + 0.03, next.first))
      words[k]!.end = spot
      // In a cafe or a car no pause is ever quiet. What Whisper heard still says that somebody stopped talking.
      words[k + 1]!.start = Math.max(spot, next.first - FIRST_PIECE)
    }
    if (words[k]!.end < words[k]!.start + 0.03) words[k]!.end = words[k]!.start + 0.03
    if (words[k + 1]!.start < words[k]!.end) words[k + 1]!.start = words[k]!.end
  }
  return words
}

/** Whisper makes up a "thank you" over silence. Drop words that nothing was heard for. */
export function dropGhosts(words: Anchored[], env: Float32Array, seconds: number): Anchored[] {
  const loud = quantile(env, 0.95)
  return words.filter(w => {
    if (w.first > seconds + 0.1) return false
    const a = Math.max(0, Math.floor((w.first - 0.35) / HOP))
    const b = Math.min(env.length, Math.ceil((w.last + 0.1) / HOP))
    for (let k = a; k < b; k++) if (env[k]! > loud - 26) return true
    return false
  })
}

/** True when most of what can be heard has no words to it: a fan, a pocket, music. Whisper makes up a sentence for those. */
export function mostlyNoise(words: Word[], env: Float32Array): boolean {
  // Made-up words repeat themselves. Eight different ones are somebody talking, however loud the cafe around them is.
  const different = new Set(words.map(w => w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))).size
  if (different >= 8) return false
  // "Oh, oh, oh" is a song.
  if (different < 3) return true
  const loud = quantile(env, 0.95)
  let heard = 0
  for (const v of env) if (v > loud - 18) heard += HOP
  const said = words.reduce((t, w) => t + Math.min(0.6, w.end - w.start), 0)
  return said < heard * 0.3
}

/** What Whisper heard in one file, with every word in its place. */
export interface Hearing {
  language: string
  words: Word[]
  samples: Samples
  env: Float32Array
}

/** Writes down what is said in a clean voice file. `name` is what its two helper files in `dir` are called. */
export async function hear(o: { file: string; dir: string; name: string; small?: string; language?: string; prompt?: string; signal?: AbortSignal; onModel?: (share: number) => void }): Promise<Hearing> {
  const model = await speechModel(o.onModel)
  const whisper = which('whisper-cli')
  if (!whisper) throw new Error('whisper-cli is missing. Install it with: brew install whisper-cpp')
  const small = join(o.dir, o.small ?? `${o.name}.16.wav`)
  const samples = await readSamples(o.file, small)
  const out = join(o.dir, o.name)
  const args = ['-m', model, '-f', small, '-l', o.language ?? 'auto', '-ojf', '-of', out, '-ml', '1', '-sow', '-np', '-sns', '-nfa', '-dtw', 'large.v3.turbo', ...(o.prompt ? ['--prompt', o.prompt] : [])]
  await run(whisper, args, { timeoutMs: 600_000, signal: o.signal })
  const json = readWhisper(readFileSync(`${out}.json`))
  const env = envelope(samples)
  const seconds = samples.data.length / samples.rate
  return { language: json.result?.language ?? o.language ?? 'en', words: placeWords(dropGhosts(parseWhisper(json), env, seconds), env, seconds), samples, env }
}

/** Shows Whisper hesitations, so it writes them down too and they can be cut out. */
export const HUMS = 'Um, so, uh, I, I was like, you know, hmm.'

/** `known`: the language, when it isn't left to Whisper to find out. */
export async function listen(dir: string, voiceFile: string, signal?: AbortSignal, onModel?: (share: number) => void, known?: string): Promise<Heard> {
  const p = await probe(voiceFile)
  if (!p.hasAudio) throw new Error('That recording has no sound in it.')
  const clean = join(dir, 'voice.wav')
  await cleanVoice(voiceFile, clean, signal)
  const { language, words, samples, env } = await hear({ file: clean, dir, name: 'heard', small: 'voice16.wav', language: known, prompt: HUMS, signal, onModel })
  if (words.length < 3 || mostlyNoise(words, env)) throw new Error("There aren't enough words in that recording to make a video. Talk for a few seconds and try again.")
  const heard: Heard = { language, seconds: p.duration, words, tone: measureTone(samples, words) }
  writeFileSync(join(dir, 'heard.words.json'), JSON.stringify(heard, null, 1))
  return heard
}
