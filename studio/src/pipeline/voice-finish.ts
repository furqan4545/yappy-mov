// Makes a spoken take sound like a studio: long pauses out, a little faster, dry, full and at the usual loudness.
// Only ffmpeg, so it is the same on every computer.
import { rmSync } from 'node:fs'
import { ffmpeg } from '../exec.ts'
import { HOP, envelope, quantile, readWav, type Samples } from './audio.ts'
import { VOICE_LUFS, loudness } from './mix.ts'
import { writeWav } from './cut.ts'

/** The clone speaks a little slowly. This is the pace people keep listening to. */
export const PACE = 1.12
/** The longest silence inside a part. */
export const LONGEST_PAUSE = 0.18
/** The silence between two parts, and after the last word. */
export const BETWEEN = 0.3
const RATE = 48_000
/** The finish is tuned for a voice that comes in at this loudness. */
const WORKING_LUFS = -22.6

/** How many letters somebody says in a second, without the long silences. A figure is a whole word when it is spoken. */
export function paceOf(text: string, voice: Samples): number {
  const letters = (text.match(/\p{L}/gu)?.length ?? 0) + 4 * (text.match(/\p{N}/gu)?.length ?? 0)
  return letters / (cutPauses(voice).data.length / voice.rate)
}

/**
 * How much faster a take has to be, to be as fast as the person is in their own sample. Drama 3 speaks slowly and gets our usual PACE that way,
 * and never more. Others hurry in long sentences, up to a third faster than Drama 3, and are held back. A few words say little about a pace.
 */
export function tempoFor(text: string, take: Samples, own: number): number {
  const pace = paceOf(text, take)
  if (!pace || !own) return 1
  return Math.min(PACE, Math.max(0.8, (own / pace) ** Math.min(1, take.data.length / take.rate / 4)))
}

/** One take from the speech engine: 48 kHz mono, at our pace and loudness, with its long silences cut out. `own`: how fast the person talks,
 *  where the sample is ours. 0: nothing to compare it with. */
export async function trimTake(raw: string, out: string, signal?: AbortSignal, own?: { text: string; pace: number }): Promise<number> {
  const level = await loudness(raw, signal)
  if (level.lufs < -55) throw new Error('The studio voice came back silent.')
  let tempo = PACE
  if (own) {
    await ffmpeg(['-i', raw, '-vn', '-ac', '1', '-ar', String(RATE), '-c:a', 'pcm_s16le', out], { signal })
    tempo = tempoFor(own.text, readWav(out), own.pace)
  }
  await ffmpeg(['-i', raw, '-vn', '-af', `aresample=${RATE},atempo=${tempo.toFixed(3)},volume=${(WORKING_LUFS - level.lufs).toFixed(2)}dB,alimiter=limit=0.95:level=false:latency=true`, '-ac', '1', '-ar', String(RATE), '-c:a', 'pcm_s16le', out], { signal })
  const voice = cutPauses(readWav(out))
  writeWav(out, voice)
  return voice.data.length / voice.rate
}

/**
 * Where somebody is really talking, every 10 ms. The room can be heard in a pause too, only 25 dB under the voice, so it is
 * measured how loud it is here. Looked at twice, the second time only the hiss: that is where an f or an s begins.
 */
function talking(s: Samples): boolean[] {
  const lag = Math.max(1, Math.round(s.rate / 16_000))
  const hiss = new Float32Array(s.data.length)
  for (let i = 2 * lag; i < hiss.length; i++) hiss[i] = s.data[i]! - 2 * s.data[i - lag]! + s.data[i - 2 * lag]!
  const voice = quantile(envelope(s), 0.95)
  const over = [s.data, hiss].map(data => {
    const env = envelope({ rate: s.rate, data })
    const loud = quantile(env, 0.95)
    // Between the first and the last word: the empty start and end say nothing about the room.
    const inside = env.subarray(env.findIndex(v => v > loud - 20), env.findLastIndex(v => v > loud - 20) + 1)
    const room = Math.min(loud - 28, Math.max(loud - 45, quantile(inside, 0.1)))
    const gate = Math.max(voice - 40, room + Math.max(5, 0.27 * (loud - room)))
    return Array.from(env, (_, k) => {
      const near = env.subarray(Math.max(0, k - 2), k + 3)
      return near.reduce((a, b) => a + b, 0) / near.length > gate
    })
  })
  return over[0]!.map((v, k) => v || over[1]![k]!)
}

