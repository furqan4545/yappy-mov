// Step 5: the mixer, one for every style. The voice is always on top. The music sits well under it, steps back a little more while
// somebody speaks, opens up where the feeling turns, and comes forward after the last word. Sounds lie between the two, softly, each
// loudest exactly at its moment. On the way it writes voice, music and sounds one by one: that is what is listened to afterwards.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ffmpeg, run } from '../exec.ts'
import { HOP } from './audio.ts'
import type { Role } from './sound/rules.ts'
import { RATE, clearness, db, goRound, levels, readStereo, ride, scale, smooth, writeStereo, type Stereo } from './sound/samples.ts'

export interface MusicChoice {
  file: string
  /** Where in the file it begins, and how long it is good from there. What is shorter than the film goes round. */
  from: number
  seconds?: number
  /** Length of a bar in seconds, where it is known: music that goes round does it on the beat. */
  bar?: number
  /** Louder and softer along the film, in dB. Straight lines in between. */
  opens?: { at: number; db: number }[]
}

/** One sound with its place. All times are seconds of the finished film, as it is heard. */
export interface Laid {
  file: string
  /** When it is loudest; for what goes on, when it begins. */
  at: number
  until?: number
  /** Its loudest moment, in seconds from its start. */
  peakAt: number
  /** How loud the file is: its loudest 0.4 s, and its peak in dB. */
  lufs: number
  peakDb: number
  role: Role
  /** Louder or softer than usual for its role, in dB. */
  level: number
  /** -1 left to 1 right. */
  side?: number
}

/** The parts of the mix, each as a file of its own. `fx`: the sounds without the places, only for listening to. */
export interface Layers { fx: string; music: string | null; voice: string; mix: string }

export const VOICE_LUFS = -16
/** How far the music sits under the voice, and which share of it is left out while somebody speaks. */
export const MUSIC_UNDER = 15
const STEP_BACK = 0.28
/** After the last word there is nothing left to be under. */
const COMES_FORWARD = 6
export const FINAL_LUFS = -14
export const FINAL_PEAK = -1.5

/** How far a sound lies under the voice, in dB. */
export const UNDER: Record<Role, number> = { accent: 9.5, thing: 11, move: 15.5, place: 21 }
/** A click is over before it counts as loud, so its peak has a limit too, in dB. */
const PEAK: Record<Role, number> = { accent: -10, thing: -13, move: -18, place: -20 }
/** Between the words there is room, and what carries the film may use it. */
const IN_A_GAP: Record<Role, number> = { accent: 3, thing: 2, move: 0, place: 0 }
/** All sounds together never come closer to the voice than this: while somebody speaks, and when nobody does. */
const NEAREST = { talking: 10, silent: 5 }
/** Where words are made clear, a sound stays this far below them while they are said, even in its loudest tenth of a second. For that it gets
 *  softer by so much at most: a sound that nobody hears is no use either. */
const CLEAR = { under: 7, most: 4 }
/** A real thing is heard when it is seen. What swells up to its moment may begin long before. */
const EARLIEST = 0.4

/** How long before its moment a sound begins. What goes on begins at its moment. */
export const leadOf = (s: Pick<Laid, 'role' | 'peakAt' | 'until'>): number => (s.until !== undefined ? 0 : s.role === 'thing' ? Math.min(s.peakAt, EARLIEST) : s.peakAt)

export async function loudness(file: string, signal?: AbortSignal): Promise<{ lufs: number; peak: number }> {
  const r = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { timeoutMs: 120_000, signal })
  const tail = r.stderr.slice(r.stderr.lastIndexOf('Summary:'))
  return { lufs: Number(/I:\s+(-?[\d.]+) LUFS/.exec(tail)?.[1] ?? -70), peak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(tail)?.[1] ?? 0) }
}

/** The voice as the others have to know it, every 10 ms. `much`: how much somebody speaks, 0 to 1, slowly. `now`: the same at this very moment, so
 *  that a short gap between two words is one. `clear`: how strong the voice is where words are made clear. */
