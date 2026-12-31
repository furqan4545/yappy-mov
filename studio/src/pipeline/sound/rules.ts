// The rules about the ear, not about taste. They hold for every film, whoever chose its sounds. All numbers are seconds as they are
// heard; the sheet has the times of the film as it was directed, and that one plays a little slower.
import { SPEED } from '../finish.ts'
import type { CatalogueSound } from './catalogue.ts'

export type Role = 'thing' | 'move' | 'accent' | 'place'

export interface SheetSound {
  /** Second of the film, as directed, at which it is heard loudest, or begins when it goes on. */
  at: number
  id: string
  why: string
  /** thing: something real that is seen or talked about. move: something big moves. accent: carries a moment of the film. place: lies under a scene. */
  role: Role
  /** Louder or softer than usual for its role, in dB. */
  level: number
  /** For what goes on: rain, typing, steps. */
  until?: number
  dur?: number
  /** Where it happens in the picture, -1 left to 1 right, when that is known. */
  side?: number
}

/** The same sound at most twice, this far apart, and only so many sounds of a film may come back at all. */
export const SAME = { most: 2, apart: 8, back: 2 }
/** Bells, chimes and notes: at most two in a film, and never close together. */
export const BELLS = { most: 2, apart: 5 }
export const A_SECOND = 1
export const IN_ONE_SECOND = 3
/** Room before what matters. */
export const ROOM = 0.7

export const film = (heard: number) => heard * SPEED
export const mostSounds = (seconds: number) => Math.max(3, Math.floor((seconds / SPEED) * A_SECOND))
export const mostMoves = (seconds: number) => Math.max(2, Math.round(seconds / SPEED / 7))
export const mostAccents = (seconds: number) => Math.min(4, Math.max(2, Math.round(seconds / SPEED / 15)))

export interface Breach {
  /** The sounds it is about, by their place in the sheet. Without one of them it is right again. */
  of: number[]
  says: string
}

const s = (t: number) => `${t.toFixed(1)} s`

