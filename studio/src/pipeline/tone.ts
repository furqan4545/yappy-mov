// How the voice sounds, measured: pitch, loudness, pace and pauses, for the whole recording and for each sentence.
// Claude can't hear, so it reads these numbers next to the words to judge the mood.
import type { Word } from '../types.ts'
import { HOP, envelope, pitch, quantile, type Samples } from './audio.ts'

export interface Sentence {
  from: number
  to: number
  start: number
  end: number
  text: string
}

export interface ToneRow {
  text: string
  /** Words a second. */
  pace: number
  /** Loudness against the speaker's own middle, in dB. */
  loud: number
  /** Pitch against the speaker's own middle, in semitones. */
  pitch: number
  /** How much the pitch moves inside the sentence, in semitones. */
  melody: number
  /** Silence before it, in seconds. */
  pauseBefore: number
}

export interface Tone {
  summary: string
  pitchHz: number
  melody: number
  pace: number
  pauseShare: number
  dynamics: number
  rows: ToneRow[]
}

export function sentences(words: Word[]): Sentence[] {
  const out: Sentence[] = []
  let from = 0
  for (let k = 0; k < words.length; k++) {
    const w = words[k]!
    const next = words[k + 1]
    const gap = next ? next.start - w.end : 9
    const ends = /[.!?…。？！]["'”’)]*$/.test(w.text)
    const long = k - from >= 26 && (gap > 0.25 || /[,;:]$/.test(w.text))
    if (!next || ends || gap > 1.1 || long) {
      out.push({ from, to: k, start: words[from]!.start, end: w.end, text: words.slice(from, k + 1).map(x => x.text).join(' ') })
      from = k + 1
    }
  }
  return out
}

const semis = (hz: number, base: number) => (hz > 0 && base > 0 ? 12 * Math.log2(hz / base) : 0)
const round = (n: number, d = 1) => Number(n.toFixed(d))

export function measureTone(s: Samples, words: Word[]): Tone {
  const env = envelope(s)
  const loudest = quantile(env, 0.95)
  const gate = loudest - 24
  const p = pitch(s, env, gate)
  const voiced = Array.from(p.hz).filter(h => h > 0)
  const base = quantile(voiced, 0.5)
  const spoken = Array.from(env).filter(v => v > gate)
  const middle = quantile(spoken, 0.5)
  const span = words.length ? words[words.length - 1]!.end - words[0]!.start : 0
  const quiet = env.length ? 1 - spoken.length / env.length : 0

  const rows = sentences(words).map((x, k, all): ToneRow => {
    const a = Math.floor(x.start / p.step)
    const b = Math.ceil(x.end / p.step)
    const hz = Array.from(p.hz.slice(a, b)).filter(h => h > 0)
    const lv = Array.from(env.slice(Math.floor(x.start / HOP), Math.ceil(x.end / HOP))).filter(v => v > gate)
    const before = k === 0 ? x.start : x.start - all[k - 1]!.end
    return {
      text: x.text,
      pace: round((x.to - x.from + 1) / Math.max(0.3, x.end - x.start)),
      loud: round(lv.length ? quantile(lv, 0.5) - middle : 0),
      pitch: round(semis(quantile(hz, 0.5), base)),
      melody: round(hz.length > 3 ? semis(quantile(hz, 0.9), base) - semis(quantile(hz, 0.1), base) : 0),
      pauseBefore: round(Math.max(0, before)),
    }
  })

  const melody = voiced.length ? semis(quantile(voiced, 0.9), base) - semis(quantile(voiced, 0.1), base) : 0
  const pace = span ? words.length / span : 0
  const dynamics = spoken.length ? quantile(spoken, 0.9) - quantile(spoken, 0.1) : 0
  const say: string[] = []
  say.push(pace < 1.9 ? 'speaks slowly' : pace > 3.1 ? 'speaks fast' : 'speaks at a normal pace')
  say.push(quiet > 0.42 ? 'with long pauses' : quiet > 0.28 ? 'with some pauses' : 'with hardly a pause')
  say.push(melody < 5 ? 'in a flat, even voice' : melody > 10 ? 'with a lot of up and down in the voice' : 'with normal ups and downs')
  const third = Math.max(1, Math.floor(rows.length / 3))
  const avg = (r: ToneRow[], key: 'pitch' | 'loud' | 'pace') => r.reduce((t, x) => t + x[key], 0) / Math.max(1, r.length)
  if (rows.length >= 3) {
    const dp = avg(rows.slice(-third), 'pitch') - avg(rows.slice(0, third), 'pitch')
    const dl = avg(rows.slice(-third), 'loud') - avg(rows.slice(0, third), 'loud')
    if (dp > 1.2 || dl > 2.5) say.push('and lifts towards the end')
    else if (dp < -1.2 || dl < -2.5) say.push('and sinks towards the end')
  }
  return { summary: say.join(', ').replace(', and', ' and'), pitchHz: Math.round(base), melody: round(melody), pace: round(pace), pauseShare: round(quiet, 2), dynamics: round(dynamics), rows }
}
