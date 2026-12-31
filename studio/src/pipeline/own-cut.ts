// Cuts a person's own recording: what nobody needs to hear goes, the silences become short, and every join lies where it can't be
// heard. Only numbers in here. What is kept is decided in own-voice.ts.
import type { Word } from '../types.ts'
import { HOP, envelope, quantile, quietestSpot, type Samples } from './audio.ts'
import { joinPieces, type Cut } from './cut.ts'

/** tight: no silence that says nothing. gentle: for quiet, sad or tender notes, where a silence is part of what is said. */
export type Pace = 'tight' | 'gentle'
/** The longest silence that stays: in the middle of a sentence, after a comma, after a full stop. */
export const PAUSES: Record<Pace, [number, number, number]> = { tight: [0.14, 0.2, 0.32], gentle: [0.35, 0.45, 0.75] }

const STOPS = /[.!?…。？！۔؟।॥]["'”’)」』]*$/
const RESTS = /[,;:，、；：–—]["'”’)」』]*$/
export const pauseAfter = (word: string, pace: Pace): number => PAUSES[pace][STOPS.test(word) ? 2 : RESTS.test(word) ? 1 : 0]

/** Quiet before the first word and after the last one. */
const HEAD = 0.1
const END = 0.4
/** A word rings out for longer than it rings in, so more of a pause belongs to the word before it. */
const RING = 0.6
/** A silence this long never lies inside a word. The one in "backpack" is a tenth of a second. */
const NOT_A_WORD = 0.26

/** Where nobody makes a sound, every 10 ms. */
function quietness(s: Samples): boolean[] {
  const env = envelope(s)
  const loud = quantile(env, 0.95)
  // Breaths and the ends of words lie 30 to 35 dB under the voice. A room that wasn't quiet decides for itself.
  const gate = Math.max(loud - 38, Math.min(loud - 20, quantile(env, 0.05) + 6))
  return Array.from(env, v => v < gate)
}

/** `keep`: first and last word of every stretch that stays, in order. The words come back with their new numbers and times. */
export function cutOwn(voice: Samples, words: Word[], keep: [number, number][], pace: Pace): { voice: Samples; words: Word[]; pieces: Cut['pieces'] } {
  const quiet = quietness(voice)
  const env = envelope(voice)
  const length = voice.data.length / voice.rate
  const at = (t: number) => Math.max(0, Math.min(quiet.length - 1, Math.round(t / HOP)))
  /** The quietest moment close to a time, for two words that were said without a pause. */
  const between = (t: number, from: number, to: number) => {
    let best = at(t)
    for (let k = at(Math.max(from, t - 0.05)); k <= at(Math.min(to, t + 0.05)); k++) if (env[k]! < env[best]! - 1) best = k
    return best * HOP
  }
  /** Where the sound of a word really ends, and how long it is quiet after that. `on`: the next word stays too. */
  const ending = (k: number, on = false): { t: number; air: number } => {
    const w = words[k]!
    const next = words[k + 1]?.start ?? length
    let i = at(w.end)
    if (quiet[i]) while (i > at(w.start) + 3 && quiet[i - 1]) i--
    else {
      const stop = at(on ? next : Math.min(next, w.end + 0.15))
      while (i < stop && !quiet[i]) i++
      if (!quiet[i]) return { t: between(w.end, w.start, next), air: 0 }
    }
    let j = i
    while (j < quiet.length && quiet[j]) j++
    return { t: i * HOP, air: (j - i) * HOP }
  }
  /** The same for where it begins. A sound in front of it that nobody could name belongs to it: half a sound is worse than one too many. */
  const beginning = (k: number): { t: number; air: number } => {
    const w = words[k]!
    const before = words[k - 1]?.end ?? 0
    let i = at(w.start)
    if (quiet[i]) while (i < at(w.end) - 3 && quiet[i]) i++
    else {
      const stop = at(before)
      while (i > stop && !quiet[i - 1]) i--
      if (i > 0 && !quiet[i - 1]) return { t: between(w.start, before, w.end), air: 0 }
    }
    let j = i
    while (j > 0 && quiet[j - 1]) j--
    return { t: i * HOP, air: (i - j) * HOP }
  }

  const kept = keep.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, k) => a + k))
  const pieces: Cut['pieces'] = []
  const first = beginning(kept[0]!)
  let from = first.t - Math.min(0.06, first.air)
  let now = HEAD
  const close = (to: number) => {
    // Whisper sometimes lays a whole silence into a word. It goes too.
    let a = from
    for (let k = at(from); k < at(to); k++) {
      if (!quiet[k]) continue
      let j = k
      while (j < at(to) && quiet[j]) j++
      const long = PAUSES[pace][0]
      if ((j - k) * HOP > Math.max(NOT_A_WORD, long) && k > at(a) && j < at(to)) {
        const until = k * HOP + long * RING
        pieces.push({ from: a, to: until, at: now })
        now += until - a
        a = j * HOP - long * (1 - RING)
      }
      k = j
    }
    pieces.push({ from: a, to, at: now })
    now += to - a
  }
  kept.forEach((k, n) => {
    const next = kept[n + 1]
    const joined = next === k + 1
    const e = ending(k, joined)
    if (next === undefined) return close(Math.min(length, e.t + Math.min(0.3, e.air)))
    const s = beginning(next)
    const pause = pauseAfter(words[k]!.text, pace)
    // Said in one breath, or a pause that is short enough: nothing to do.
    if (joined && (s.t - e.t <= pause || !e.air || !s.air)) return
    const after = Math.min(pause * RING, e.air)
    const before = Math.min(pause * (1 - RING), s.air)
    close(e.t + after)
    // After a sentence there is always a moment, also when the next one comes from somewhere else.
    if (pause > PAUSES[pace][0]) now += Math.max(0, pause - after - before)
    from = s.t - before
  })

  const place = (t: number): number => {
    let p = pieces[0]!
    for (const x of pieces) if (x.from <= t + 1e-6) p = x
    return p.at + Math.max(0, Math.min(p.to, t) - p.from)
  }
  let last = 0
  const out = kept.map((k, i): Word => {
    const w = words[k]!
    const start = Math.max(last, place(w.start))
    const end = Math.max(start + 0.03, place(w.end))
    last = end
    return { ...w, i, start, end }
  })
  return { voice: { rate: voice.rate, data: joinPieces(voice, pieces, now + END) }, words: out, pieces }
}