export interface Talk { much: Float32Array; now: Float32Array; clear: Float32Array }
export function talking(voice: Stereo): Talk {
  const clear = clearness(voice)
  // Between two syllables the voice is still there: what counts is the loudest of the 0.4 s around.
  const around = clear.map((_, k) => clear.subarray(Math.max(0, k - 20), k + 21).reduce((m, v) => Math.max(m, v), 0))
  const loud = levels(voice)
  const share = (over: number) => smooth(loud, over).map(v => Math.min(1, v / 0.06))
  return { much: share(25), now: share(8), clear: around }
}

const at = (x: ArrayLike<number>, seconds: number) => x[Math.min(x.length - 1, Math.max(0, Math.round(seconds / HOP)))] ?? 0

/** Goes round for as long as it is needed. What is too short or too quiet for that is heard once. */
function longer(x: Stereo, frames: number, bar?: number): Stereo {
  try {
    return goRound(x, frames, bar)
  } catch {
    return x
  }
}

/** The stretch of a longer recording that is worth hearing: a stomach that growls after two seconds would otherwise be cut off before it does. */
export function loudestPart(x: Stereo, seconds: number): Stereo {
  const steps = Math.round(seconds / HOP)
  const loud = levels(x).map(v => v * v)
  if (loud.length <= steps) return x
  const sums = [0]
  for (const v of loud) sums.push(sums[sums.length - 1]! + v)
  const of = (k: number) => sums[k + steps]! - sums[k]!
  let most = 0
  for (let k = 0; k + steps < sums.length; k++) most = Math.max(most, of(k))
  // As near to its own beginning as it can be.
  let from = 0
  while (of(from) < most * 0.7) from++
  return x.subarray(Math.round(from * HOP * RATE) * 2)
}

/** How loud it gets, in dB: its loudest 0.4 s, both sides together, and its peak. And how loud it is on average. */
function loudestOf(x: Stereo): { lufs: number; average: number; peakDb: number; peakAt: number } {
  let [peak, when] = [1e-9, 0]
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]!) > peak) [peak, when] = [Math.abs(x[i]!), i >> 1]
  // With silence around it, so that something short is a short thing and not a loud one.
  const quiet = new Float32Array(20)
  const each = levels(x).map(v => 2 * v * v)
  const loud = smooth(Float32Array.from([...quiet, ...each, ...quiet]), 40).reduce((m, v) => Math.max(m, v), 1e-12)
  const all = each.reduce((a, v) => a + v, 1e-12) / Math.max(1, each.length)
  return { lufs: 10 * Math.log10(loud) - 0.7, average: 10 * Math.log10(all) - 0.7, peakDb: 20 * Math.log10(peak), peakAt: when / RATE }
}

/** All the sounds of the film in one layer. `read` gives the samples of a file. */
export function lay(sounds: Laid[], frames: number, talk: Talk, read: (file: string) => Stereo): Stereo {
  const out = new Float32Array(frames * 2)
  for (const s of sounds) {
    let x = read(s.file)
    const long = s.until === undefined ? null : Math.max(0.3, s.until - s.at)
    let { lufs, peakDb } = s
    if (long !== null) {
      const whole = loudestOf(x)
      x = (x.length / 2 / RATE < long ? longer(x, Math.round(long * RATE)) : loudestPart(x, long)).subarray(0, Math.round(long * RATE) * 2)
      // What is left of it may be softer than its loudest moment was.
      const part = loudestOf(x)
      lufs += part.lufs - whole.lufs
      // One gust doesn't make a wind loud: a place counts half by what it is most of the time.
      if (s.role === 'place') lufs -= (part.lufs - part.average) / 2
      peakDb += part.peakDb - whole.peakDb
    }
    const level = Math.max(-6, Math.min(4, s.level))
    const free = (1 - at(talk.now, s.at)) * IN_A_GAP[s.role]
    const start = Math.round((s.at - leadOf(s)) * RATE)
    const wanted = db(Math.min(VOICE_LUFS - UNDER[s.role] + free - lufs, PEAK[s.role] + free - peakDb) + level)
    const gain = wanted * belowWords(x, wanted, start / RATE, talk)
    const side = Math.max(-1, Math.min(1, s.side ?? 0)) * 0.35
    const [left, right] = [gain * (1 - Math.max(0, side)), gain * (1 + Math.min(0, side))]
    const n = x.length / 2
    // What goes on comes in and leaves softly. What happens once is as it is.
    const soft = long === null ? 0 : RATE * Math.min(s.role === 'place' ? 0.8 : 0.12, long / 4)
    const end = long === null ? 0 : RATE * Math.min(s.role === 'place' ? 1 : 0.3, long / 3)
    for (let i = Math.max(0, -start); i < Math.min(n, frames - start); i++) {
      const g = Math.min(1, soft ? i / soft : 1, end ? (n - i) / end : 1)
      out[(start + i) * 2]! += x[i * 2]! * left * g
      out[(start + i) * 2 + 1]! += x[i * 2 + 1]! * right * g
    }
  }
  return holdBack(out, talk.much)
}

