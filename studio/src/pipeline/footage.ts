// Real clips for the "clips" style: finds them, lets Claude choose, and puts one ready file per scene into the video.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ffmpeg } from '../exec.ts'
import { choose, type Choice, type Chosen, type Pick } from './footage-choose.ts'
import { cut, grade, measure, part, tidyClips, window, type Look, type Part } from './footage-cut.ts'
import { match, ownLibrary, slowSite } from './footage-find.ts'
import type { OwnFile, Plan } from './plan.ts'
import type { TimedScene } from './project.ts'

export interface SceneMedia {
  /** File name inside video/assets */
  file: string
  kind: 'image' | 'video'
  /** Where to start in the clip, in seconds. */
  from: number
}

export interface GatherInput {
  dir: string
  /** The HyperFrames project: put files in root/assets. */
  root: string
  plan: Plan
  scenes: TimedScene[]
  own: OwnFile[]
  model?: string
  signal?: AbortSignal
  /** done scenes, all scenes */
  onScene?: (done: number, all: number) => void
}

const LIVELY = new Set<Plan['mood']>(['happy', 'excited', 'funny', 'angry'])

interface Ready extends Pick {
  scene: TimedScene
  part: Part
  /** 1 is normal speed. A clip that is a little too short is slowed down instead of thrown away. */
  slower: number
}

/** One picture on screen. Usually a whole scene; long scenes have two. */
export interface Shot extends TimedScene {
  scene: string
}

/** A single clip gets boring after a few seconds, so long scenes change picture where the thought does: at a pause or a comma near the middle. */
export function shots(scenes: TimedScene[], mood: Plan['mood']): Shot[] {
  const longest = LIVELY.has(mood) ? 4 : 5.2
  return scenes.flatMap((s): Shot[] => {
    const whole = { ...s, scene: s.id }
    const length = s.end - s.start
    if (length <= longest || s.own) return [whole]
    const breaks = s.words.slice(1).map((w, k) => {
      const before = s.words[k]!
      const at = Math.round((w.start - 0.1) * 30) / 30
      const share = (at - s.start) / length
      const pause = Math.min(1, (w.start - before.end) * 3) + (/[.!?…]$/.test(before.text) ? 1 : /[,;:]$/.test(before.text) ? 0.6 : 0)
      return { at, k, value: at - s.start < 1.8 || s.end - at < 1.8 ? -1 : pause + 1 - Math.abs(share - 0.5) * 3 }
    })
    const best = breaks.sort((a, b) => b.value - a.value)[0]
    if (!best || best.value < 0.3) return [whole]
    return [
      { ...whole, end: best.at, words: s.words.slice(0, best.k + 1) },
      { ...whole, id: `${s.id}b`, start: best.at, from: s.words[best.k + 1]!.src, words: s.words.slice(best.k + 1) },
    ]
  })
}

