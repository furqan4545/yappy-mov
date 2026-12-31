// Gets a file from the internet, once. It goes on where it was cut off the last time, gives up on a line from which nothing comes any
// more, and what isn't exactly the file that was meant is thrown away unused.
import { createHash } from 'node:crypto'
import { createReadStream, renameSync, rmSync, statSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { get as httpsGet } from 'node:https'
import { Readable } from 'node:stream'

export interface Wanted {
  url: string
  /** What it has to be. Without it whoever asked looks at what came. */
  sha256?: string
  /** More than this is not what was meant. */
  most?: number
  /** Only from here, wherever the address leads to. */
  only?: string
  signal?: AbortSignal
  get?: typeof fetch
}

/** So long nothing may come. Tests have a shorter one. */
export const silence = { ms: 30_000 }

/**
 * Asks by the plain old way, HTTP/1.1. Node's own fetch talks HTTP/2 where it can and never takes more than 64 KB at a time over it: the
 * listening model came at 1 MB/s that way, and at 16 this way.
 */
const plainGet = (url: string, init: RequestInit): Promise<Response> =>
  new Promise((resolve, reject) => {
    httpsGet(url, { headers: init.headers as Record<string, string>, signal: init.signal ?? undefined }, r => {
      try {
        resolve(new Response(Readable.toWeb(r) as ReadableStream, { status: r.statusCode, headers: Object.entries(r.headers).filter(([, v]) => typeof v === 'string') as [string, string][] }))
      } catch (err) {
        // An answer that makes no sense, from a hotel's own page for example.
        r.destroy()
        reject(err)
      }
    }).on('error', reject)
  })
/** Tests have their own internet, or none. */
export const internet = { get: plainGet as typeof fetch }

/** 0 when it isn't there. */
export const sizeOf = (file: string): number => statSync(file, { throwIfNoEntry: false })?.size ?? 0

export async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const piece of createReadStream(file, { highWaterMark: 1 << 20 })) hash.update(piece as Buffer)
  return hash.digest('hex')
}

/** What is on its way right now. The setup and a film may want the same file at the same time: then both wait for the same one. */
const coming = new Map<string, Promise<string>>()

export function download(to: string, o: Wanted): Promise<string> {
  const others = coming.get(to)
  if (others) return orGone(others, o.signal)
  const job = fetchFile(to, o).finally(() => coming.delete(to))
  coming.set(to, job)
  return job
}

function orGone<T>(job: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return job
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason)
    if (signal.aborted) stop()
    signal.addEventListener('abort', stop, { once: true })
    job.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

async function fetchFile(to: string, o: Wanted): Promise<string> {
  const part = `${to}.part`
  const dead = new AbortController()
  let timer: NodeJS.Timeout | undefined
  const alive = () => {
    clearTimeout(timer)
    timer = setTimeout(() => dead.abort(new Error('nothing came any more')), silence.ms)
  }
  try {
    alive()
    const have = sizeOf(part)
    const r = await follow(o, { signal: o.signal ? AbortSignal.any([o.signal, dead.signal]) : dead.signal, headers: have ? { range: `bytes=${have}-` } : {} })
    // 416: all of it is here already, and only wasn't looked at any more.
    if (r.status === 416 && have) await r.body?.cancel()
    else {
      if (!r.ok || !r.body) throw new Error(`${new URL(o.url).host} answers ${r.status}`)
      const goesOn = r.status === 206
      let size = goesOn ? have : 0
      const file = await open(part, goesOn ? 'a' : 'w')
      try {
        for await (const piece of r.body as unknown as AsyncIterable<Uint8Array>) {
          alive()
          size += piece.length
          if (size > (o.most ?? Infinity)) break
          await file.writeFile(piece)
        }
      } finally {
        await file.close()
      }
      if (size > (o.most ?? Infinity)) {
        rmSync(part)
        throw new Error('the file is too big')
      }
    }
  } catch (err) {
    // Why it was given up says more than that the line was closed then.
    throw dead.signal.aborted ? dead.signal.reason : err
  } finally {
    clearTimeout(timer)
  }
  if (o.sha256 && (await sha256(part)) !== o.sha256) {
    rmSync(part)
    throw new Error('it is another file than the one that was chosen')
  }
  renameSync(part, to)
  return to
}

/** Goes where the address leads, and looks at every one on the way. */
async function follow(o: Wanted, init: RequestInit): Promise<Response> {
  let url = new URL(o.url)
  for (let hop = 0; hop < 6; hop++) {
    const right = url.protocol === 'https:' && !url.port && (!o.only || url.hostname === o.only || url.hostname.endsWith(`.${o.only}`))
    if (!right) throw new Error(`that address is not at ${o.only ?? 'a safe place'}`)
    const r = await (o.get ?? internet.get)(url.href, { ...init, redirect: 'manual' })
    const next = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null
    if (!next) return r
    await r.body?.cancel()
    url = new URL(next, url)
  }
  throw new Error('that address leads in a circle')
}
