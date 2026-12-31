import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'

process.env.YAPPERBOARD_HOME = mkdtempSync(join(tmpdir(), 'yap-test-'))
const { signature, healthProof } = await import('../src/auth.ts')
const { Store } = await import('../src/store.ts')
const { Runner } = await import('../src/runner.ts')
const { makeServer } = await import('../src/server.ts')
// Read through a variable, so this project's type check doesn't reach into the app's.
const phone: string = '../../app/src/lib/hmac.ts'
const { hmacSha256, toHex, healthProof: phoneProof } = (await import(phone)) as { hmacSha256(k: string, m: string): Uint8Array; toHex(b: Uint8Array): string; healthProof(k: string, n: string): string }

const token = 'a'.repeat(32)
let server: Server
let base = ''
let mode: 'ok' | 'fail' | 'slow' = 'ok'
const store = new Store()
const runner = new Runner(store, {
  parallel: 1,
  forget: false,
  make: async o => {
    o.update({ step: 'building', percent: 50, message: 'Drawing scene 1 of 2', title: 'Test' })
    o.update({ percent: 30 })
    if (mode === 'fail') throw new Error('secret detail /Users/somebody')
    if (mode === 'slow') await new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('Cancelled'))))
    const file = join(o.dir, 'final.mp4')
    const poster = join(o.dir, 'poster.jpg')
    writeFileSync(file, Buffer.alloc(1000, 7))
    writeFileSync(poster, 'jpg')
    return { file, poster, costUsd: 0, took: 1, result: { seconds: 1, bytes: 1000, width: 1080, height: 1920, credits: [] } }
  },
})

