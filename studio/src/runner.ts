// Takes one video at a time through every step, and keeps the phone up to date.
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import type { Store } from './store.ts'
import type { Step, Video } from './types.ts'
import { modelName } from './brain.ts'
import { isCloud } from './config.ts'
import { ClaudeError, beginWork } from './pipeline/claude.ts'
import { makeVideo } from './pipeline/index.ts'
import { NotAllowed, noteRefused } from './pipeline/guard.ts'

export interface RunnerOptions {
  /** How many videos at once. One on a personal computer: rendering uses all of it. */
  parallel: number
  /** Remove the recording and the work files once the video is done. */
  forget: boolean
  model?: string
  maxUsd?: number
  /** Makes the video. Replaced by a stand-in in tests. */
  make?: typeof makeVideo
  onDone?: (v: Video) => void
  onFail?: (v: Video) => void
}

/** Where the bar stands at the start of each step. */
export const STEP_AT: Record<Step, number> = { sending: 0, waiting: 4, listening: 5, choosing: 9, gathering: 16, building: 26, mixing: 80, checking: 84, done: 100 }

/** So much the shown number may be ahead of the real one. */
const AHEAD = 9

/** The recording itself is the problem, so doing the same again can't help. */
const NOTHING_SAID = /enough words|no sound|^Read the story once more/

export class Runner {
  private store: Store
  private opts: RunnerOptions
  private queue: string[] = []
  private running = new Map<string, AbortController>()

  constructor(store: Store, opts: RunnerOptions) {
    this.store = store
    this.opts = opts
  }

  /** After a restart: whatever was waiting or half done goes back in line. Finished steps aren't done twice. */
  resume(): void {
    for (const v of this.store.all().sort((a, b) => a.createdAt.localeCompare(b.createdAt))) if (v.state === 'queued' || v.state === 'working') this.add(v.id)
  }

  get busy(): boolean {
    return this.running.size > 0 || this.queue.length > 0
  }

  add(id: string): void {
    // Stopped a moment ago and still closing its programs: it goes back in line, and next() waits until it is out.
    if (this.queue.includes(id) || (this.running.has(id) && !this.running.get(id)!.signal.aborted)) return
    this.queue.push(id)
    this.store.update(id, { state: 'queued', step: 'waiting', percent: STEP_AT.waiting, message: 'Waiting its turn', error: undefined, result: undefined })
    this.next()
  }

  cancel(id: string): void {
    this.queue = this.queue.filter(q => q !== id)
    this.running.get(id)?.abort()
  }

  /** The program is closing. Stops every Claude and renderer we started; the videos go on at the next start. */
  stopAll(): void {
    this.queue = []
    for (const stop of this.running.values()) stop.abort()
  }

  private next(): void {
    while (this.running.size < this.opts.parallel) {
      const k = this.queue.findIndex(id => !this.running.has(id))
      if (k < 0) break
      void this.work(this.queue.splice(k, 1)[0]!)
    }
    this.queue.forEach((id, k) => {
      const ahead = k + this.running.size
      const message = ahead === 1 ? 'Next in line' : `${ahead} videos ahead of this one`
      if (this.store.get(id)?.message !== message) this.store.update(id, { message })
    })
  }

  private async work(id: string): Promise<void> {
    const stop = new AbortController()
    this.running.set(id, stop)
    const sleepAgain = keepAwake()
    const moving = this.keepMoving(id, stop.signal)
    try {
      const v = this.store.get(id)
      if (!v) return
      const dir = this.store.dir(id)
      this.store.update(id, { state: 'working', step: 'listening', percent: STEP_AT.listening, message: v.first ? 'Listening to you' : 'Listening to your voice' })
      // Written down step by step: a video that was interrupted may be finished by another model than the one that began it.
      beginWork(stop.signal, (model, steps) => {
        const now = this.store.get(id)
        if (now && !stop.signal.aborted) this.store.update(id, { madeBy: withSteps(now.madeBy, model, steps) })
      })
      const made =await (this.opts.make ?? makeVideo)({
        video: v,
        inDir: this.store.dir(id, 'in'),
        dir: this.store.dir(id, 'work'),
        stillsDir: this.store.dir(id, 'stills'),
        model: this.opts.model,
        maxUsd: this.opts.maxUsd,
        signal: stop.signal,
        update: patch => {
          if (stop.signal.aborted || !this.store.get(id)) return
          moving.hear(patch)
          this.store.update(id, patch)
        },
      })
      if (stop.signal.aborted || !this.store.get(id)) return
      renameSync(made.file, join(dir, 'result.mp4'))
      copyFileSync(made.poster, join(dir, 'poster.jpg'))
      const done = this.store.update(id, { state: 'done', step: 'done', percent: 100, message: 'Your video is ready', secondsLeft: undefined, result: made.result })
      this.note(id, `done in ${Math.round(made.took / 1000)} s${done.madeBy ? ` by ${done.madeBy.map(m => `${m.model} (${m.steps})`).join(' and ')}` : ''}, worth $${made.costUsd.toFixed(2)}`)
      if (this.opts.forget) this.store.clearWork(id)
      this.opts.onDone?.(done)
    } catch (err) {
      if (stop.signal.aborted || !this.store.get(id)) return
      const e = err as Error
      if (e instanceof NotAllowed) return this.refuse(id, e, stop)
      this.note(id, `failed: ${e.message}`)
      const failed = this.store.update(id, { state: 'failed', secondsLeft: undefined, message: 'It didn’t work', error: { message: plain(e), canRetry: !NOTHING_SAID.test(e.message) } })
      this.opts.onFail?.(failed)
    } finally {
      moving.end()
      // One drawing Claude may have failed while the others still work: everything this try started ends here.
      stop.abort()
      sleepAgain()
      this.running.delete(id)
      this.next()
    }
  }

