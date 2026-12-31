// Downloads only the seconds a scene needs, cuts them upright around the subject, and colours all clips of a video
// alike, so they look like they came out of one camera.
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cacheDir } from '../config.ts'
import { ffmpeg, probe, run } from '../exec.ts'
import { AGENT, commonsIsQuiet, slowSite, type Clip } from './footage-find.ts'
import type { Plan } from './plan.ts'

const safe = (id: string) => id.replace(/[^\w.-]/g, '_').slice(0, 80)

/** Fetch a little more than one scene needs: the next video may use the same clip for longer. Not from slow websites. */
const spare = (clip: Clip) => (slowSite(clip) ? 0.4 : 2)
const KEEP_BYTES = 3e9

export interface Part {
  file: string
  /** Where the wanted moment starts inside this file, in seconds. */
  from: number
}

/** The wanted seconds of a clip on this computer: from an earlier video, or downloaded now. */
export async function part(clip: Clip, from: number, seconds: number, signal?: AbortSignal): Promise<Part> {
  const dir = cacheDir('clips')
  const name = safe(clip.id)
  if (clip.kind === 'image') {
    const file = join(dir, `${name}.jpg`)
    if (!existsSync(file)) {
      const raw = `${file}.${randomUUID()}.raw`
      const tmp = `${file}.${randomUUID()}.part.jpg`
      try {
        const r = await fetch(clip.url, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]) })
        if (!r.ok || !/image\/jpe?g/.test(r.headers.get('content-type') ?? '')) throw new Error(`no photo (${r.status})`)
        writeFileSync(raw, Buffer.from(await r.arrayBuffer()))
        // Photos can be huge. 2400 dots high is all a slow move needs.
        await ffmpeg(['-f', 'mjpeg', '-i', raw, '-frames:v', '1', '-vf', "scale=-2:'min(2400,ih)':flags=lanczos", '-q:v', '2', tmp], { signal, timeoutMs: 30_000 })
        renameSync(tmp, file)
      } finally {
        rmSync(raw, { force: true })
      }
    }
    touch(file)
    return { file, from: 0 }
  }
  for (const f of readdirSync(dir)) {
    const m = /^(.*)@([\d.]+)\+([\d.]+)\.mp4$/.exec(f)
    if (!m || m[1] !== name) continue
    const at = Number(m[2])
    if (at <= from + 0.01 && at + Number(m[3]) >= from + seconds - 0.01) {
      touch(join(dir, f))
      return { file: join(dir, f), from: from - at }
    }
  }
  if (clip.url.includes('wikimedia.org') && commonsIsQuiet()) throw new Error('Commons asked us to wait')
  const at = Math.max(0, Number((from - 0.2).toFixed(2)))
  const want = Math.min(clip.dur - at, from - at + seconds + spare(clip))
  const tmp = join(dir, `${name}.${randomUUID()}.part.mp4`)
  await ffmpeg(
    ['-user_agent', AGENT, '-rw_timeout', '15000000', '-ss', at.toFixed(2), '-i', clip.url, '-t', want.toFixed(2), '-map', '0:v:0', '-an', '-vf', "scale=-2:'min(1920,ih)':flags=lanczos,setsar=1", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', tmp],
    { signal, timeoutMs: 80_000 },
  )
  const real = (await probe(tmp)).duration
  if (real < seconds * 0.6) {
    rmSync(tmp, { force: true })
    throw new Error('too short')
  }
  const file = join(dir, `${name}@${at}+${real.toFixed(2)}.mp4`)
  renameSync(tmp, file)
  return { file, from: from - at }
}

const touch = (file: string) => {
  try {
    utimesSync(file, new Date(), new Date())
  } catch {}
}

/** Forgets the clips that were not used for the longest time. */
export function tidyClips(most = KEEP_BYTES): void {
  const dir = cacheDir('clips')
  const files = readdirSync(dir).map(f => ({ file: join(dir, f), ...pickStat(join(dir, f)) })).sort((a, b) => b.used - a.used)
  let total = 0
  for (const f of files) {
    const halfDone = /\.(part\.\w+|raw)$/.test(f.file) && Date.now() - f.used > 3_600_000
    if (halfDone || (total += f.bytes) > most) rmSync(f.file, { force: true })
  }
}
const pickStat = (file: string) => {
  try {
    const s = statSync(file)
    return { bytes: s.size, used: s.mtimeMs }
  } catch {
    return { bytes: 0, used: 0 }
  }
}

// Colour

