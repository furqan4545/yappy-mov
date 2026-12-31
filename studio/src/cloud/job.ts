// Makes one video in a container of our studio at Cloudflare (docs/paid-studio.md), and ends. Started with two settings: where the Worker
// is, and the ticket for this one video. It fetches what the person sent, makes the video exactly as on somebody's own Mac, says how far it
// is, hands over the pictures and the film, and is gone. It knows no key and no other video.
//
// A container can die at any moment, and the disk goes with it. So the work so far is packed and handed over after every step, and the
// next container goes on from there: makeVideo keeps each finished step in its folder and never does one twice.
import { createWriteStream, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { homeDir, setCloud } from '../config.ts'
import { probe, run } from '../exec.ts'
import { askThrough } from '../pipeline/api.ts'
import { ClaudeError } from '../pipeline/claude.ts'
import { makeVideo } from '../pipeline/index.ts'
import { plain } from '../runner.ts'
import type { Video } from '../types.ts'
import { LONGEST_RECORDING, TOO_LONG } from './plans.ts'

/** The same as in cloudflare/src/ledger.ts. */
interface Job {
  video: Video
  models: { main: string; scene: string; quick: string }
  maxUsd: number
  contact: string
}

const HEARTBEAT = 20_000
/** What goes to the Worker in one piece. Cloudflare takes 100 MB at most. */
const PIECE = Number(process.env.YAPPY_PIECE) || 48 * 1024 * 1024
/** The work is handed over at most this often. */
const KEEP_EVERY = Number(process.env.YAPPY_KEEP_EVERY) || 30_000
/** Left out of it: what is big and made again in seconds, what is only there for a moment, and copies of what the person sent. */
const NOT_KEPT = ['*.part', '*.part.*', '*.plain.*', '*.tmp', 'final.mp4*', 'sound.wav*', 'sounds', 'fast.wav', 'cut.wav', 'voice.wav', '*16.wav', 'own-free.wav', 'own-cut.wav', 'own-[0-9]*', 'still-*', 'video-*']

const url = process.env.YAPPY_STUDIO?.replace(/\/+$/, '') ?? ''
const ticket = process.env.YAPPY_TICKET ?? ''
// Chrome, ffmpeg and Whisper open files and pages from strangers. They get none of our settings.
for (const name of Object.keys(process.env)) if (name.startsWith('YAPPY_')) delete process.env[name]

// Lines in a log could hold what somebody said. So nothing is logged at all, except by this file.
const log = console.log.bind(console)
console.log = console.error = console.warn = () => {}

const stop = new AbortController()
/** The video isn't wanted any more: it was stopped or deleted, or a newer container has taken over. */
class NotWanted extends Error {}

const pause = (ms: number) => new Promise(ok => setTimeout(ok, ms))
const lengthOf = (body: RequestInit['body']) => (body instanceof Uint8Array ? body.length : undefined)

/** Asks the Worker, again and again for about a minute when it doesn't answer. */
async function call(method: string, path: string, body?: RequestInit['body']): Promise<Response> {
  for (let k = 0; ; k++) {
    let why: string
    try {
      const res = await fetch(`${url}/inner/${path}`, { method, body, headers: { authorization: `Bearer ${ticket}`, ...(lengthOf(body) ? { 'content-length': String(lengthOf(body)) } : {}) }, signal: AbortSignal.timeout(5 * 60_000) })
      if (res.ok || res.status === 404) return res
      why = `${method} ${path.replace(/\?.*/, '')} was answered with ${res.status}`
      await res.body?.cancel()
      if (res.status === 401) throw new NotWanted(why)
      if (res.status < 500 && res.status !== 429) throw new Error(why)
    } catch (err) {
      if (err instanceof NotWanted) {
        stop.abort()
        throw err
      }
      why = (err as Error).message
      if (/was answered with 4(?!29)/.test(why)) throw err
    }
    if (k === 6) throw new Error(`The studio can't be reached: ${why}`)
    await pause(Math.min(20_000, 500 * 2 ** k))
  }
}
const tell = (path: string, body: object = {}) => call('POST', path, JSON.stringify(body)).then(r => r.body?.cancel())

async function download(path: string, file: string): Promise<boolean> {
  const res = await call('GET', path)
  if (res.status === 404 || !res.body) return false
  await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), createWriteStream(`${file}.half`))
  renameSync(`${file}.half`, file)
  return true
}