/** How much softer a sound has to be so that it covers no word: 1 when it is fine as it is. */
function belowWords(x: Stereo, gain: number, from: number, talk: Talk): number {
  const first = Math.round(from / HOP)
  let most = 1
  clearness(x).forEach((v, k) => {
    const t = first + k
    if (t < 0 || t >= talk.clear.length || talk.now[t]! < 0.35) return
    most = Math.min(most, (talk.clear[t]! * db(-CLEAR.under)) / (v * gain + 1e-9))
  })
  return Math.max(db(-CLEAR.most), most)
}

/** Where a crowd of sounds would get too near to the voice, all of them step back together, slowly enough that nobody hears it. */
function holdBack(fx: Stereo, talk: Float32Array): Stereo {
  // Both sides together over 0.4 s, which is how the ear adds them up.
  const near = smooth(levels(fx).map(v => 2 * v * v), 40)
  const most = near.map((_, k) => db(VOICE_LUFS - NEAREST.silent - (NEAREST.talking - NEAREST.silent) * (talk[k] ?? 0)) ** 2)
  if (!near.some((p, k) => p > most[k]!)) return fx
  return ride(fx, smooth(near.map((p, k) => Math.min(1, Math.sqrt(most[k]! / (p + 1e-12)))), 20))
}

/** The music's own volume over time, in steps of 10 ms. */
function musicGain(steps: number, talk: Float32Array, lastWordEnd: number, opens: { at: number; db: number }[]): Float32Array {
  return Float32Array.from({ length: steps }, (_, k) => {
    const t = k * HOP
    const next = opens.findIndex(p => p.at > t)
    const [a, b] = [opens[next < 0 ? opens.length - 1 : Math.max(0, next - 1)], opens[next < 0 ? opens.length - 1 : next]]
    const own = !a || !b ? 0 : b.at > a.at ? a.db + ((b.db - a.db) * Math.max(0, t - a.at)) / (b.at - a.at) : b.db
    const after = Math.max(0, Math.min(1, (t - lastWordEnd) / 0.7))
    return (1 - STEP_BACK * (talk[k] ?? 0)) * db(own * (1 - after) + COMES_FORWARD * after)
  })
}

