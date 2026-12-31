// Small stills of the clips, laid out as numbered sheets, so Claude can choose with its eyes.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cacheDir } from '../config.ts'
import { ffmpeg } from '../exec.ts'
import { AGENT, commonsIsQuiet, heardFromCommons, type Clip } from './footage-find.ts'
import type { ToolImage } from './tools.ts'

const TILE = { w: 384, h: 216, across: 4, down: 6 }
const safe = (id: string) => id.replace(/[^\w.-]/g, '_').slice(0, 80)

/** Stills of our own clips ship with the studio, so nothing has to be downloaded to look at them. */
const SHIPPED = join(import.meta.dirname, 'footage-stills')

/** A small picture of the clip, or null when its website doesn't answer. Kept for the next video. */
export async function still(clip: Clip, dir: string, signal?: AbortSignal): Promise<string | null> {
  const shipped = join(SHIPPED, `${safe(clip.id)}.jpg`)
  if (existsSync(shipped)) return shipped
  const file = join(cacheDir('stills'), `${safe(clip.id)}.jpg`)
  if (existsSync(file) && statSync(file).size > 500) return file
  const part = `${file}.${randomUUID()}.part.jpg`
  try {
    if (clip.own) {
      // Never kept in the shared folder: these are private.
      const mine = join(dir, `still-${safe(clip.own)}.jpg`)
      if (!existsSync(mine)) await ffmpeg([...(clip.dur ? ['-ss', String(clip.at)] : []), '-i', join(dir, clip.own), '-frames:v', '1', '-vf', 'scale=480:480:force_original_aspect_ratio=decrease', '-q:v', '4', mine], { signal, timeoutMs: 20_000 })
      return mine
    }
    const commons = clip.thumb?.includes('wikimedia.org')
    if (commons && commonsIsQuiet()) return null
    if (clip.thumb) {
      const r = await fetch(clip.thumb, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.any([AbortSignal.timeout(8000), ...(signal ? [signal] : [])]) })
      if (r.ok && /image/.test(r.headers.get('content-type') ?? '')) {
        writeFileSync(part, Buffer.from(await r.arrayBuffer()))
        renameSync(part, file)
        return file
      }
      heardFromCommons(r)
      if (commons) return null
    }
    await ffmpeg(['-user_agent', AGENT, '-rw_timeout', '12000000', ...(clip.dur ? ['-ss', clip.at.toFixed(2)] : []), '-i', clip.url, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', part], { signal, timeoutMs: 15_000 })
    renameSync(part, file)
    return file
  } catch {
    return null
  }
}

/** The digits, five dots wide and seven high. Not every ffmpeg can write text, so we draw the numbers ourselves. */
const DIGITS = ['0e11131519110e', '040c040404040e', '0e11010204081f', '1f02040201110e', '02060a121f0202', '1f101e0101110e', '0608101e11110e', '1f010204080808', '0e11110e11110e', '0e11110f01020c'].map(d => d.match(/../g)!.map(x => parseInt(x, 16)))

/** Black number on yellow, as a tiny picture file (PPM). */
export function label(n: number, dot = 5): Buffer {
  const digits = [...String(n)].map(Number)
  const w = (digits.length * 6 + 1) * dot
  const h = 9 * dot
  const px = Buffer.alloc(w * h * 3)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const col = Math.floor(x / dot) - 1
      const row = Math.floor(y / dot) - 1
      const d = digits[Math.floor(col / 6)]
      const on = col >= 0 && row >= 0 && row < 7 && col % 6 < 5 && d !== undefined && (DIGITS[d]![row]! >> (4 - (col % 6))) & 1
      px.set(on ? [0, 0, 0] : [255, 214, 0], (y * w + x) * 3)
    }
  return Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), px])
}

export interface Tile {
  n: number
  file: string
}

/** Up to 24 numbered stills on one picture. */
export async function sheet(tiles: Tile[], out: string, signal?: AbortSignal): Promise<void> {
  const { w, h, across } = TILE
  const labels = tiles.map(t => {
    const file = join(cacheDir('stills'), `label-${t.n}.ppm`)
    if (!existsSync(file)) writeFileSync(file, label(t.n))
    return file
  })
  // Three thin lines at 25, 50 and 75 percent help to say where something sits.
  const lines = [0.25, 0.5, 0.75].map(x => `drawbox=x=iw*${x}:y=0:w=1:h=ih:color=white@0.45:t=fill`).join(',')
  const each = tiles.map((_, k) => `[${k}]scale=${w - 8}:${h - 8}:force_original_aspect_ratio=decrease,${lines},pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=0x202020,setsar=1,format=yuv444p[p${k}];[p${k}][${tiles.length + k}]overlay=4:4[t${k}]`)
  const rows = Math.ceil(tiles.length / across)
  const place = tiles.map((_, k) => `${(k % across) * w}_${Math.floor(k / across) * h}`).join('|')
  const all = tiles.length > 1 ? `${tiles.map((_, k) => `[t${k}]`).join('')}xstack=inputs=${tiles.length}:layout=${place}:fill=0x202020[x];[x]pad=${across * w}:${rows * h}[o]` : '[t0]null[o]'
  await ffmpeg([...tiles.flatMap(t => ['-i', t.file]), ...labels.flatMap(f => ['-i', f]), '-filter_complex', `${each.join(';')};${all}`, '-map', '[o]', '-frames:v', '1', '-q:v', '4', out], { signal, timeoutMs: 30_000 })
}

export async function sheets(tiles: Tile[], name: (k: number) => string, signal?: AbortSignal): Promise<string[]> {
  const size = TILE.across * TILE.down
  const groups = Array.from({ length: Math.ceil(tiles.length / size) }, (_, k) => tiles.slice(k * size, (k + 1) * size))
  return Promise.all(
    groups.map(async (g, k) => {
      await sheet(g, name(k), signal)
      return name(k)
    }),
  )
}

export const asImage = (file: string): ToolImage => ({ mime: 'image/jpeg', base64: readFileSync(file).toString('base64') })

/** Runs a few jobs at a time and keeps the order of the answers. */
export async function pool<T, R>(all: T[], most: number, job: (x: T, k: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(all.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(most, all.length) }, async () => {
      for (let k = next++; k < all.length; k = next++) out[k] = await job(all[k]!, k)
    }),
  )
  return out
}
