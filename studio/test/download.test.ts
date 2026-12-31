// Files from the internet, with an internet that breaks down when it is told to.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { download, silence } from '../src/download.ts'

const dir = mkdtempSync(join(tmpdir(), 'yap-download-'))
const data = Buffer.from(Array.from({ length: 5000 }, (_, k) => k % 251))
const sha256 = createHash('sha256').update(data).digest('hex')
const url = 'https://example.org/file'
const asked: (string | null)[] = []
/** Gives what is asked for. `until`: there the line breaks. `ranges`: whether it knows how to go on. */
const net = (o: { until?: number; ranges?: boolean; hangs?: boolean; wait?: number } = {}) =>
  (async (_: string, init: RequestInit) => {
    const range = new Headers(init.headers).get('range')
    asked.push(range)
    if (o.wait) await new Promise(r => setTimeout(r, o.wait))
    const from = range && o.ranges !== false ? Number(/bytes=(\d+)-/.exec(range)![1]) : 0
    if (from >= data.length) return new Response(null, { status: 416 })
    const to = o.until ?? data.length
    let at = from
    const body = new ReadableStream<Uint8Array>({
      start: c => init.signal?.addEventListener('abort', () => c.error(init.signal!.reason)),
      pull(c) {
        if (at < to) c.enqueue(new Uint8Array(data.subarray(at, (at = Math.min(at + 500, to)))))
        else if (o.hangs) return new Promise(() => {})
        else if (o.until) c.error(new Error('the line is dead'))
        else c.close()
      },
    }, { highWaterMark: 0 })
    return new Response(body, { status: from ? 206 : 200 })
  }) as unknown as typeof fetch

test('a download that was cut short goes on where it stopped', async () => {
  const to = join(dir, 'a')
  await assert.rejects(download(to, { url, sha256, get: net({ until: 2000 }) }), /the line is dead/)
  assert.equal(existsSync(to), false)
  assert.equal(readFileSync(`${to}.part`).length, 2000)
  assert.equal(await download(to, { url, sha256, get: net() }), to)
  assert.equal(asked.at(-1), 'bytes=2000-')
  assert.deepEqual(readFileSync(to), data)
  assert.equal(existsSync(`${to}.part`), false)
})

test('whoever can’t go on gives all of it once more, and what is complete is only looked at', async () => {
  const to = join(dir, 'b')
  writeFileSync(`${to}.part`, data.subarray(0, 1234))
  await download(to, { url, sha256, get: net({ ranges: false }) })
  assert.deepEqual(readFileSync(to), data)
  writeFileSync(join(dir, 'c.part'), data)
  await download(join(dir, 'c'), { url, sha256, get: net() })
  assert.deepEqual(readFileSync(join(dir, 'c')), data)
})

test('something else than what was meant is never kept, and the next time begins anew', async () => {
  const to = join(dir, 'd')
  writeFileSync(`${to}.part`, 'something that somebody else has left here')
  await assert.rejects(download(to, { url, sha256, get: net() }), /another file/)
  assert.deepEqual([existsSync(to), existsSync(`${to}.part`)], [false, false])
  await download(to, { url, sha256, get: net() })
  assert.deepEqual(readFileSync(to), data)
  await assert.rejects(download(join(dir, 'e'), { url: 'http://example.org/file', get: net() }), /not at a safe place/)
})

test('a line that says nothing any more is given up, and what came stays', async () => {
  silence.ms = 80
  await assert.rejects(download(join(dir, 'f'), { url, sha256, get: net({ until: 1500, hangs: true }) }), /nothing came any more/)
  silence.ms = 30_000
  assert.equal(readFileSync(join(dir, 'f.part')).length, 1500)
})

test('two who want the same file at the same time get it once, and one that leaves doesn’t take it away from the other', async () => {
  const to = join(dir, 'g')
  const before = asked.length
  const gone = new AbortController()
  const first = download(to, { url, sha256, get: net({ wait: 40 }) })
  const second = download(to, { url, sha256, signal: gone.signal, get: net() })
  gone.abort(new Error('nobody needs it'))
  await assert.rejects(second, /nobody needs it/)
  assert.equal(await first, to)
  assert.equal(asked.length, before + 1)
})