export async function mixFilm(o: { voice: string; seconds: number; lastWordEnd: number; music: MusicChoice | null; sounds: Laid[]; out: string; signal?: AbortSignal }): Promise<Layers> {
  const { seconds, signal, music } = o
  const frames = Math.round(seconds * RATE)
  const files: string[] = []
  const temp = (name: string) => {
    files.push(`${o.out}.${name}.tmp.wav`)
    return files[files.length - 1]!
  }
  /** A file as samples, as loud as it should be. Silence stays silence. */
  const load = async (file: string, name: string, lufs: number, more: string[] = [], from = 0, most = seconds): Promise<Stereo> => {
    const wav = temp(name)
    await ffmpeg([...(from > 0 ? ['-ss', from.toFixed(3)] : []), '-i', file, '-vn', '-t', Math.min(seconds, most).toFixed(3), ...more, '-ac', '2', '-ar', String(RATE), '-c:a', 'pcm_f32le', wav], { signal, timeoutMs: 60_000 })
    const own = await loudness(wav, signal)
    return scale(readStereo(wav), own.lufs < -60 ? 1 : db(lufs - own.lufs))
  }
  const layers: Layers = { fx: `${o.out}.fx.wav`, music: music ? `${o.out}.music.wav` : null, voice: `${o.out}.voice.wav`, mix: o.out }
  try {
    const own = [...new Set(o.sounds.map(s => s.file))]
    const [spoken, bed, plain] = await Promise.all([
      load(o.voice, 'voice', VOICE_LUFS),
      // A little less of what makes words clear, so that they stay clear.
      music ? load(music.file, 'music', VOICE_LUFS - MUSIC_UNDER, ['-af', 'equalizer=f=2500:t=q:w=0.8:g=-3'], music.from, music.seconds) : null,
      Promise.all(own.map(async (file): Promise<[string, Stereo]> => [file, await decoded(file, signal)])),
    ])
    const voice = new Float32Array(frames * 2)
    voice.set(spoken.subarray(0, frames * 2))
    const talk = talking(voice)
    const read = new Map(plain)
    const fx = lay(o.sounds, frames, talk, f => read.get(f)!)
    const under = bed && ride(longer(bed, frames, music?.bar).slice(), musicGain(Math.ceil(seconds / HOP), talk.much, o.lastWordEnd, music?.opens ?? []))
    // It ends after the last word, never in it.
    const fade = Math.round(RATE * Math.max(0.35, Math.min(0.9, seconds - o.lastWordEnd - 0.3)))
    const mix = new Float32Array(frames * 2)
    for (let i = 0; i < frames; i++) {
      const gain = Math.min(1, i / (RATE * 0.02), (frames - 1 - i) / fade)
      for (const k of [i * 2, i * 2 + 1]) mix[k] = (voice[k]! + fx[k]! + (under?.[k] ?? 0)) * gain
    }
    signal?.throwIfAborted()
    // Places are left out of what is listened to: they go on by themselves, and the short sounds are heard much better without them.
    writeStereo(layers.fx, lay(o.sounds.filter(s => s.role !== 'place'), frames, talk, f => read.get(f)!))
    writeStereo(layers.voice, voice)
    if (under) writeStereo(layers.music!, under)
    const draft = temp('draft')
    writeStereo(draft, mix)
    // One plain gain to the final loudness, and a limiter that only catches stray peaks. It must not move anything in time.
    const all = await loudness(draft, signal)
    const gain = Math.max(-12, Math.min(14, FINAL_LUFS - all.lufs))
    // A very sharp sound can still peak between two samples. Then the limit goes down by as much as it was missed.
    let limit = FINAL_PEAK - 0.6
    for (let k = 0; k < 3; k++) {
      await ffmpeg(['-i', draft, '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=${db(limit).toFixed(3)}:level=false:attack=3:release=60:latency=true`, '-ar', String(RATE), '-c:a', 'pcm_s16le', o.out], { signal, timeoutMs: 60_000 })
      const { peak } = await loudness(o.out, signal)
      if (peak <= FINAL_PEAK) break
      limit -= peak - FINAL_PEAK + 0.1
    }
  } finally {
    for (const f of files) rmSync(f, { force: true })
  }
  return layers
}

/** Any sound file as samples. */
async function decoded(file: string, signal?: AbortSignal): Promise<Stereo> {
  try {
    return readStereo(file)
  } catch {
    // Not a plain WAV.
    const dir = mkdtempSync(join(tmpdir(), 'yap-sound-'))
    try {
      await ffmpeg(['-i', file, '-vn', '-ac', '2', '-ar', String(RATE), '-c:a', 'pcm_f32le', join(dir, 'x.wav')], { signal, timeoutMs: 60_000 })
      return readStereo(join(dir, 'x.wav'))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

/** How loud a sound file is and when it is loudest, for the ones that come without these numbers. */
export async function measure(file: string, signal?: AbortSignal): Promise<{ seconds: number; peakAt: number; peakDb: number; lufs: number }> {
  const x = await decoded(file, signal)
  const { average: _, ...loud } = loudestOf(x)
  return { seconds: x.length / 2 / RATE, ...loud }
}
