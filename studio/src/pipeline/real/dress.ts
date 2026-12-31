// The same real things in every style, each in its own look. The page, the logo, the face and the person's own photos are what they are; a drawn
// film gets a copy of them that belongs to its world (drawn from life in pencil, flat with thick ink in the cartoon). The copies are made
// once, before the scenes, so nothing has to be worked out in every single picture of the film. The scenes show them with Kit.real().
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Style } from '../../types.ts'
import { ffmpeg, probe } from '../../exec.ts'
import type { OwnFile, Plan } from '../plan.ts'
import type { Real } from './types.ts'

export interface DressInput {
  /** The project of the film. Every `file` and `look` is a path inside it. */
  root: string
  plan: Plan
  reals: Real[]
  signal?: AbortSignal
}
/** Makes the copies and writes their names into `look` of each state. What can't be made keeps the picture as it is. */
export type Dress = (o: DressInput) => Promise<void>

const DRESSERS: Partial<Record<Style, () => Promise<{ dress: Dress }>>> = {
  cartoon: () => import('./dress-cartoon.ts'),
  sketch: () => import('./dress-sketch.ts'),
  '3d': () => import('./dress-3d.ts'),
}

/** The person's own photos and clips, as things a scene can show like any other. Their id is the name of the file. */
export function ownReals(dir: string, root: string, own: OwnFile[]): Real[] {
  mkdirSync(join(root, 'assets'), { recursive: true })
  return own.map((f): Real => {
    if (!existsSync(join(root, 'assets', f.name))) copyFileSync(join(dir, f.name), join(root, 'assets', f.name))
    return { id: f.name, kind: f.kind === 'video' ? 'clip' : 'photo', what: f.about ?? 'the person’s own', title: f.about ?? '', source: '', credit: null, scale: 1, states: [{ file: `assets/${f.name}`, w: f.width, h: f.height, spots: [] }], ...(f.seconds ? { seconds: f.seconds } : {}) }
  })
}

/** Everything real that is in this film, in the look of its style. Never stops a film: without a copy the picture itself is shown. */
export async function dressReals(o: DressInput): Promise<Real[]> {
  const used = new Set(o.plan.scenes.flatMap(s => [...s.real, ...(s.own ? [s.own] : [])]))
  const reals = o.reals.filter(r => used.has(r.id)).map(r => ({ ...r, states: r.states.map(s => ({ ...s })) }))
  const by = DRESSERS[o.plan.style]
  if (!reals.length || !by) return reals
  try {
    await (await by()).dress({ ...o, reals })
  } catch (err) {
    if (o.signal?.aborted) throw err
    console.error(`The real things keep their own look: ${(err as Error).message.slice(0, 200)}`)
  }
  for (const r of reals) for (const s of r.states) if (s.look && !existsSync(join(o.root, s.look))) delete s.look
  return reals
}

/** Clips style: what was found takes the place of a clip from a library, over the whole picture. Their own files go first. */
export async function asClips(o: DressInput & { dir: string }): Promise<{ plan: Plan; files: OwnFile[]; credits: string[] }> {
  const files: OwnFile[] = [], credits: string[] = []
  const made = new Map<string, string | null>()
  const file = async (id: string): Promise<string | null> => {
    const r = o.reals.find(x => x.id === id)
    const last = r?.states[r.states.length - 1]
    if (!r || !last || r.kind === 'logo') return null
    const name = `real-${id}.${r.kind === 'clip' ? 'mp4' : 'jpg'}`
    try {
      const from = join(o.root, last.file)
      if (r.kind === 'clip') copyFileSync(from, join(o.dir, name))
      // A page is as tall as it is long: its upper part is what somebody sees.
      else await ffmpeg(['-i', from, '-frames:v', '1', '-vf', "crop=iw:'min(ih,iw*16/9)':0:0,scale='if(gt(a,9/16),-2,1440)':'if(gt(a,9/16),2560,-2)'", '-q:v', '2', join(o.dir, name)], { signal: o.signal })
      const p = await probe(join(o.dir, name))
      files.push({ name, kind: r.kind === 'clip' ? 'video' : 'image', width: p.width, height: p.height, about: r.title || r.what, ...(r.kind === 'clip' ? { seconds: p.duration } : {}) })
      if (r.credit) credits.push(r.credit)
      return name
    } catch (err) {
      if (o.signal?.aborted) throw err
      return null
    }
  }
  const scenes: Plan['scenes'] = []
  for (const s of o.plan.scenes) {
    let own = s.own
    for (const id of own ? [] : s.real) {
      if (!made.has(id)) made.set(id, await file(id))
      own = made.get(id) ?? null
      if (own) break
    }
    scenes.push({ ...s, own })
  }
  return { plan: { ...o.plan, scenes }, files, credits }
}
