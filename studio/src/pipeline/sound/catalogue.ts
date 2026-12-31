// All the sounds there are to choose from: what the ear can make (kit/ear/catalogue.json, listened to one by one), or, on a computer
// without the ear, the real recordings and soft stage sounds that lie in the kit.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { KIT_DIR } from '../../config.ts'
import type { Mood } from '../../types.ts'

export interface CatalogueSound {
  id: string
  says: string
  group: 'thing' | 'move' | 'accent' | 'place' | 'tone' | 'drum' | 'chip'
  seconds: number
  loop: boolean
  /** Bells, chimes, notes. The ear tires of these first. */
  tonal: boolean
  learned: boolean
  feel: { energy: number; bright: number; tense: number; warm: number }
  moods: Partial<Record<Mood, number>>
  /** Sounds with the same number sound alike to an ear, whatever they are called. */
  alike: number
  quality: number
  /** Only for what lies in the kit already: nothing has to be made. */
  file?: string
  /** Words that name what makes the noise, and words that describe it. Only the kit has them written down. */
  main?: string[]
  words?: string[]
}

interface KitSound { file: string; name: string; main: string[]; words: string[]; bed: boolean; seconds: number }
interface SoftSound { name: string; file: string; what: string; peakAt: number }

const json = <T>(...path: string[]): T => JSON.parse(readFileSync(join(KIT_DIR, ...path), 'utf8')) as T
const BELLS = /bell|phone-ring|shimmer/

/** What the ear can make. Nothing when the list isn't there. */
export function madeSounds(): CatalogueSound[] {
  if (!existsSync(join(KIT_DIR, 'ear', 'catalogue.json'))) return []
  const all = json<CatalogueSound[] | { sounds: CatalogueSound[] }>('ear', 'catalogue.json')
  return Array.isArray(all) ? all : all.sounds
}

/** What lies in the kit as files, under the same rules. */
export function kitSounds(): CatalogueSound[] {
  const plain = { learned: true, feel: { energy: 0.5, bright: 0.5, tense: 0.3, warm: 0.5 }, moods: {}, quality: 0.7 }
  // Only what sounds different counts as different: a tile in three pitches is one sound.
  const kinds = new Map<string, number>()
  const alike = (kind: string) => kinds.get(kind) ?? kinds.set(kind, 10_000 + kinds.size).get(kind)!
  return [
    ...json<{ sounds: KitSound[] }>('sfx', 'manifest.json').sounds.map((s): CatalogueSound => {
      const id = s.file.replace(/\.\w+$/, '')
      return { ...plain, id: `kit/${id}`, says: s.name, group: s.bed ? 'place' : 'thing', seconds: s.seconds, loop: s.bed, tonal: BELLS.test(id), alike: alike(id), file: join(KIT_DIR, 'sfx', s.file), main: s.main, words: s.words }
    }),
    ...json<{ sounds: SoftSound[] }>('stage', 'sounds', 'sounds.json').sounds
      .filter(s => !s.name.startsWith('key-'))
      .map((s): CatalogueSound => ({ ...plain, id: `stage/${s.name}`, says: s.what, group: /^(thud|shimmer|pull)$/.test(s.name) ? 'accent' : /^(click|drop)$/.test(s.name) ? 'thing' : 'move', seconds: 0.4, loop: false, tonal: BELLS.test(s.name), alike: alike(s.name.replace(/-[abc]$/, '')), file: join(KIT_DIR, 'stage', 'sounds', s.file), main: s.name === 'click' ? ['click', 'press', 'pressed'] : [], words: [] })),
  ].filter(s => existsSync(s.file!))
}

/** What isn't clean, or doesn't sound like what it says, is not offered. */
export const GOOD = 0.55