before(async () => {
  server = makeServer({ store, runner, token })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => {
  server.closeAllConnections()
  server.close()
})

let n = 0
const headers = (method: string, path: string, o: { key?: string; t?: number; nonce?: string; sum?: string } = {}) => {
  const t = String(o.t ?? Math.floor(Date.now() / 1000))
  const nonce = o.nonce ?? `nonce${String(n++).padStart(20, '0')}`
  return { authorization: `Yap t=${t},n=${nonce},b=${o.sum ?? '-'},s=${signature(o.key ?? token, method, path, t, nonce, o.sum)}` }
}
const sumOf = (body: unknown) => (body === undefined ? undefined : createHash('sha256').update(body instanceof Uint8Array ? body : JSON.stringify(body)).digest('hex'))
const call = (method: string, path: string, body?: unknown, h = headers(method, path, { sum: sumOf(body) })) => fetch(base + path, { method, headers: { ...h, ...(body instanceof Uint8Array ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : body instanceof Uint8Array ? (body as unknown as BodyInit) : JSON.stringify(body) })
const announce = (id: string) => call('POST', '/v1/videos', { id, styleChoice: 'auto', seconds: 12, files: [{ name: 'voice.m4a', kind: 'voice', bytes: 5 }] })
const send = async (id: string) => {
  assert.equal((await announce(id)).status, 200)
  assert.equal((await call('PUT', `/v1/videos/${id}/files/voice.m4a`, Buffer.from('voice'))).status, 200)
  return call('POST', `/v1/videos/${id}/start`, {})
}
const settle = async (id: string, want: string) => {
  let rev = 0
  for (let k = 0; k < 40; k++) {
    const path = `/v1/videos/${id}?since=${rev}&wait=2`
    const { video } = (await (await call('GET', path)).json()) as { video: { rev: number; state: string } }
    if (video.state === want) return video as unknown as Record<string, unknown>
    rev = video.rev
  }
  throw new Error(`never became ${want}`)
}

test('the phone and the computer work out the same proof and signature', () => {
  assert.equal(phoneProof(token, 'abcdefghijklmnop'), healthProof(token, 'abcdefghijklmnop'))
  assert.equal(toHex(hmacSha256(token, 'yapperboard-request:GET\n/v1/videos\n1\nx\n-')), signature(token, 'GET', '/v1/videos', '1', 'x'))
})

test('nothing without the right key, an old signature, another path, or the same one twice', async () => {
  assert.equal((await fetch(`${base}/v1/videos`)).status, 401)
  assert.equal((await call('GET', '/v1/videos', undefined, headers('GET', '/v1/videos', { key: 'b'.repeat(32) }))).status, 401)
  const old = await call('GET', '/v1/videos', undefined, headers('GET', '/v1/videos', { t: Math.floor(Date.now() / 1000) - 3600 }))
  assert.equal(((await old.json()) as { error: string }).error, 'clock')
  assert.equal((await call('GET', '/v1/videos?x=1', undefined, headers('GET', '/v1/videos'))).status, 401)
  const h = headers('POST', '/v1/push', { sum: sumOf({}) })
  assert.equal((await call('POST', '/v1/push', {}, h)).status, 200)
  assert.equal((await call('POST', '/v1/push', {}, h)).status, 401)
  assert.equal((await call('GET', '/v1/videos')).status, 200)
})

test('a video from start to finish, with ranges, and progress that never goes back', async () => {
  mode = 'ok'
  const id = 'video-one-0001'
  assert.equal((await call('POST', `/v1/videos/${id}/start`, {})).status, 404)
  assert.equal((await announce(id)).status, 200)
  assert.equal((await call('POST', `/v1/videos/${id}/start`, {})).status, 409)
  assert.equal((await send(id)).status, 200)
  const v = await settle(id, 'done')
  assert.equal(v.percent, 100)
  const part = await call('GET', `/v1/videos/${id}/result`, undefined, { ...headers('GET', `/v1/videos/${id}/result`), range: 'bytes=10-19' } as never)
  assert.equal(part.status, 206)
  assert.equal(part.headers.get('content-range'), 'bytes 10-19/1000')
  assert.equal((await part.arrayBuffer()).byteLength, 10)
  // Sending the same video again changes nothing.
  assert.equal(((await (await announce(id)).json()) as { video: { state: string } }).video.state, 'done')
  assert.equal((await call('DELETE', `/v1/videos/${id}`)).status, 200)
  assert.equal((await call('GET', `/v1/videos/${id}`)).status, 404)
})

test('a failure is told in plain words, without inside details, and can be tried again', async () => {
  mode = 'fail'
  const id = 'video-two-0002'
  await send(id)
  const v = (await settle(id, 'failed')) as unknown as { error: { message: string } }
  assert.ok(!/Users|secret/.test(v.error.message))
  mode = 'ok'
  assert.equal((await call('POST', `/v1/videos/${id}/retry`, {})).status, 200)
  await settle(id, 'done')
})

test('stopping stops, and the next one gets its turn', async () => {
  mode = 'slow'
  await send('video-three-003')
  await settle('video-three-003', 'working')
  await send('video-four-0004')
  mode = 'ok'
  assert.equal((await call('POST', '/v1/videos/video-three-003/cancel', {})).status, 200)
  await settle('video-four-0004', 'done')
  assert.equal(store.get('video-three-003')!.state, 'cancelled')
})

test('nobody can swap a recording on its way, or after it has arrived', async () => {
  const id = 'video-swap-1'
  await announce(id)
  const path = `/v1/videos/${id}/files/voice.m4a`
  const signed = headers('PUT', path, { sum: sumOf(Buffer.from('voice')) })
  const other = await call('PUT', path, Buffer.from('EVIL!'), signed)
  assert.equal(other.status, 409)
  assert.equal(((await other.json()) as { error: string }).error, 'changed')
  assert.equal((await call('PUT', path, Buffer.from('voice'), headers('PUT', path))).status, 401)
  assert.equal((await call('PUT', path, Buffer.from('voice'), signed)).status, 200)
  assert.equal((await call('PUT', path, Buffer.from('EVIL!'))).status, 200)
  assert.equal(readFileSync(join(store.dir(id, 'in'), 'voice.m4a'), 'utf8'), 'voice')
  const list = '/v1/videos'
  assert.equal((await call('POST', list, { id: 'video-swap-2' }, headers('POST', list, { sum: sumOf({}) }))).status, 409)
  store.remove(id)
})

test('an upload that is sent again survives the clean-up of the broken one', async () => {
  const id = 'video-again-1'
  await announce(id)
  const path = `/v1/videos/${id}/files/voice.m4a`
  const whole = Buffer.alloc(3_000_000, 5)
  const h = () => ({ ...headers('PUT', path, { sum: sumOf(whole) }), 'content-length': String(whole.length) })
  const url = new URL(base + path)
  const first = request({ host: url.hostname, port: url.port, path, method: 'PUT', headers: h() })
  first.on('error', () => {})
  first.write(whole.subarray(0, 1_000_000))
  await new Promise(r => setTimeout(r, 80))
  const second = request({ host: url.hostname, port: url.port, path, method: 'PUT', headers: h() })
  const answer = new Promise<number>((ok, no) => (second.on('response', r => (r.resume(), ok(r.statusCode ?? 0))), second.on('error', no)))
  second.write(whole.subarray(0, 1_000_000))
  await new Promise(r => setTimeout(r, 80))
  first.destroy()
  await new Promise(r => setTimeout(r, 80))
  second.end(whole.subarray(1_000_000))
  assert.equal(await answer, 200)
  const dir = store.dir(id, 'in')
  assert.deepEqual(readdirSync(dir), ['voice.m4a'])
  assert.equal(readFileSync(join(dir, 'voice.m4a')).length, whole.length)
  store.remove(id)
})

test('one failing helper takes the others with it', async () => {
  let stopped = false
  const alone = new Runner(store, {
    parallel: 1,
    forget: false,
    make: o => {
      o.signal.addEventListener('abort', () => (stopped = true))
      return Promise.reject(new Error('one of four failed'))
    },
  })
  store.create({ id: 'video-four-1', state: 'uploading', step: 'sending', percent: 0, message: '', styleChoice: 'auto', seconds: 5, files: [] })
  alone.add('video-four-1')
  await new Promise(r => setTimeout(r, 50))
  assert.equal(store.get('video-four-1')!.state, 'failed')
  assert.equal(stopped, true)
  store.remove('video-four-1')
})

test('two uploads of the same file can run side by side, and the first that is whole counts', async () => {
  const id = 'video-twice-1'
  await announce(id)
  const path = `/v1/videos/${id}/files/voice.m4a`
  const whole = Buffer.alloc(2_000_000, 6)
  const url = new URL(base + path)
  const begin = () => {
    const r = request({ host: url.hostname, port: url.port, path, method: 'PUT', headers: { ...headers('PUT', path, { sum: sumOf(whole) }), 'content-length': String(whole.length) } })
    const answer = new Promise<number>(ok => (r.on('response', x => (x.resume(), ok(x.statusCode ?? 0))), r.on('error', () => ok(0))))
    r.write(whole.subarray(0, 500_000))
    return { r, answer }
  }
  const a = begin()
  await new Promise(r => setTimeout(r, 60))
  const b = begin()
  await new Promise(r => setTimeout(r, 60))
  a.r.end(whole.subarray(500_000))
  assert.equal(await a.answer, 200)
  b.r.end(whole.subarray(500_000))
  assert.equal(await b.answer, 200)
  assert.deepEqual(readdirSync(store.dir(id, 'in')), ['voice.m4a'])
  store.remove(id)
})

test('somebody guessing on the same Wi-Fi doesn’t lock out the right phone', async () => {
  const from = { 'cf-connecting-ip': '9.9.9.9' }
  let last = 0
  for (let k = 0; k < 22; k++) last = (await call('GET', '/v1/videos', undefined, { ...from, authorization: 'Yap wrong' } as never)).status
  assert.equal(last, 429)
  assert.equal((await call('GET', '/v1/videos', undefined, { ...from, ...headers('GET', '/v1/videos') } as never)).status, 200)
})

test('closing the program stops the work, and the video waits for the next start', async () => {
  mode = 'slow'
  await send('video-quit-1')
  await new Promise(r => setTimeout(r, 60))
  runner.stopAll()
  await new Promise(r => setTimeout(r, 60))
  assert.equal(runner.busy, false)
  assert.equal(store.get('video-quit-1')!.state, 'working')
  mode = 'ok'
  runner.resume()
  await settle('video-quit-1', 'done')
  assert.ok(existsSync(join(store.dir('video-quit-1'), 'result.mp4')))
})

test('odd names, kinds and lengths are turned away', async () => {
  const bad = [{ id: '../../etc', styleChoice: 'auto', seconds: 5, files: [] }, { id: 'video-five-0005', styleChoice: 'evil', seconds: 5, files: [] }, { id: 'video-five-0005', styleChoice: 'auto', seconds: 9999, files: [{ name: 'voice.m4a', kind: 'voice' }] }, { id: 'video-five-0005', styleChoice: 'auto', seconds: 5, files: [{ name: '../voice.m4a', kind: 'voice' }] }, { id: 'video-five-0005', styleChoice: 'auto', seconds: 5, files: [{ name: 'own-1.jpg', kind: 'image' }] }]
  for (const b of bad) assert.equal((await call('POST', '/v1/videos', b)).status, 400, JSON.stringify(b))
})

test('their own folder: only for a phone with the key, and the folder itself is chosen at the computer', async () => {
  assert.equal((await call('GET', '/v1/broll', undefined, { authorization: '' } as never)).status, 401)
  const { broll } = (await (await call('GET', '/v1/broll')).json()) as { broll: { place: string; files: number; state: string } }
  assert.equal(broll.files, 0)
  assert.ok(['new', 'empty', 'missing'].includes(broll.state))
  assert.ok(!broll.place.includes('/'))
  // Without the app on the computer there is nobody who could open the chooser.
  const no = await call('POST', '/v1/broll', { do: 'choose' })
  assert.equal(no.status, 409)
  assert.match(((await no.json()) as { message: string }).message, /Open Yappy/)
  assert.equal((await call('POST', '/v1/broll', { do: 'choose', path: '/etc' })).status, 409)
  assert.equal((await call('POST', '/v1/broll', { do: 'delete' })).status, 400)
  const { folderWanted } = await import('../src/broll-folder.ts')
  assert.equal(folderWanted(), null)
  const withApp = makeServer({ store, runner, token, chooser: true })
  await new Promise<void>(r => withApp.listen(0, '127.0.0.1', r))
  const body = JSON.stringify({ do: 'choose' })
  const r = await fetch(`http://127.0.0.1:${(withApp.address() as AddressInfo).port}/v1/broll`, { method: 'POST', headers: { ...headers('POST', '/v1/broll', { sum: sumOf({ do: 'choose' }) }), 'content-type': 'application/json' }, body })
  assert.equal(r.status, 200)
  assert.ok(folderWanted())
  withApp.closeAllConnections()
  withApp.close()
})

test('a video says whether the folder may be used', async () => {
  const make = async (id: string, broll?: unknown) => (await call('POST', '/v1/videos', { id, styleChoice: 'auto', seconds: 12, ...(broll === undefined ? {} : { broll }), files: [{ name: 'voice.m4a', kind: 'voice', bytes: 5 }] })).status
  const [a, b, c] = ['10000000-0000-4000-8000-0000000000b1', '10000000-0000-4000-8000-0000000000b2', '10000000-0000-4000-8000-0000000000b3']
  assert.deepEqual([await make(a, true), await make(b), await make(c, 'yes')], [200, 200, 200])
  assert.deepEqual([a, b, c].map(id => store.get(id)?.broll), [true, undefined, undefined])
  for (const id of [a, b, c]) store.remove(id)
})
