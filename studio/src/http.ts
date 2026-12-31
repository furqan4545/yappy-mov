// The few things we need from a web server: JSON in and out, big uploads straight to disk, and files with ranges.
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export class HttpError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const changed = () => new HttpError(409, 'changed', 'It arrived damaged. Sending it again.')

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) return
  const text = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
  res.end(text)
}

export async function readText(req: IncomingMessage, max = 64 * 1024): Promise<string> {
  const parts: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > max) throw new HttpError(413, 'too_big', 'That request is too big.')
    parts.push(chunk as Buffer)
  }
  return Buffer.concat(parts).toString('utf8')
}

/** `sum`: what the sender signed. Anything else arrived changed. */
export async function readJson<T>(req: IncomingMessage, sum?: string): Promise<T> {
  const text = await readText(req)
  if (sum !== undefined && (sum === '-' ? text !== '' : createHash('sha256').update(text).digest('hex') !== sum)) throw changed()
  try {
    return (text ? JSON.parse(text) : {}) as T
  } catch {
    throw new HttpError(400, 'bad_json', 'That request could not be read.')
  }
}

/** Saves an upload to disk. The file only appears under its real name once all of it has arrived. */
export async function saveUpload(req: IncomingMessage, file: string, max: number, sum?: string, wanted: () => boolean = () => true): Promise<number> {
  const hash = createHash('sha256')
  const announced = Number(req.headers['content-length'] ?? 0)
  if (announced > max) throw new HttpError(413, 'too_big', 'That file is too big.')
  let size = 0
  const count = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length
      if (sum) hash.update(chunk)
      if (size > max) done(new HttpError(413, 'too_big', 'That file is too big.'))
      else done(null, chunk)
    },
  })
  // Its own side file: when a broken upload is cleaned up, the one sent after it must not go with it.
  const part = `${file}.${randomBytes(6).toString('hex')}.part`
  try {
    await pipeline(req, count, createWriteStream(part, { mode: 0o600 }))
    if (!size || (announced && size !== announced)) throw new HttpError(400, 'cut_short', 'The upload was cut short.')
    if (sum && hash.digest('hex') !== sum) throw changed()
    // Another copy of the same file was faster: this one isn't needed any more.
    if (wanted()) renameSync(part, file)
    else rmSync(part, { force: true })
    return size
  } catch (err) {
    rmSync(part, { force: true })
    throw err
  }
}

export function sendFile(req: IncomingMessage, res: ServerResponse, file: string, type: string): void {
  if (!existsSync(file)) throw new HttpError(404, 'not_found', 'That file isn’t here.')
  const size = statSync(file).size
  const head = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
  let from = 0
  let to = size - 1
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      from = Number(m[1])
      if (m[2]) to = Math.min(to, Number(m[2]))
    } else from = Math.max(0, size - Number(m[2]))
    if (from > to) {
      res.writeHead(416, { 'content-range': `bytes */${size}` })
      res.end()
      return
    }
    res.writeHead(206, { ...head, 'content-range': `bytes ${from}-${to}/${size}`, 'content-length': to - from + 1 })
  } else res.writeHead(200, { ...head, 'content-length': size })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = createReadStream(file, { start: from, end: to })
  stream.on('error', () => res.destroy())
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}
