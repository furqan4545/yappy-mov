// Makes the sounds of a sheet, a new take of each for this film. What can't be made is replaced by its nearest neighbour or left out.
import { join } from 'node:path'
import type { Made, MakeAsk } from '../../ear.ts'
import { measure } from '../mix.ts'
import { kitSounds, madeSounds, neighbour, seedOf, soundFor, type CatalogueSound } from './catalogue.ts'
import { breaches, film, type SheetSound } from './rules.ts'
import { RATE, readStereo, writeStereo, type Stereo } from './samples.ts'

export interface Used extends SheetSound { made: Made; seed: number }
type Seeded = SheetSound & { seed: number }

export interface Workshop {
  known: Map<string, CatalogueSound>
  /** The sounds themselves, in the order of the film. */
  get: (list: SheetSound[]) => Promise<Used[]>
  /** Something else for the same moment, that keeps to all the rules next to the others. */
  other: (s: SheetSound, others: SheetSound[]) => SheetSound | null
  /** Sounds like this one don't come back under another name. */
  never: (s: SheetSound) => void
}

/** Steps, keys, knocks: the catalogue has one of them, and a walk is many. So many takes are made, and played by turns. */
const TAKES = 4
/** Seconds from one to the next, unless the sheet says. */
const paceOf = (c: CatalogueSound) => (/^(type|typing|keyboard)/.test(c.id) ? 0.17 : /^step/.test(c.id) ? 0.52 : Math.max(0.45, c.seconds * 1.2))
const isRow = (s: SheetSound, c?: CatalogueSound): c is CatalogueSound => !!c && !c.file && !c.loop && c.group !== 'place' && s.until !== undefined && c.seconds < 0.8 && (s.until - s.at) / film(1) > Math.max(2.2 * c.seconds, 1.6 * paceOf(c))

/** One after the other, never quite in time and never quite as loud, and never the same take twice in a row. */
export function inARow(takes: Stereo[], seconds: number, pace: number, key: string): Stereo {
  const last = Math.max(...takes.map(t => t.length))
  const out = new Float32Array(Math.round(seconds * RATE) * 2 + last)
  for (let k = 0; k * pace < seconds - 0.05; k++) {
    const by = ((seedOf(`${key} ${k}`) * 7919) % 10_000) / 10_000
    const take = takes[k % takes.length]!
    const at = Math.max(0, Math.round((k + (k ? (by - 0.5) * 0.16 : 0)) * pace * RATE)) * 2
    const gain = 10 ** (((by * 7) % 1) * -3 / 20)
    for (let i = 0; i < take.length; i++) out[at + i]! += take[i]! * gain
  }
  return out
}

export function openWorkshop(o: { folder: string; title: string; seconds: number; makes: boolean; makeSounds: (asks: MakeAsk[], signal?: AbortSignal) => Promise<Made[]>; note: (at: number, what: string) => void; signal?: AbortSignal }): Workshop {
  const kit = kitSounds()
  const makeable = madeSounds()
  const known = new Map([...makeable, ...kit].map(s => [s.id, s]))
  const done = new Map<string, Made>()
  const gone = new Set<number>()
  const alike = (s: SheetSound) => known.get(s.id)?.alike ?? -1
  const key = (s: Seeded) => `${s.id.replace(/\W+/g, '-')}-${s.seed}`

  const make = async (list: Seeded[]): Promise<void> => {
    const left = list.filter(s => !done.has(key(s)))
    const asks = left.filter(s => o.makes && !known.get(s.id)?.file).flatMap((s): MakeAsk[] => {
      const ask = { id: s.id, seed: s.seed }
      if (isRow(s, known.get(s.id))) return Array.from({ length: TAKES }, (_, k) => ({ ...ask, seed: s.seed + k, key: `${key(s)}-${k}`, out: join(o.folder, `${key(s)}-${k}.wav`) }))
      // As long as it is needed, and a little more to end softly. What can't be that long is as long as it is.
      const long = s.until === undefined ? s.dur : s.until - s.at + film(0.3)
      return [{ ...ask, key: key(s), out: join(o.folder, `${key(s)}.wav`), ...(long ? { dur: Number((long / film(1)).toFixed(2)) } : {}) }]
    })
    for (const m of asks.length ? await o.makeSounds(asks, o.signal) : []) if (m.clean) done.set(m.key, m)
    for (const s of left) {
      const c = known.get(s.id)
      const takes = Array.from({ length: TAKES }, (_, k) => done.get(`${key(s)}-${k}`)).filter(m => m !== undefined)
      if (!isRow(s, c) || !takes.length) continue
      const file = join(o.folder, `${key(s)}.wav`)
      writeStereo(file, inARow(takes.map(m => readStereo(m.file)), (s.until! - s.at) / film(1), s.dur ? Math.max(0.1, s.dur / film(1)) : paceOf(c), key(s)))
      done.set(key(s), { ...takes[0]!, key: key(s), file, ...(await measure(file, o.signal)) })
    }
    for (const s of left) {
      const file = known.get(s.id)?.file
      if (file) done.set(key(s), { key: key(s), id: s.id, file, clean: true, ...(await measure(file, o.signal)) })
    }
    o.signal?.throwIfAborted()
  }
  const other = (s: SheetSound, others: SheetSound[]): SheetSound | null => {
    const c = known.get(s.id)
    if (!c) return null
    const taken = new Set([...gone, ...others.map(alike)])
    const next = neighbour(c, c.file ? kit : makeable, taken, x => !breaches([...others, { ...s, id: x.id }], o.seconds, known).length)
    return next && { ...s, id: next.id }
  }
  /** On a computer that lost its ear since the sheet was written. */
  const inKit = (s: SheetSound): SheetSound | null => {
    const c = soundFor(known.get(s.id)?.says ?? s.why, kit)
    return c && { ...s, id: c.id }
  }
  return {
    known,
    other,
    never: s => void gone.add(alike(s)),
    get: async list => {
      const out: Used[] = []
      let want = list
      for (const last of [false, true]) {
        const seeded = want.map((s): Seeded => ({ ...s, seed: seedOf(`${o.title} ${s.at.toFixed(2)} ${s.id}`) }))
        await make(seeded)
        out.push(...seeded.flatMap(s => (done.has(key(s)) ? [{ ...s, made: done.get(key(s))! }] : [])))
        want = []
        for (const s of seeded.filter(s => !done.has(key(s)))) {
          const { seed: _, ...plain } = s
          const next = last ? null : o.makes ? other(plain, [...out, ...want, ...seeded.filter(x => x !== s && !done.has(key(x)))]) : inKit(plain)
          o.note(s.at, `${s.id} couldn't be made: ${next ? `${next.id} instead` : 'left out'}`)
          if (next) want.push(next)
        }
      }
      return out.sort((a, b) => a.at - b.at)
    },
  }
}