export interface Look {
  /** Average brightness (0 to 255), strength of colour, and the two colour axes around 128. */
  y: number
  sat: number
  u: number
  v: number
  /** Brightness of the band where the captions sit. */
  band: number
}

/** Reads the average light and colour of the part of the picture that will be seen. */
export async function measure(file: string, from: number, crop: string, video: boolean, signal?: AbortSignal): Promise<Look> {
  const filter = `${video ? 'fps=1,' : ''}${crop},scale=108:192,format=yuv420p`
  const read = async (vf: string) => {
    const r = await run('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', ...(video ? ['-ss', from.toFixed(2)] : []), '-i', file, ...(video ? ['-t', '4'] : []), '-vf', `${vf},signalstats,metadata=print:file=-`, '-f', 'null', '-'], { signal, timeoutMs: 20_000 })
    const mean = (key: string) => {
      const all = [...r.stdout.matchAll(new RegExp(`signalstats\\.${key}=([\\d.]+)`, 'g'))].map(m => Number(m[1]))
      return all.reduce((a, b) => a + b, 0) / Math.max(1, all.length)
    }
    return { y: mean('YAVG'), sat: mean('SATAVG'), u: mean('UAVG'), v: mean('VAVG') }
  }
  const [all, low] = await Promise.all([read(filter), read(`${filter},crop=108:38:0:126`)])
  return { ...all, band: low.y }
}

/** How bright and how colourful each mood wants its pictures. */
const MOOD_LIGHT: Record<Plan['mood'], { y: number; sat: number; contrast: number }> = {
  sad: { y: 82, sat: 0.78, contrast: 1.02 },
  calm: { y: 108, sat: 0.9, contrast: 1.0 },
  hopeful: { y: 104, sat: 0.96, contrast: 1.04 },
  happy: { y: 122, sat: 1.08, contrast: 1.04 },
  excited: { y: 112, sat: 1.12, contrast: 1.1 },
  romantic: { y: 100, sat: 0.96, contrast: 1.0 },
  tense: { y: 76, sat: 0.72, contrast: 1.1 },
  angry: { y: 84, sat: 0.9, contrast: 1.14 },
  funny: { y: 118, sat: 1.08, contrast: 1.04 },
}

const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
/** How far a colour leans to red, green and blue, whatever its brightness. */
export function lean(hex: string): [number, number, number] {
  const c = [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16) / 255)
  const mean = (c[0]! + c[1]! + c[2]!) / 3
  const most = Math.max(0.12, ...c.map(v => Math.abs(v - mean)))
  return c.map(v => (v - mean) / most) as [number, number, number]
}

/**
 * The same gentle recipe for every clip, plus a small correction towards the middle of the whole set:
 * half the way in brightness, a third of the way in colour. Shadows lean to the plan's ground, light to its accent.
 */
export function grade(look: Look, all: Look[], plan: Pick<Plan, 'mood' | 'look'>, lifted = false): string {
  const mood = MOOD_LIGHT[plan.mood]
  const mean = (f: (l: Look) => number) => all.reduce((t, l) => t + f(l), 0) / Math.max(1, all.length)
  const goal = (mood.y + mean(l => l.y)) / 2 + (lifted ? 8 : 0)
  const power = Math.log(clamp(look.y, 16, 235) / 255) / Math.log(clamp(goal, 40, 200) / 255)
  const gamma = clamp(1 + (power - 1) * 0.55, 0.78, 1.4)
  const sat = clamp(mood.sat * (1 + (clamp(mean(l => l.sat), 6, 60) / clamp(look.sat, 4, 90) - 1) * 0.35), 0.55, 1.35)
  const du = clamp((mean(l => l.u) - look.u) * 0.33, -7, 7)
  const dv = clamp((mean(l => l.v) - look.v) * 0.33, -7, 7)
  const s = lean(plan.look.ground).map(n => n * 0.045)
  const h = lean(plan.look.accent).map(n => n * 0.04)
  const n = (x: number) => x.toFixed(3)
  return [
    `eq=gamma=${n(gamma)}:contrast=${n(mood.contrast)}:saturation=${n(sat)}`,
    `lutyuv=u='clip(val${du < 0 ? '-' : '+'}${Math.abs(du).toFixed(1)},0,255)':v='clip(val${dv < 0 ? '-' : '+'}${Math.abs(dv).toFixed(1)},0,255)'`,
    `colorbalance=rs=${n(s[0]!)}:gs=${n(s[1]!)}:bs=${n(s[2]!)}:rh=${n(h[0]!)}:gh=${n(h[1]!)}:bh=${n(h[2]!)}`,
  ].join(',')
}