/** One piece of media per scene, in order, 1080x1920, 30 fps, at least as long as the scene. */
export async function gatherClips(o: GatherInput): Promise<{ media: SceneMedia[]; credits: string[]; costUsd: number }> {
  const { dir, root, plan, signal } = o
  const scenes = shots(o.scenes, plan.mood)
  mkdirSync(join(dir, 'footage'), { recursive: true })
  // A video that was interrupted keeps its choice.
  const kept = join(dir, 'footage.json')
  let costUsd = 0
  let chosen: Chosen
  if (existsSync(kept)) chosen = JSON.parse(readFileSync(kept, 'utf8')) as Chosen
  else {
    const r = await choose({ ...o, scenes })
    chosen = { scenes: r.scenes, spares: r.spares }
    costUsd = r.costUsd
    writeFileSync(kept, JSON.stringify(chosen, null, 1))
  }

  // Every scene downloads at once. Half of the progress is downloading, the other half is cutting.
  let halves = 0
  const step = () => {
    if (++halves % 2 === 0) o.onScene?.(Math.min(scenes.length, halves / 2), scenes.length)
  }
  const used = new Map<string, number>()
  const ready = await Promise.all(
    scenes.map(async (scene): Promise<Ready | null> => {
      const c = chosen.scenes.find(x => x.scene === scene.id)
      const got = c && (await firstToArrive(c, scene, dir, used, signal))
      if (got) step()
      return got ?? null
    }),
  )
  signal?.throwIfAborted()

  // Nothing chosen, or its website is down.
  if (ready.includes(null)) {
    const soon = AbortSignal.any([AbortSignal.timeout(RESCUE), ...(signal ? [signal] : [])])
    for (const [k, scene] of scenes.entries()) {
      if (ready[k]) continue
      ready[k] = await secondBest(scene, chosen.spares, ready, dir, used, soon)
      step()
    }
    signal?.throwIfAborted()
  }

  const crops = ready.map(r => r && window(r.clip.w, r.clip.h, r.x))
  const looks = await Promise.all(ready.map((r, k) => (r ? measure(r.part.file, r.part.from, crops[k]!, r.clip.kind === 'video', signal).catch(() => null) : null)))
  const known = looks.filter((l): l is Look => !!l)
  const middle: Look = { y: 100, sat: 20, u: 128, v: 128, band: 100 }

  const cuts = await Promise.all(
    scenes.map(async (scene, k): Promise<string> => {
      const r = ready[k]
      const alone = scene.id === scene.scene && scenes[k + 1]?.scene !== scene.scene
      // The last shot of a scene runs a little longer than the scene, so its end is never empty.
      const more = scenes[k + 1]?.scene === scene.scene ? 0 : 0.2
      const seconds = scene.end - scene.start + more
      const out = join(alone ? join(root, 'assets') : join(dir, 'footage'), `${scene.id}.mp4`)
      if (r) {
        const look = looks[k] ?? middle
        const lifted = plan.music.liftAt !== null && scene.from >= plan.music.liftAt
        await cut({ part: r.part, clip: r.clip, x: r.x, colour: grade(look, known.length ? known : [middle], plan, lifted), seconds, slower: r.slower, band: look.band, way: k % 2 ? -1 : 1, lively: LIVELY.has(plan.mood), out, signal })
      } else await plainGround(plan, seconds, out, signal)
      step()
      return out
    }),
  )
  const media = await Promise.all(
    o.scenes.map(async (scene): Promise<SceneMedia> => {
      const mine = cuts.filter((_, k) => scenes[k]!.scene === scene.id)
      const file = `${scene.id}.mp4`
      if (mine.length > 1) {
        const list = join(dir, 'footage', `${scene.id}.txt`)
        writeFileSync(list, mine.map(f => `file '${resolve(f).replaceAll("'", "'\\''")}'`).join('\n'))
        await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', join(root, 'assets', file)], { signal })
      }
      return { file, kind: 'video', from: 0 }
    }),
  )
  o.onScene?.(scenes.length, scenes.length)
  tidyClips()
  // CC BY asks for the name, the licence, a link, and a word about what was changed.
  const credits = [...new Set(ready.flatMap(r => (r?.clip.credit ? [`${r.clip.credit}, cut and coloured${r.clip.page ? `: ${r.clip.page}` : ''}`] : [])))]
  return { media, credits, costUsd }
}

/** Gets one clip ready for a scene, or null when that isn't possible. */
async function load(p: Pick, scene: TimedScene, dir: string, used: Map<string, number>, signal?: AbortSignal, other = false): Promise<Ready | null> {
  const { clip } = p
  const need = scene.end - scene.start + 0.2
  const slower = clip.kind === 'video' ? Math.min(1.5, Math.max(1, need / Math.max(0.1, clip.dur - 0.1))) : 1
  const take = need / slower
  let from = 0
  if (clip.kind === 'video') {
    // Start a moment before the still, so the scene shows what Claude saw. A second visit shows another moment.
    const last = Math.max(0, clip.dur - take - 0.05)
    const first = used.get(clip.id)
    from = first === undefined ? Math.min(last, Math.max(0, clip.at - take * 0.3)) : first + take + 1 <= last ? first + take + 1 : Math.max(0, first - take - 1)
    if (other && first !== undefined && Math.abs(from - first) < take) return null
  }
  used.set(clip.id, from)
  try {
    const got = clip.own ? { file: join(dir, clip.own), from } : await part(clip, from, Math.min(take, clip.dur || take), signal)
    return { ...p, scene, part: got, slower }
  } catch {
    return null
  }
}