/** Shortens every silence that is longer than `longest`, from its middle, and takes the quiet off both ends. */
export function cutPauses(s: Samples, longest = LONGEST_PAUSE): Samples {
  const loud = talking(s)
  const from = loud.indexOf(true)
  if (from < 0) return s
  const to = loud.lastIndexOf(true)
  // More room after a word than before the next one: words ring out, they don't ring in.
  const after = longest * 0.6
  const before = longest - after
  const pieces: [number, number][] = []
  let start = Math.max(0, from * HOP - before)
  let quiet = -1
  for (let k = from; k <= to; k++) {
    if (!loud[k]) {
      if (quiet < 0) quiet = k
      continue
    }
    if (quiet >= 0 && (k - quiet) * HOP > longest) {
      pieces.push([start, quiet * HOP + after])
      start = k * HOP - before
    }
    quiet = -1
  }
  pieces.push([start, Math.min(s.data.length / s.rate, (to + 1) * HOP + after)])
  return join(s, pieces)
}

/** Puts pieces of one recording behind each other, with a tiny fade on both sides of every join. */
function join(s: Samples, pieces: [number, number][]): Samples {
  const cuts = pieces.map(([a, b]) => s.data.slice(Math.round(a * s.rate), Math.round(b * s.rate)))
  return { rate: s.rate, data: chain(cuts, 0, s.rate).data }
}

/** Joins parts with a silence between them. Also says where each one starts, in seconds. */
export function chain(parts: Float32Array[], pause: number, rate = RATE): Samples & { at: number[] } {
  const gap = Math.round(pause * rate)
  const fade = Math.round(rate * 0.006)
  const out = new Float32Array(parts.reduce((n, p) => n + p.length + gap, 0))
  const at: number[] = []
  let k = 0
  for (const p of parts) {
    at.push(k / rate)
    for (let i = 0; i < p.length; i++) out[k + i] = p[i]! * Math.min(1, (i + 1) / fade, (p.length - i) / fade)
    k += p.length + gap
  }
  return { rate, data: out, at }
}

/** The room behind the voice goes, body and air come, sharp s-sounds are held back, and the level is evened out. */
const STUDIO = [
  'highpass=f=70',
  // Turns the end of a word down gently, so the room it was recorded in isn't heard ringing on.
  'agate=threshold=0.025:ratio=3.5:range=0.12:attack=3:release=110:knee=2',
  'equalizer=f=120:t=q:w=0.9:g=3',
  'equalizer=f=230:t=q:w=1:g=1.5',
  'equalizer=f=450:t=q:w=1.2:g=-2.5',
  'equalizer=f=3200:t=q:w=1:g=1.5',
  'highshelf=f=11000:t=q:w=0.7:g=1.5',
  'deesser=i=0.35:m=0.5:f=0.5',
  'acompressor=threshold=0.1:ratio=3:attack=8:release=120:makeup=1.5:knee=3',
].join(',')

/** Measured at four times the rate, so the peaks between two samples are held back too. */
const ceiling = (gain: number): string => `volume=${gain.toFixed(2)}dB,aresample=${RATE * 4},alimiter=limit=0.835:attack=3:release=60:level=false:latency=true,aresample=${RATE}`

/** The studio finish: mono 48 kHz, -16 LUFS, peaks at -1.5 dB. Nothing moves in time. */
export async function finishVoice(input: string, output: string, signal?: AbortSignal, filters = STUDIO): Promise<{ lufs: number; peak: number }> {
  // In floating point up to the last step, so nothing is clipped on the way.
  const rough = `${output}.rough.wav`
  await ffmpeg(['-i', input, '-af', filters, '-ac', '1', '-ar', String(RATE), '-c:a', 'pcm_f32le', rough], { signal })
  let gain = VOICE_LUFS - (await loudness(rough, signal)).lufs
  let got = { lufs: -70, peak: 0 }
  // Holding the peaks back takes a little loudness away, so it is measured and given back.
  for (let k = 0; k < 3; k++) {
    await ffmpeg(['-i', rough, '-af', ceiling(gain), '-ac', '1', '-ar', String(RATE), '-c:a', 'pcm_s16le', output], { signal })
    got = await loudness(output, signal)
    if (Math.abs(got.lufs - VOICE_LUFS) < 0.3) break
    gain += VOICE_LUFS - got.lufs
  }
  rmSync(rough, { force: true })
  return got
}

