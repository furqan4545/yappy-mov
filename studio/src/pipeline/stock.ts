// The two big free libraries of clips and photos, Pexels and Pixabay. Both allow cutting and commercial use, and both want a free
// key of the person who uses them. With a key they are asked first; without one our own list and Wikimedia Commons have to do.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { cacheDir, homeDir } from '../config.ts'
import { safeSearch, type Clip } from './footage-find.ts'

type Library = 'pexels' | 'pixabay'

function keyOf(lib: Library): string | null {
  const env = process.env[`${lib.toUpperCase()}_API_KEY`]?.trim()
  if (env) return env
  const file = join(homeDir(), `${lib}.key`)
  return existsSync(file) ? readFileSync(file, 'utf8').trim() || null : null
}
export const hasStock = (): boolean => !!keyOf('pexels') || !!keyOf('pixabay')

interface PexelsFile { link: string; width: number | null; height: number | null; file_type: string }
interface PexelsVideo { id: number; url: string; width: number; height: number; duration: number; image: string; user?: { name?: string }; video_files: PexelsFile[] }
interface PexelsPhoto { id: number; url: string; width: number; height: number; alt?: string; photographer?: string; src: { original: string; large: string } }

/** "https://www.pexels.com/video/hands-packing-a-box-4568/" says what is in it. */
const slugWords = (url: string) => (/\/(?:video|photo)\/([^/]*?)-?\d*\/?$/.exec(url)?.[1] ?? '').replaceAll('-', ' ').trim()

export function fromPexelsVideo(v: PexelsVideo): Clip | null {
  // 1080 wide or high is all a phone shows. The biggest files are 4K and take long to arrive.
  const side = (f: PexelsFile) => Math.min(f.width ?? 0, f.height ?? 0)
  const files = v.video_files.filter(f => f.file_type === 'video/mp4' && side(f) >= 700)
  const best = files.filter(f => side(f) >= 1080).sort((a, b) => side(a) - side(b))[0] ?? files.sort((a, b) => side(b) - side(a))[0]
  if (!best || v.duration < 3) return null
  const title = slugWords(v.url)
  return { id: `px-${v.id}`, kind: 'video', title, tags: title.split(' '), seen: title, credit: `Video by ${v.user?.name ?? 'a photographer'} on Pexels`, page: v.url, url: best.link, w: best.width!, h: best.height!, dur: v.duration, at: Math.min(v.duration / 2, 3), thumb: v.image }
}
export function fromPexelsPhoto(p: PexelsPhoto): Clip | null {
  if (Math.min(p.width, p.height) < 1000) return null
  const title = p.alt?.trim() || slugWords(p.url)
  return { id: `pxp-${p.id}`, kind: 'image', title, tags: title.toLowerCase().split(/\W+/), seen: title, credit: `Photo by ${p.photographer ?? 'a photographer'} on Pexels`, page: p.url, url: p.src.original, w: p.width, h: p.height, dur: 0, at: 0, thumb: p.src.large }
}

interface PixabayFile { url: string; width: number; height: number; size: number; thumbnail?: string }
interface PixabayVideo { id: number; pageURL: string; tags: string; duration: number; user: string; videos: Record<string, PixabayFile> }
interface PixabayPhoto { id: number; pageURL: string; tags: string; user: string; largeImageURL: string; webformatURL: string; imageWidth: number; imageHeight: number }