/** How long the first choice gets before its backup starts downloading too, and when we stop waiting. */
const HEAD_START = 6_000
const PATIENCE = { alone: 16_000, both: 32_000 }
/** All replacements together may take this long. After that, clips we already have are shown again. */
const RESCUE = 30_000

/** Starts with the first choice, and doesn't let one slow website hold up the whole video. */
async function firstToArrive(c: Choice, scene: TimedScene, dir: string, used: Map<string, number>, signal?: AbortSignal): Promise<Ready | null> {
  const stop = new AbortController()
  const both = AbortSignal.any([stop.signal, ...(signal ? [signal] : [])])
  const timer = setTimeout(() => stop.abort(), c.backup ? PATIENCE.both : PATIENCE.alone)
  try {
    const first = c.pick ? load(c.pick, scene, dir, used, both) : Promise.resolve(null)
    if (!c.backup) return await first
    const early = await Promise.race([first, new Promise<undefined>(r => setTimeout(r, HEAD_START, undefined))])
    if (early) return early
    const second = load(c.backup, scene, dir, used, both)
    return (await Promise.race([first.then(r => r ?? second), second.then(r => r ?? first)])) ?? null
  } finally {
    clearTimeout(timer)
    stop.abort()
  }
}

/** Another good clip for a scene that has none: a spare Claude picked, one that fits very well, another moment of a clip we already have, or a photo. */
async function secondBest(scene: TimedScene, spares: Pick[], ready: (Ready | null)[], dir: string, used: Map<string, number>, signal?: AbortSignal): Promise<Ready | null> {
  const fits = match(ownLibrary(), scene.search, scene.picture, 40).map(f => ({ clip: f.clip, x: 0.5, score: f.score })).filter(f => !used.has(f.clip.id))
  const quick = fits.filter(f => !slowSite(f.clip))
  const at = ready.findIndex(r => r?.scene.id === scene.id)
  // The farthest scene first, so the same place isn't seen twice in a row.
  const others = ready.filter((r): r is Ready => !!r && r.clip.kind === 'video' && !r.clip.own).sort((a, b) => Math.abs(ready.indexOf(b) - at) - Math.abs(ready.indexOf(a) - at))
  const seenOnce = others.filter(r => others.filter(x => x.clip.id === r.clip.id).length === 1)
  const tries: Pick[] = [
    ...spares.filter(p => !used.has(p.clip.id)),
    ...quick.filter(f => f.score > 0.9).slice(0, 3),
    ...seenOnce.map(r => ({ clip: r.clip, x: r.x })),
    ...quick.slice(0, 2),
    ...fits.filter(f => slowSite(f.clip)).slice(0, 2),
    ...others.map(r => ({ clip: r.clip, x: r.x })),
  ]
  for (const p of tries) {
    const r = await load(p, scene, dir, used, signal, true)
    if (r) return r
  }
  return others[0] ? { ...others[0], scene } : null
}

/** The last resort, when every website is down: slow light in the video's own colours. */
async function plainGround(plan: Plan, seconds: number, out: string, signal?: AbortSignal): Promise<void> {
  const c = [plan.look.ground, plan.look.second, plan.look.ground].map(x => `0x${x.slice(1)}`)
  await ffmpeg(['-f', 'lavfi', '-i', `gradients=s=540x960:r=30:c0=${c[0]}:c1=${c[1]}:c2=${c[2]}:n=3:speed=0.012:seed=${plan.title.length}`, '-t', seconds.toFixed(2), '-vf', 'gblur=sigma=40,scale=1080:1920,noise=alls=5:allf=t', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', '30', '-pix_fmt', 'yuv420p', out], { signal })
}