/** Everything that breaks a rule, one sentence each, in the order of the film. */
export function breaches(sounds: SheetSound[], seconds: number, known: Map<string, CatalogueSound>): Breach[] {
  const out: (Breach & { at: number })[] = []
  const say = (of: number[], says: string) => out.push({ of, says, at: Math.max(...of.map(k => sounds[k]!.at)) })
  const all = sounds.map((x, k) => ({ x, k, c: known.get(x.id) })).sort((a, b) => a.x.at - b.x.at)
  for (const { x, k, c } of all) {
    if (!c) say([k], `There is no sound called "${x.id}": take a name from the catalogue, letter by letter`)
    if (!(x.at >= 0) || x.at > seconds - 0.2) say([k], `${x.id} is at ${s(x.at)}, but the film goes from 0 to ${s(seconds)}`)
  }
  const there = all.filter((x): x is typeof x & { c: CatalogueSound } => !!x.c)
  const short = there.filter(a => a.x.role !== 'place')

  // The same to an ear, whatever it is called.
  const back: number[] = []
  for (const [n, b] of there.entries()) {
    const before = there.slice(0, n).filter(a => a.c.alike === b.c.alike)
    const last = before[before.length - 1]
    if (!last) continue
    const name = last.c.id === b.c.id ? 'is the same sound as the one' : `sounds the same as ${last.c.id}`
    const goesOn = 'choose something else, leave it out, or make it one sound that goes on with "until"'
    if (b.x.at - (last.x.until ?? last.x.at) < film(SAME.apart)) say([last.k, b.k], `${b.c.id} at ${s(b.x.at)} ${name} at ${s(last.x.at)}, too soon after it: ${goesOn}`)
    else if (before.length >= SAME.most) say([...before.map(a => a.k), b.k], `${b.c.id} at ${s(b.x.at)} is heard for the third time: choose something else or leave it out`)
    else if (b.x.role !== 'place') back.push(b.k)
  }
  if (back.length > SAME.back) say(back, `${back.length} sounds come back a second time, and ${SAME.back} is the most in a film: choose something else for the others or leave them out`)

  const bells = short.filter(a => a.c.tonal)
  for (const [n, b] of bells.entries()) {
    const last = bells[n - 1]
    if (n >= BELLS.most) say(bells.map(a => a.k), `${b.c.id} at ${s(b.x.at)} is bell or note number ${n + 1}, and ${BELLS.most} is the most in a film: choose something without a tone or leave it out`)
    else if (last && (b.x.at - last.x.at < film(BELLS.apart) || b.c.id.split('/')[0] === last.c.id.split('/')[0])) say([last.k, b.k], `${b.c.id} at ${s(b.x.at)} is a second bell ${b.x.at - last.x.at < film(BELLS.apart) ? `within ${BELLS.apart} s` : 'of the same kind'}: choose something else or leave it out`)
  }

  for (const [n, b] of short.entries()) {
    const near = short.slice(0, n + 1).filter(a => b.x.at - a.x.at < film(1))
    if (near.length > IN_ONE_SECOND) say(near.map(a => a.k), `There are ${near.length} sounds within one second at ${s(b.x.at)}, and ${IN_ONE_SECOND} is the most`)
  }
  for (const a of short.filter(a => a.x.role === 'accent')) {
    // What swells up to the same moment belongs to it.
    const before = short.filter(b => b !== a && a.x.at - b.x.at > film(0.15) && a.x.at - b.x.at < film(ROOM) && b.x.until === undefined)
    if (before.length) say(before.map(b => b.k), `${before.map(b => b.c.id).join(' and ')} right before ${a.c.id} at ${s(a.x.at)} takes its room: nothing in the ${ROOM} s before an accent`)
  }
  const many = (role: Role, most: number, says: (n: number) => string) => {
    const of = there.filter(a => a.x.role === role)
    if (of.length > most) say(of.map(a => a.k), says(of.length))
  }
  many('move', mostMoves(seconds), n => `There are ${n} soft movements, and ${mostMoves(seconds)} is the most here: a thing that moves makes no sound only because it moves`)
  many('accent', mostAccents(seconds), n => `There are ${n} accents, and ${mostAccents(seconds)} is the most here: when everything is important, nothing is`)
  if (short.length > mostSounds(seconds)) say(short.map(a => a.k), `There are ${short.length} sounds, and ${mostSounds(seconds)} is the most here: leave out what is missed least`)

  const places = there.filter(a => a.x.role === 'place')
  for (const [n, b] of places.entries()) {
    const under = places.slice(0, n).find(a => (a.x.until ?? seconds) - b.x.at > film(1.5))
    if (under) say([under.k, b.k], `${b.c.id} begins at ${s(b.x.at)} while ${under.c.id} still goes on: one place at a time`)
  }
  return out.sort((a, b) => a.at - b.at).map(({ of, says }) => ({ of, says }))
}

const WEIGHT: Record<Role, number> = { move: 0, place: 2, thing: 2.4, accent: 3 }
/** What is missed least goes first: soft movements, bells, and what isn't very good. */
const weight = (x: SheetSound, c?: CatalogueSound) => WEIGHT[x.role] + x.level / 12 + (c ? c.quality * 0.5 - (c.tonal ? 0.6 : 0) : -9)

/** Takes out the weakest of what breaks a rule, one after the other, until all of them hold. */
export function takeOut(sounds: SheetSound[], seconds: number, known: Map<string, CatalogueSound>): { left: SheetSound[]; out: { sound: SheetSound; why: string }[] } {
  const left = [...sounds]
  const out: { sound: SheetSound; why: string }[] = []
  for (let wrong = breaches(left, seconds, known)[0]; wrong; wrong = breaches(left, seconds, known)[0]) {
    // Of two that weigh the same the later one goes: that is the repeat.
    const k = wrong.of.reduce((a, b) => {
      const d = weight(left[a]!, known.get(left[a]!.id)) - weight(left[b]!, known.get(left[b]!.id))
      return d < -1e-9 || (Math.abs(d) < 1e-9 && left[a]!.at > left[b]!.at) ? a : b
    })
    out.push({ sound: left.splice(k, 1)[0]!, why: wrong.says })
  }
  return { left: left.sort((a, b) => a.at - b.at), out }
}