export function fromPixabayVideo(v: PixabayVideo): Clip | null {
  const best = [v.videos.large, v.videos.medium].filter((f): f is PixabayFile => !!f?.url && Math.min(f.width, f.height) >= 700).sort((a, b) => Math.abs(Math.min(a.width, a.height) - 1080) - Math.abs(Math.min(b.width, b.height) - 1080))[0]
  if (!best || v.duration < 3) return null
  return { id: `pb-${v.id}`, kind: 'video', title: v.tags, tags: v.tags.split(/,\s*/), seen: v.tags, credit: `Video by ${v.user} on Pixabay`, page: v.pageURL, url: best.url, w: best.width, h: best.height, dur: v.duration, bytes: best.size, at: Math.min(v.duration / 2, 3), ...(best.thumbnail ? { thumb: best.thumbnail } : {}) }
}
export function fromPixabayPhoto(p: PixabayPhoto): Clip | null {
  if (Math.min(p.imageWidth, p.imageHeight) < 1000) return null
  // The large picture has 1280 dots on its long side.
  const k = Math.min(1, 1280 / Math.max(p.imageWidth, p.imageHeight))
  return { id: `pbp-${p.id}`, kind: 'image', title: p.tags, tags: p.tags.split(/,\s*/), seen: p.tags, credit: `Photo by ${p.user} on Pixabay`, page: p.pageURL, url: p.largeImageURL, w: Math.round(p.imageWidth * k), h: Math.round(p.imageHeight * k), dur: 0, at: 0, thumb: p.webformatURL }
}

async function ask<T>(url: string, headers: Record<string, string>, signal?: AbortSignal): Promise<T | null> {
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.any([AbortSignal.timeout(10_000), ...(signal ? [signal] : [])]) })
    if (r.ok) return (await r.json()) as T
    console.error(`${new URL(url).hostname} answered ${r.status}`)
  } catch (err) {
    if (signal?.aborted) throw err
  }
  return null
}

/** The clips for these searches, best ones first. Only a few plain words leave the computer. Answers are kept for a day, as Pixabay asks. */
export async function searchStock(kind: 'video' | 'image', searches: string[], signal?: AbortSignal): Promise<Clip[]> {
  const asks = [...new Set(searches.map(safeSearch).filter(Boolean))].slice(0, 2)
  if (process.env.YAPPERBOARD_OFFLINE || !hasStock()) return []
  const [pexels, pixabay] = [keyOf('pexels'), keyOf('pixabay')]
  const lists = await Promise.all(
    asks.map(async q => {
      const file = join(cacheDir('search'), `stock-${createHash('sha1').update(`${kind}\n${q}\n${!!pexels}${!!pixabay}`).digest('hex')}.json`)
      if (existsSync(file)) {
        const kept = JSON.parse(readFileSync(file, 'utf8')) as { at: number; clips: Clip[] }
        if (Date.now() - kept.at < 86_400_000) return kept.clips
      }
      const clips: (Clip | null)[] = []
      if (pexels) {
        const p = new URLSearchParams({ query: q, orientation: 'portrait', per_page: '12' })
        if (kind === 'video') clips.push(...((await ask<{ videos?: PexelsVideo[] }>(`https://api.pexels.com/videos/search?${p}`, { Authorization: pexels }, signal))?.videos ?? []).map(fromPexelsVideo))
        else clips.push(...((await ask<{ photos?: PexelsPhoto[] }>(`https://api.pexels.com/v1/search?${p}`, { Authorization: pexels }, signal))?.photos ?? []).map(fromPexelsPhoto))
      }
      if (pixabay && clips.length < 6) {
        const p = new URLSearchParams({ key: pixabay, q, safesearch: 'true', per_page: '12' })
        if (kind === 'video') clips.push(...((await ask<{ hits?: PixabayVideo[] }>(`https://pixabay.com/api/videos/?${p}`, {}, signal))?.hits ?? []).map(fromPixabayVideo))
        else clips.push(...((await ask<{ hits?: PixabayPhoto[] }>(`https://pixabay.com/api/?${p}&image_type=photo`, {}, signal))?.hits ?? []).map(fromPixabayPhoto))
      }
      const good = clips.filter((c): c is Clip => c !== null)
      if (good.length) writeFileSync(file, JSON.stringify({ at: Date.now(), clips: good }))
      return good
    }),
  )
  const seen = new Set<string>()
  return lists.flat().filter(c => !seen.has(c.id) && seen.add(c.id))
}