const HUM = /^(u+m+|u+h+|e+r+m*|h+m+|m{2,}|a+h+|ä+h+m*|e+h+m*)$/
const letters = (w: string): string => w.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '')

/** Which of the words that were heard too much are really a stumble: an um, half a word, or the same word twice. The rest was only misheard. */
export const stumbles = (heard: Word[], extra: number[]): number[] =>
  extra.filter(k => {
    const word = letters(heard[k]!.text)
    const next = letters(heard[k + 1]?.text ?? '')
    if (!word || !next) return false
    return HUM.test(word) || (/[-–—]["'”’]*$/.test(heard[k]!.text) && next[0] === word[0]) || next === word
  })

/** Takes single sounds out of a recording that is cut already. Every word keeps its place in the sound. */
export function takeOut(voice: Samples, words: Word[], gone: { start: number; end: number }[]): { voice: Samples; words: Word[] } {
  if (!gone.length) return { voice, words }
  const env = envelope(voice)
  const holes = gone.map(g => [quietestSpot(env, g.start - 0.05, g.start + 0.05), quietestSpot(env, g.end - 0.05, g.end + 0.05)] as const).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0])
  const pieces: Cut['pieces'] = []
  let from = 0
  let now = 0
  for (const [a, b] of [...holes, [voice.data.length / voice.rate, Infinity] as const]) {
    if (a > from) {
      pieces.push({ from, to: a, at: now })
      now += a - from
    }
    from = Math.max(from, b)
  }
  const place = (t: number): number => pieces.reduce((all, p) => all + Math.max(0, Math.min(t, p.to) - p.from), 0)
  return {
    voice: { rate: voice.rate, data: joinPieces(voice, pieces, now) },
    words: words.map(w => ({ ...w, start: place(w.start), end: Math.max(place(w.start) + 0.03, place(w.end)) })),
  }
}