/** One line each: short enough for Claude to read all of it. The number at the end is the same for what sounds the same. */
export const rows = (all: CatalogueSound[]): string[] => {
  const many = new Map<number, number>()
  for (const s of all) many.set(s.alike, (many.get(s.alike) ?? 0) + 1)
  return all.map(s => `${s.id}: ${s.says} (${s.loop ? 'goes on' : `${s.seconds.toFixed(1)} s`}${s.tonal ? ', bell or note' : ''})${many.get(s.alike)! > 1 ? ` #${s.alike}` : ''}`)
}

const STOP = new Set('a an the of on in at to and with from into onto against over by as it its is are one soft quiet gentle low faint distant slow slowly small single sound noise someone something outside nearby'.split(' '))
const stem = (w: string) => {
  const s = w.toLowerCase().replace(/[^\p{L}]/gu, '')
  return s.length <= 4 ? s.replace(/s$/, '') : s.replace(/(ing|ers|er|ed|es|s)$/u, '').replace(/([^aeiou])\1$/, '$1').replace(/e$/, '')
}
const stems = (text: string) => [...new Set(text.split(/[\s,;/_-]+/).filter(w => !STOP.has(w.toLowerCase())).map(stem).filter(Boolean))]

const SHUT = ['close', 'shut', 'slam'].map(stem)
/** What is done, and not what it is done with. */
const DOES = new Set(['open', 'close', 'shut', 'slam', 'set', 'drop', 'hit', 'land', 'break', 'run', 'fall', 'slide', 'pull', 'press', 'grab', 'knock'].map(stem))

/** The sound for these words, or null. No good match means silence, which is better than a wrong sound. */
export function matchSound<T extends { main: string[]; words: string[] }>(ask: string, sounds: T[]): T | null {
  const want = stems(ask)
  const known = sounds.map(x => ({ x, main: new Set(x.main.map(stem)), all: new Set([...x.main, ...x.words].map(stem)) }))
  // A word that fits many sounds (door, water) says less than one that fits a single sound (espresso).
  const says = (w: string) => Math.log(1 + sounds.length / (1 + known.filter(k => k.all.has(w)).length))
  const total = want.reduce((t, w) => t + says(w), 0)
  let best: { x: T; score: number } | null = null
  const opens = want.includes(stem('open'))
  const shuts = want.some(w => SHUT.includes(w))
  for (const { x, main, all } of known) {
    if (!want.some(w => main.has(w))) continue
    // A door that opens never gets the sound of one that closes, however well the other words fit.
    if (opens !== shuts && (opens ? !all.has(stem('open')) && SHUT.some(w => all.has(w)) : all.has(stem('open')) && !SHUT.some(w => all.has(w)))) continue
    const score = want.reduce((t, w) => t + (main.has(w) ? 1 : all.has(w) ? 0.85 : 0) * says(w), 0) / total
    if (score >= 0.42 && (!best || score > best.score + 1e-6)) best = { x, score }
  }
  return best?.x ?? null
}

/** Whether two descriptions are about the same thing that happens: "a cup breaks on the tiles", "the coffee cup hits the floor and breaks". */
export function sameThing(a: string, b: string): boolean {
  const [x, y] = [stems(a), new Set(stems(b))]
  return x.filter(w => w.length > 2 && y.has(w)).length >= 2
}

/** The same over the whole catalogue: the first part of an id ("door/close") names the thing. */
export function soundFor(ask: string, all: CatalogueSound[]): CatalogueSound | null {
  return matchSound(ask, all.map(s => ({ s, main: s.main ?? s.id.split('/')[0]!.split('_'), words: s.words ?? `${s.id.split('/')[1] ?? ''} ${s.says}`.split(/[\s_,]+/) })))?.s ?? null
}

/** How differently two sounds feel, 0 to about 2. */
const apart = (a: CatalogueSound, b: CatalogueSound) => Math.hypot(a.feel.energy - b.feel.energy, a.feel.bright - b.feel.bright, a.feel.tense - b.feel.tense, a.feel.warm - b.feel.warm)

/**
 * Another sound for the same moment: of the same group, with the same feeling, as long, and different to the ear. A real thing is only
 * ever replaced by the same thing doing the same (another door that shuts for one that shuts), and when there is none, by silence.
 */
export function neighbour(s: CatalogueSound, all: CatalogueSound[], taken: Set<number>, fits: (c: CatalogueSound) => boolean = () => true): CatalogueSound | null {
  const real = s.group === 'thing' || s.group === 'place'
  const mine = new Set(stems(`${s.id} ${s.says}`))
  const thing = (x: CatalogueSound) => stems(x.id.split('/')[0]!)
  let best: { c: CatalogueSound; far: number } | null = null
  for (const c of all) {
    if (c.id === s.id || c.group !== s.group || c.loop !== s.loop || c.alike === s.alike || taken.has(c.alike) || c.tonal !== s.tonal || !fits(c)) continue
    const words = stems(`${c.id} ${c.says}`)
    const shared = words.filter(w => mine.has(w)).length / Math.max(1, Math.min(words.length, mine.size))
    // The thing itself has to be the same, not only what happens to it: a book that opens is no door.
    if (real && (shared < 0.5 || !(thing(s).some(w => words.includes(w)) || thing(c).some(w => mine.has(w) && !DOES.has(w))))) continue
    const far = apart(s, c) + 0.35 * Math.abs(Math.log2(c.seconds / s.seconds)) - 0.8 * shared - 0.4 * c.quality
    if (!best || far < best.far) best = { c, far }
  }
  // Too far away is no longer the same idea.
  return best && best.far < 1 ? best.c : null
}

/** A number that belongs to these words: the same film gets the same takes, and different films different ones. */
export function seedOf(key: string): number {
  let h = 7
  for (const c of key) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0
  return h % 10_000
}
