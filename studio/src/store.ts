// Every video is a folder: video.json, in/ (what the phone sent), work/ (the edit), result.mp4 and poster.jpg.
// Everything is on disk, so a restart loses nothing.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { videosDir } from './config.ts'
import type { Video } from './types.ts'

const ID = /^[a-z0-9-]{8,64}$/
export const isVideoId = (s: string): boolean => ID.test(s)

type Listener = (v: Video) => void

export class Store {
  private videos = new Map<string, Video>()
  private waiting = new Map<string, Set<() => void>>()
  private listeners = new Set<Listener>()

  constructor() {
    for (const id of readdirSync(videosDir())) {
      if (!isVideoId(id)) continue
      try {
        this.videos.set(id, JSON.parse(readFileSync(join(videosDir(), id, 'video.json'), 'utf8')) as Video)
      } catch {}
    }
  }

  dir(id: string, sub = ''): string {
    if (!isVideoId(id)) throw new Error('Bad video id')
    const d = join(videosDir(), id, sub)
    mkdirSync(d, { recursive: true, mode: 0o700 })
    return d
  }

  get(id: string): Video | undefined {
    return this.videos.get(id)
  }

  list(owner?: string): Video[] {
    return [...this.videos.values()].filter(v => v.owner === owner).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  all(): Video[] {
    return [...this.videos.values()]
  }

  create(v: Omit<Video, 'rev' | 'createdAt' | 'updatedAt'>): Video {
    const now = new Date().toISOString()
    const video: Video = { ...v, rev: 1, createdAt: now, updatedAt: now }
    this.videos.set(v.id, video)
    this.save(video)
    return video
  }

  update(id: string, patch: Partial<Video>): Video {
    const v = this.videos.get(id)
    if (!v) throw new Error('No such video')
    // The bar on the phone never goes backwards while a video is being made.
    if (patch.percent !== undefined && v.state === 'working' && (patch.state ?? 'working') === 'working') patch.percent = Math.max(v.percent, Math.round(patch.percent))
    Object.assign(v, patch, { rev: v.rev + 1, updatedAt: new Date().toISOString() })
    for (const [k, value] of Object.entries(patch)) if (value === undefined) delete (v as unknown as Record<string, unknown>)[k]
    this.save(v)
    for (const wake of this.waiting.get(id) ?? []) wake()
    this.waiting.delete(id)
    for (const l of this.listeners) l(v)
    return v
  }

  /** Removes the recording and the edit, and keeps the finished video. */
  clearWork(id: string): void {
    if (!isVideoId(id) || !this.videos.has(id)) return
    for (const sub of ['work', 'in']) rmSync(join(videosDir(), id, sub), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }

  remove(id: string): void {
    // Only a folder this store made itself, never a path that came from outside.
    if (!isVideoId(id) || !this.videos.has(id)) return
    this.videos.delete(id)
    // Programs that were just stopped may still be writing in there.
    try {
      rmSync(join(videosDir(), id), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    } catch (err) {
      console.error(new Date().toISOString(), `The folder of ${id} couldn’t be removed yet: ${(err as Error).message}`)
    }
    for (const wake of this.waiting.get(id) ?? []) wake()
    this.waiting.delete(id)
  }

  onChange(l: Listener): void {
    this.listeners.add(l)
  }

  /** Resolves when the video changes after `since`, or after `ms`. This is how the phone follows along. */
  waitForChange(id: string, since: number, ms: number, signal: AbortSignal): Promise<void> {
    const v = this.videos.get(id)
    if (!v || v.rev > since) return Promise.resolve()
    return new Promise(resolve => {
      const set = this.waiting.get(id) ?? new Set()
      const done = () => {
        clearTimeout(timer)
        set.delete(done)
        signal.removeEventListener('abort', done)
        resolve()
      }
      const timer = setTimeout(done, ms)
      set.add(done)
      this.waiting.set(id, set)
      signal.addEventListener('abort', done, { once: true })
    })
  }

  private save(v: Video): void {
    const file = join(this.dir(v.id), 'video.json')
    writeFileSync(`${file}.tmp`, JSON.stringify(v, null, 1), { mode: 0o600 })
    renameSync(`${file}.tmp`, file)
  }
}

/** What the phone gets to see. */
export function publicVideo(v: Video): Omit<Video, 'owner' | 'charged'> {
  const { owner: _owner, charged: _charged, ...rest } = v
  return rest
}

export function fileSize(path: string): number {
  return existsSync(path) ? statSync(path).size : 0
}