async function handOver(name: string, file: string): Promise<void> {
  const { size } = statSync(file)
  if (size <= PIECE) {
    await (await call('PUT', `out/${name}`, readFileSync(file))).body?.cancel()
    return
  }
  const { upload } = (await (await call('POST', `out/${name}/parts`)).json()) as { upload: string }
  const parts: unknown[] = []
  const fd = openSync(file, 'r')
  for (let at = 0; at < size; at += PIECE) {
    const piece = Buffer.alloc(Math.min(PIECE, size - at))
    readSync(fd, piece, 0, piece.length, at)
    parts.push(await (await call('PUT', `out/${name}?upload=${encodeURIComponent(upload)}&part=${parts.length + 1}`, piece)).json())
  }
  await (await call('POST', `out/${name}/whole?upload=${encodeURIComponent(upload)}`, JSON.stringify({ parts }))).body?.cancel()
}

// ------------------------------------------------------------------------------------------ how far it is

let news: Record<string, unknown> = {}
let telling: Promise<void> | null = null
let lastTold = 0
const sent = new Set<string>()

/** Sends what is new, one after the other. What comes in meanwhile is put together into the next one. */
function report(patch: Partial<Video>, stillsDir: string): void {
  // JSON has no "undefined", and here it means: take that away.
  for (const [k, v] of Object.entries(patch)) news[k] = v === undefined ? null : v
  telling ??= (async () => {
    while (Object.keys(news).length && !stop.signal.aborted) {
      const now = news
      news = {}
      for (const s of (now.scenes as Video['scenes']) ?? []) {
        const file = join(stillsDir, `${s.id}.jpg`)
        if (!s.still || sent.has(s.still) || !existsSync(file)) continue
        await handOver(`${s.id}.jpg`, file)
        sent.add(s.still)
      }
      await tell('told', now)
      lastTold = Date.now()
    }
  })()
    .catch(err => {
      if (!(err instanceof NotWanted)) log(`Telling how far it is failed: ${(err as Error).message}`)
    })
    .finally(() => (telling = null))
}

// ------------------------------------------------------------------------------------------ the work so far

/** Changes whenever a step has saved something. Pictures and sounds always come together with one of these. */
function stateOf(work: string): string {
  const files = [work, join(work, 'video', 'acts'), join(work, 'video', 'compositions')].flatMap(d => (existsSync(d) ? readdirSync(d).filter(f => /\.(json|js|html)$/.test(f)).map(f => join(d, f)) : []))
  return files.map(f => `${f}:${statSync(f, { throwIfNoEntry: false })?.mtimeMs}`).join('\n')
}

let kept = ''
let keptAt = 0
let keeping: Promise<void> | null = null
function keep(work: string, home: string): Promise<void> {
  return (keeping ??= (async () => {
    const state = stateOf(work)
    if (!state || state === kept) return
    const file = join(home, 'keep.tgz')
    // A file may change while it is packed: tar says so with 1, and the next pack has it right.
    const r = await run('tar', ['-czf', file, ...NOT_KEPT.map(p => `--exclude=${p}`), '-C', work, '.'], { timeoutMs: 120_000, allowFail: true })
    if (r.code > 1) throw new Error('it could not be packed')
    if (statSync(file).size > 90e6) throw new Error('it is too big')
    await (await call('PUT', 'keep', readFileSync(file))).body?.cancel()
    kept = state
    keptAt = Date.now()
  })()
    // Without it a new container has to do more, nothing worse.
    .catch(err => {
      if (!(err instanceof NotWanted)) log(`The work so far wasn't kept: ${(err as Error).message}`)
    })
    .finally(() => (keeping = null)))
}

// ------------------------------------------------------------------------------------------ why it didn't work

/** The recording itself is the problem, so doing the same again can't help. The same as in runner.ts. */
const NOTHING_SAID = /enough words|no sound/

/**
 * How long it is was only said by the phone so far, and a long one costs us many times what was paid for it. So it is measured before
 * anything is asked. What can't be measured is left to makeVideo, which says what is wrong with it. Two seconds more are let through:
 * a file can be a little longer than the phone counted.
 */
async function tooLong(dir: string, files: Video['files']): Promise<boolean> {
  const voice = files.find(f => f.kind === 'voice')
  const length = voice ? await probe(join(dir, voice.name)).then(p => p.duration, () => 0) : 0
  return length > LONGEST_RECORDING + 2
}

