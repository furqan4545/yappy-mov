// What can be heard on the stage. The director marks moments with B.hear, in words that say what happens there. In films from before,
// and in the example, the marks are short names of soft sounds, several a second. Either way they only say where something COULD be
// heard: which few of them get a sound, and which one, is decided by the sound designer (../sound/).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { KIT_DIR } from '../../config.ts'

export interface Cue {
  at: number
  what: string
  level?: number
}

export interface StageSound {
  name: string
  file: string
  /** Its loudest moment, in seconds from its start. */
  peakAt: number
  level: number
}

export const stageKit = () => JSON.parse(readFileSync(join(KIT_DIR, 'stage', 'sounds', 'sounds.json'), 'utf8')) as { sounds: StageSound[] }

/** What the short names mean, and how much they matter. */
const NAMES: [RegExp, string, number][] = [
  [/^thud/, 'something heavy lands', 4],
  [/^shimmer/, 'the moment it works', 4],
  [/^click/, 'something is pressed', 4],
  [/^key-/, 'letters are typed', 3],
  [/^swish-long/, 'something opens wide or goes a long way', 3],
  [/^pull/, 'many things go back into one', 3],
  [/^drop/, 'something falls onto something', 2.5],
  [/^swish/, 'something comes in or leaves', 1.2],
  [/^pop/, 'something appears', 0.6],
  [/^tick/, 'something small appears', 0.3],
]

export interface Moment { at: number; until?: number; what: string }

/** The marks as moments worth thinking about: what happens at once is one of them, typing goes on, and what is small and often is left out. */
export function moments(cues: Cue[], seconds: number): Moment[] {
  const all: (Moment & { weight: number; small: number })[] = []
  for (const c of cues.filter(c => Number.isFinite(c.at) && c.at >= 0 && c.at < seconds).sort((a, b) => a.at - b.at)) {
    const known = NAMES.find(([name]) => name.test(c.what))
    // Words of the director weigh more than any name: somebody thought about this one.
    const what = known ? known[1] : c.what.replace(/\s+/g, ' ').trim().slice(0, 90)
    const weight = (known ? known[2] : 6) + (c.level ?? 0) / 8
    if (!what) continue
    const typing = c.what.startsWith('key-') ? all.findLast(m => m.what === what) : undefined
    if (typing && c.at - (typing.until ?? typing.at) < 0.9) {
      typing.until = c.at
      continue
    }
    const last = all[all.length - 1]
    if (last && c.at - last.at < 0.3 && !(weight >= 6 && last.weight >= 6)) {
      last.small++
      if (weight > last.weight && last.until === undefined) Object.assign(last, { at: c.at, what, weight })
      continue
    }
    all.push({ at: c.at, what, weight, small: 0 })
  }
  // About one a second is already more than a film needs.
  const enough = Math.max(6, Math.round(seconds * 0.9))
  const worth = all.filter(m => m.weight + Math.min(3, m.small) * 0.5 >= 2).sort((a, b) => b.weight + b.small * 0.2 - (a.weight + a.small * 0.2)).slice(0, enough)
  return worth.sort((a, b) => a.at - b.at).map(({ at, until, what, small }) => ({ at, ...(until === undefined ? {} : { until }), what: small > 2 ? `${what}, with several small things around it` : what }))
}

/** When a film was changed after its sounds were chosen: how much later or earlier the same thing happens now. */
export function moved(at: number, before: Cue[], after: Cue[]): number {
  const nearest = (list: Cue[], t: number, within: number) => list.filter(c => Math.abs(c.at - t) <= within).sort((a, b) => Math.abs(a.at - t) - Math.abs(b.at - t))[0]
  const mark = nearest(before, at, 0.35)
  if (!mark) return 0
  // Words say what it was. A short name fits something else a second later, too.
  const short = NAMES.some(([name]) => name.test(mark.what))
  const now = nearest(after.filter(c => c.what === mark.what), mark.at, short ? 0.3 : 2)
  return now ? now.at - mark.at : 0
}