/** An upright window around the subject, as big as the picture allows. */
export function window(w: number, h: number, x: number): string {
  if (w / h <= 9 / 16) return `crop=iw:'2*floor(iw*8/9)':0:(ih-oh)*0.35`
  return `crop='2*floor(ih*9/32)':ih:'clip(iw*${clamp(x, 0, 1).toFixed(3)}-ow/2,0,iw-ow)':0`
}

export interface CutInput {
  part: Part
  clip: Pick<Clip, 'kind' | 'w' | 'h'>
  /** Where the subject is across the picture, 0 to 1. */
  x: number
  colour: string
  seconds: number
  /** 1 is normal speed; 1.25 makes it last a quarter longer. */
  slower: number
  /** Brightness under the captions, to decide how much shade they need. */
  band: number
  /** Which way a photo glides: 1 to the right, -1 to the left. */
  way: 1 | -1
  /** A lively video glides twice as fast. */
  lively?: boolean
  out: string
  signal?: AbortSignal
}

/**
 * A photo becomes a slow camera move along it, past the subject. It moves whole dots per frame, because half dots
 * make a slow move tremble.
 */
export function glide(o: Pick<CutInput, 'clip' | 'x' | 'seconds' | 'way' | 'lively'>): string {
  const frames = Math.ceil(o.seconds * 30)
  const step = o.lively ? 2 : 1
  const travel = Math.min(frames * step, 420)
  const scale = Math.max(1920 / o.clip.h, (1080 + travel) / o.clip.w)
  const [w, h] = [2 * Math.ceil((o.clip.w * scale) / 2), 2 * Math.ceil((o.clip.h * scale) / 2)]
  const middle = clamp(o.x * w - 540, travel / 2, w - 1080 - travel / 2)
  const from = Math.round(middle - (o.way * travel) / 2)
  return `scale=${w}:${h}:flags=lanczos,setsar=1,format=yuv444p,{colour},loop=loop=-1:size=1:start=0,setpts=N/30/TB,crop=1080:1920:'clip(${from}${o.way > 0 ? '+' : '-'}${step}*n,0,iw-1080)':${Math.round((h - 1920) * 0.35)}`
}

/** White captions disappear on a bright picture, so bright clips get a soft shade behind them. */
export const shadeFor = (band: number): number => Number(clamp((band - 95) / 230, 0, 0.36).toFixed(2))

/** A smooth hill of shadow around the captions: nothing in the upper part, full strength where the words are. */
async function shadeFile(strength: number): Promise<string> {
  const file = join(cacheDir('stills'), `shade2-${Math.round(strength * 100)}.png`)
  if (existsSync(file)) return file
  const tmp = `${file}.${randomUUID()}.png`
  await ffmpeg(['-f', 'lavfi', '-i', 'color=black:s=1080x1920,format=rgba', '-vf', `geq=r=0:g=0:b=0:a='255*${strength}*(1-cos(PI*clip((Y/H-0.40)/0.36,0,1)))/2'`, '-frames:v', '1', tmp])
  renameSync(tmp, file)
  return file
}

export async function cut(o: CutInput): Promise<void> {
  const video = o.clip.kind === 'video'
  const shade = shadeFor(o.band)
  const main = video
    ? [...(o.slower > 1.01 ? [`setpts=${o.slower.toFixed(3)}*PTS`] : []), 'fps=30', window(o.clip.w, o.clip.h, o.x), 'scale=1080:1920:flags=lanczos,setsar=1,unsharp=5:5:0.35', 'format=yuv444p', o.colour, `tpad=stop_mode=clone:stop_duration=${o.seconds.toFixed(1)}`].join(',')
    : glide(o).replace('{colour}', o.colour)
  // A little film grain sits on everything, so photos and videos from different cameras feel like one roll.
  const last = 'noise=c0s=5:c0f=t+u,format=yuv420p'
  const graph = shade > 0.02 ? `[0:v]${main}[m];[m][1:v]overlay=0:0,${last}[o]` : `[0:v]${main},${last}[o]`
  await ffmpeg(
    [
      ...(video ? ['-ss', o.part.from.toFixed(3)] : []),
      '-i', o.part.file,
      ...(shade > 0.02 ? ['-i', await shadeFile(shade)] : []),
      '-filter_complex', graph,
      '-map', '[o]', '-t', o.seconds.toFixed(3), '-r', '30',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', '30', '-movflags', '+faststart', o.out,
    ],
    { signal: o.signal, timeoutMs: 120_000 },
  )
}