/** The reason for our books, without a word of what was said: nothing in quotes, no answers of other programs. */
export function reason(err: Error): string {
  return err.message.split('\n')[0]!.replace(/(failed \(-?\d+\)|couldn't be read|couldn't run).*/, '$1').replace(/["“”«»„][^"“”«»„]*["“”«»„]?/g, '“…”').slice(0, 160)
}

// ------------------------------------------------------------------------------------------ all of it

async function work(make: typeof makeVideo): Promise<void> {
  const started = Date.now()
  setCloud(true)
  askThrough(url, ticket)
  const job = (await (await call('GET', 'job')).json()) as Job
  Object.assign(process.env, { YAPPERBOARD_MODEL: job.models.main, YAPPERBOARD_SCENE_MODEL: job.models.scene, YAPPERBOARD_QUICK_MODEL: job.models.quick, ...(job.contact ? { YAPPERBOARD_CONTACT: job.contact } : {}) })

  const home = join(homeDir(), 'videos', job.video.id)
  const [inDir, work, stillsDir] = ['in', 'work', 'stills'].map(d => join(home, d)) as [string, string, string]
  for (const d of [inDir, work, stillsDir]) mkdirSync(d, { recursive: true, mode: 0o700 })

  const beat = setInterval(() => {
    if (Date.now() - lastTold >= HEARTBEAT && !telling) void tell('told').then(() => (lastTold = Date.now()), () => {})
    if (Date.now() - keptAt >= KEEP_EVERY) void keep(work, home)
  }, Math.min(HEARTBEAT / 4, KEEP_EVERY))
  // Cloudflare asks nicely before it takes the machine away. There is a moment to hand over what is there.
  process.on('SIGTERM', () => {
    stop.abort()
    void keep(work, home).finally(() => process.exit(143))
  })

  try {
    if (await download('keep', join(home, 'keep.tgz'))) {
      await run('tar', ['-xzf', join(home, 'keep.tgz'), '-C', work], { timeoutMs: 120_000 })
      rmSync(join(home, 'keep.tgz'))
      kept = stateOf(work)
      log('Going on from the work of another container.')
    }
    for (const f of job.video.files) if (!(await download(`files/${f.name}`, join(inDir, f.name)))) throw new Error('A file of this video is gone.')
    if (await tooLong(inDir, job.video.files)) {
      log('Refused: the recording is longer than was said.')
      return await tell('broke', { message: TOO_LONG, canRetry: false, why: 'the recording is longer than was said' })
    }
    log(`Ready after ${Math.round((Date.now() - started) / 1000)} s.`)

    const made = await make({
      // Their own voice stays: the copy of a voice is only made on people's own computers.
      video: { ...job.video, aiVoice: false, broll: false },
      inDir,
      dir: work,
      stillsDir,
      maxUsd: job.maxUsd,
      signal: stop.signal,
      update: patch => {
        if (stop.signal.aborted) return
        report(patch, stillsDir)
        // A new step begins, so the last one is finished.
        if (patch.step) void keep(work, home)
      },
    })
    stop.signal.throwIfAborted()
    await telling
    await handOver('poster.jpg', made.poster)
    await handOver('result.mp4', made.file)
    await tell('finished', { result: made.result })
    log(`Done in ${Math.round((Date.now() - started) / 1000)} s.`)
  } catch (err) {
    const e = err as Error
    if (stop.signal.aborted || e instanceof NotWanted) return log('This video isn’t wanted any more.')
    // What it had made may still help the next try.
    await keeping
    await keep(work, home)
    const why = `${e instanceof ClaudeError ? `${e.kind}: ` : ''}${reason(e)}`
    log(`Failed: ${why}`)
    await tell('broke', { message: plain(e), canRetry: !NOTHING_SAID.test(e.message), why }).catch(() => {})
  } finally {
    clearInterval(beat)
    stop.abort()
  }
}

/** The whole program. The test of the Worker gives it a stand-in for makeVideo, so that everything around it can be tried in seconds. */
export async function main(make: typeof makeVideo = makeVideo): Promise<never> {
  if (!url || !ticket) {
    log('This program makes one video for our studio at Cloudflare. It needs YAPPY_STUDIO and YAPPY_TICKET. On your own computer: yapperboard.')
    process.exit(2)
  }
  try {
    await work(make)
    process.exit(0)
  } catch (err) {
    log(`Ended: ${reason(err as Error)}`)
    process.exit(1)
  }
}

if (import.meta.main) await main()