  /** It isn't allowed. The recording and the photos leave this computer right away, and what was made of them too. The phone has its own copy. */
  private refuse(id: string, why: NotAllowed, stop: AbortController): void {
    // What was said stays out of the log.
    this.note(id, `not allowed: ${why.rule}${why.file ? `, ${why.file}` : ''}${why.after ? ', in the finished film' : ''}`)
    stop.abort()
    const v = this.store.get(id)!
    if (why.after) rmSync(this.store.dir(id, 'work'), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    else {
      this.store.clearWork(id)
      if (!isCloud()) noteRefused(why.rule)
    }
    rmSync(this.store.dir(id, 'stills'), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    const failed = this.store.update(id, {
      state: 'failed', secondsLeft: undefined, message: 'Not allowed', scenes: undefined, words: undefined, title: undefined,
      ...(why.after ? {} : { files: v.files.map(f => ({ ...f, received: false })) }),
      error: { message: why.message, canRetry: why.after, rule: why.rule, ...(why.file ? { file: theirs(v, why.file) } : {}) },
    })
    this.opts.onFail?.(failed)
  }

  /**
   * Between two real numbers the shown one goes on by itself, slower and slower, never past the next step and never far ahead of what is true.
   * The time that is left gets shorter with it. Otherwise everybody thinks it has stopped.
   */
  private keepMoving(id: string, signal: AbortSignal): { hear: (patch: Partial<Video>) => void; end: () => void } {
    let real = STEP_AT.listening
    let shown = real
    let step: Step = 'listening'
    let left: { seconds: number; at: number } | null = null
    const clock = setInterval(() => {
      const v = this.store.get(id)
      if (signal.aborted || v?.state !== 'working') return
      const next = Math.min(100, ...Object.values(STEP_AT).filter(p => p > STEP_AT[step]))
      shown += Math.max(0, Math.min(real + AHEAD, next - 1) - shown) * 0.02
      if (Math.floor(shown) <= v.percent) return
      this.store.update(id, { percent: Math.floor(shown), ...(left ? { secondsLeft: Math.max(30, Math.round(left.seconds - (Date.now() - left.at) / 1000)) } : {}) })
    }, 3000)
    clock.unref()
    return {
      hear: patch => {
        if (patch.step) step = patch.step
        if (patch.percent !== undefined) shown = Math.max(shown, (real = patch.percent))
        if ('secondsLeft' in patch) left = patch.secondsLeft ? { seconds: patch.secondsLeft, at: Date.now() } : null
      },
      end: () => clearInterval(clock),
    }
  }

  private note(id: string, text: string): void {
    const line = `${new Date().toISOString()} ${id} ${text}`
    console.log(line)
    try {
      writeFileSync(join(this.store.dir(id), 'log.txt'), `${line}\n`, { flag: 'a' })
    } catch {}
  }
}

/** One more step for this model, and whoever did the most stays in front. */
function withSteps(all: Video['madeBy'] = [], model: string, steps: number): Video['madeBy'] {
  const before = all.find(m => m.model === model)?.steps ?? 0
  return [...all.filter(m => m.model !== model), { name: modelName(model), model, steps: before + steps }].sort((a, b) => b.steps - a.steps)
}

/** The name the phone knows it by. For the edit every photo becomes a .jpg and every clip an .mp4. */
const theirs = (v: Video, file: string): string => v.files.find(f => f.name.replace(/\.\w+$/, '') === file.replace(/\.\w+$/, ''))?.name ?? file

/** Errors in words a person can use. The details go to the log. */
export function plain(err: Error): string {
  if (err instanceof ClaudeError && err.kind !== 'failed') return err.message
  if (/enough words|no sound|speech model|missing\. Install|^Read the story once more/.test(err.message)) return err.message
  if (/almost nothing was kept|\d+ (seconds were kept|is the most)/.test(err.message)) return 'No good cut was found in this recording. Try again, or record it once more.'
  if (/ENOSPC|no space/i.test(err.message)) return 'The computer has no space left.'
  return 'Something went wrong while making the video. Try again.'
}

/** Keeps a Mac from falling asleep while a video is being made. */
function keepAwake(): () => void {
  if (process.platform !== 'darwin' || !existsSync('/usr/bin/caffeinate')) return () => {}
  const p = spawn('/usr/bin/caffeinate', ['-i', '-s', '-w', String(process.pid)], { stdio: 'ignore' })
  p.on('error', () => {})
  return () => void p.kill()
}

export const readJsonFile = <T>(file: string): T | null => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return null
  }
}