/** Octaves of a voice, by their middle, and how much of the voice lies in each of them after the studio finish above, in dB. */
const OCTAVES = [113, 226, 452, 905, 1790, 3535, 6320, 9800]
const STUDIO_BALANCE = [-5.8, -3.7, -6.7, -14.2, -14.3, -18.3, -21.3, -27.7]

/** How much of what somebody says lies in each octave, in dB. Only while they talk: the silences say something about the room. */
export function balance(s: Samples): number[] {
  const size = 2048
  const env = envelope(s)
  const gate = quantile(env, 0.95) - 18
  const power = new Float64Array(size / 2)
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))
  for (let at = 0; at + size <= s.data.length; at += size) {
    if ((env[Math.round((at + size / 2) / s.rate / HOP)] ?? -99) < gate) continue
    const re = Float64Array.from({ length: size }, (_, i) => s.data[at + i]! * window[i]!)
    const im = new Float64Array(size)
    fourier(re, im)
    for (let k = 0; k < power.length; k++) power[k]! += re[k]! ** 2 + im[k]! ** 2
  }
  const edge = (k: number) => (k === 0 ? 80 : k === OCTAVES.length ? 12_000 : Math.sqrt(OCTAVES[k - 1]! * OCTAVES[k]!))
  const bands = OCTAVES.map((_, k) => power.reduce((t, p, i) => t + ((i * s.rate) / size >= edge(k) && (i * s.rate) / size < edge(k + 1) ? p : 0), 1e-12))
  const all = bands.reduce((a, b) => a + b, 0)
  return bands.map(b => 10 * Math.log10(b / all))
}

/** Turns sound into its frequencies, in place. The length is a power of two. */
function fourier(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j]!, re[i]!]
      ;[im[i], im[j]] = [im[j]!, im[i]!]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const turn = (-2 * Math.PI) / len
    for (let i = 0; i < n; i += len)
      for (let k = 0; k < len / 2; k++) {
        const [c, d] = [Math.cos(turn * k), Math.sin(turn * k)]
        const [a, b] = [i + k, i + k + len / 2]
        const x = re[b]! * c - im[b]! * d
        const y = re[b]! * d + im[b]! * c
        re[b] = re[a]! - x
        im[b] = im[a]! - y
        re[a]! += x
        im[a]! += y
      }
  }
}

/**
 * The finish for somebody's real voice. Every phone, room and voice sounds different, so it is measured what is missing or too much
 * against the studio, and only a part of that is made up: it has to stay their voice.
 */
export async function finishOwn(input: string, output: string, signal?: AbortSignal): Promise<{ lufs: number; peak: number }> {
  const voice = readWav(input)
  const wanted = balance(voice).map((have, k) => Math.max(-3.5, Math.min(6, (STUDIO_BALANCE[k]! - have) * 0.6)))
  // Every step also lifts its neighbours, by about a third. Without that the highs would add up and hiss.
  const gains = [...wanted]
  const near = (k: number, by: number) => (gains[k - by] ?? 0) + (gains[k + by] ?? 0)
  for (let n = 0; n < 12; n++) for (let k = 0; k < gains.length; k++) gains[k] = Math.max(-4, Math.min(6, wanted[k]! - 0.32 * near(k, 1) - 0.08 * near(k, 2)))
  const level = await loudness(input, signal)
  return finishVoice(input, output, signal, [
    `volume=${(WORKING_LUFS - level.lufs).toFixed(2)}dB`,
    'highpass=f=70',
    ...gains.map((g, k) => `equalizer=f=${OCTAVES[k]}:t=o:w=1:g=${g.toFixed(1)}`),
    'deesser=i=0.35:m=0.5:f=0.5',
    // Two gentle steps sound less pressed than one hard one: the first one evens out quiet and loud sentences, the second one the words.
    'acompressor=threshold=0.05:ratio=2:attack=30:release=400:knee=4',
    'acompressor=threshold=0.1:ratio=3:attack=8:release=120:makeup=1.5:knee=3',
  ].join(','))
}
