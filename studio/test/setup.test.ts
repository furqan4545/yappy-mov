// What the Mac app's window reads and presses.
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, truncateSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'

// Somebody's new Mac without internet: nothing is there, and nothing can be fetched.
const temp = mkdtempSync(join(tmpdir(), 'yap-setup-'))
process.env.HOME = join(temp, 'home')
process.env.YAPPERBOARD_HOME = join(temp, 'studio')
process.env.HTTPS_PROXY = 'http://127.0.0.1:9'
mkdirSync(join(temp, 'bin'))
writeFileSync(join(temp, 'bin', 'hyperframes'), `#!/bin/sh\necho "$@" >> '${temp}/drawn'\n[ -e '${temp}/online' ]\n`, { mode: 0o755 })
process.env.PATH = `${temp}/bin:/usr/bin:/bin`
// The window asks VoiceStudio on this same computer what it has. That is no download, and here it isn't open.
process.env.YAPPERBOARD_VOICESTUDIO = 'http://127.0.0.1:9'
const asked: string[] = []
const really = globalThis.fetch
globalThis.fetch = ((url: string, init?: RequestInit) => (String(url).startsWith('http://127.0.0.1:') ? really(url, init) : (asked.push(String(url)), Promise.reject(new Error('no internet'))))) as typeof fetch
const { loadPageKey, loadToken } = await import('../src/config.ts')
const { makePage } = await import('../src/page.ts')
const { makeServer } = await import('../src/server.ts')
const { Store } = await import('../src/store.ts')
const { Runner } = await import('../src/runner.ts')
const { getReady, firstVideoWanted, phoneAsleep, phoneLeft, phoneSeen, setup, stopSetup } = await import('../src/setup.ts')
const { internet } = await import('../src/download.ts')
internet.get = globalThis.fetch
const { signature } = await import('../src/auth.ts')

const store = new Store(), token = loadToken()
const server = makeServer({ store, runner: new Runner(store, { parallel: 1, forget: false }), token, onPhone: phoneSeen, onPhoneLeft: phoneLeft, firstVideo: firstVideoWanted, local: makePage({ port: 1, store, status: () => ({ tunnel: null, claude: true, model: true, missing: [] }) }) })
let base = ''
before(async () => {
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => (stopSetup(), server.closeAllConnections(), server.close()))
const key = loadPageKey()

test('only somebody who knows the page key sees the code or presses a button', async () => {
  for (const path of ['/status', '/pair', '/do?what=retry']) assert.equal((await fetch(`${base}${path}`)).status, 403)
  assert.equal((await fetch(`${base}/do?k=${'x'.repeat(32)}&what=claude-install`, { method: 'POST' })).status, 403)
})

test('a button is pressed, not looked at, and only the known ones exist', async () => {
  assert.equal((await fetch(`${base}/do?k=${key}&what=claude-install`)).status, 400)
  assert.equal((await fetch(`${base}/do?k=${key}&what=format-disk`, { method: 'POST' })).status, 400)
})

test('the window learns when a phone has connected, and still knows it after a restart', async () => {
  const before_ = (await (await fetch(`${base}/status?k=${key}`)).json()) as { setup: { phone: number | null } }
  assert.equal(before_.setup.phone, null)
  const t = String(Math.floor(Date.now() / 1000)), n = 'n'.repeat(24)
  const r = await fetch(`${base}/v1/videos`, { headers: { authorization: `Yap t=${t},n=${n},b=-,s=${signature(token, 'GET', '/v1/videos', t, n)}` } })
  assert.equal(r.status, 200)
  assert.ok(Date.now() - setup().phone! < 5000)
  assert.ok(Number(readFileSync(join(process.env.YAPPERBOARD_HOME!, '.phone'), 'utf8')) > 0)
})

test('the window knows which phones are connected, and an odd name can do no harm', async () => {
  let k = 0
  const from = async (about?: string) => {
    const t = String(Math.floor(Date.now() / 1000)), n = `p${k++}`.padEnd(24, 'x')
    const r = await fetch(`${base}/v1/videos`, { headers: { authorization: `Yap t=${t},n=${n},b=-,s=${signature(token, 'GET', '/v1/videos', t, n)}`, ...(about ? { 'x-yappy-phone': about } : {}) } })
    assert.equal(r.status, 200)
    return setup().phones.map(p => p.model)
  }
  // An app from before says nothing about itself, and is let in all the same.
  assert.deepEqual(await from(), [])
  assert.deepEqual(await from('aaaaaaaa11111111;iPhone18%2C2'), ['iPhone18,2'])
  assert.deepEqual(await from('bbbbbbbb22222222;Google%20Pixel%209'), ['Google Pixel 9', 'iPhone18,2'])
  // The same phone again is still one phone.
  assert.deepEqual(await from('aaaaaaaa11111111;iPhone18%2C2'), ['Google Pixel 9', 'iPhone18,2'])
  for (const odd of ['no number', 'short;iPhone', 'cccccccc33333333;%E0%A4%A', 'cccccccc33333333;%00%0A']) assert.equal((await from(odd)).length, 2, odd)
  const t = String(Math.floor(Date.now() / 1000)), n = 'h'.repeat(24)
  const hello = await fetch(`${base}/v1/hello`, { headers: { authorization: `Yap t=${t},n=${n},b=-,s=${signature(token, 'GET', '/v1/hello', t, n)}` } })
  assert.deepEqual([hello.status, await hello.json()], [200, { ok: true, firstVideo: false }])
  // Nobody who isn't let in gets on the list.
  assert.equal((await fetch(`${base}/v1/videos`, { headers: { authorization: 'Yap t=1', 'x-yappy-phone': 'dddddddd44444444;Stranger' } })).status, 401)
  assert.equal(setup().phones.length, 2)
  assert.deepEqual((JSON.parse(readFileSync(join(process.env.YAPPERBOARD_HOME!, '.phones.json'), 'utf8')) as { model: string }[]).map(p => p.model), ['Google Pixel 9', 'iPhone18,2'])
})

test('a phone that was here once isn’t connected for ever', () => {
  const real = Date.now
  try {
    phoneSeen('eeeeeeee55555555;iPhone18%2C2')
    assert.deepEqual([setup().phones[0]!.here, setup().phoneHere], [true, true])
    // Its app is open: it asks every 8 seconds, and every time counts, not only the one that is written down.
    Date.now = () => real() + 30_000
    phoneSeen('eeeeeeee55555555;iPhone18%2C2')
    Date.now = () => real() + 60_000
    assert.equal(setup().phones[0]!.here, true)
    // Airplane mode.
    Date.now = () => real() + 70_000
    assert.deepEqual([setup().phones[0]!.here, setup().phoneHere, setup().phones[0]!.model], [false, false, 'iPhone18,2'])
  } finally { Date.now = real }
  phoneLeft('eeeeeeee55555555;iPhone18%2C2')
})

test('the app was closed on the phone: it isn’t lost, and it is here again with its next word', () => {
  const me = 'ffffffff66666666;iPhone18%2C2'
  phoneSeen(me)
  phoneAsleep(me)
  assert.deepEqual([setup().phones[0]!.here, setup().phones[0]!.asleep], [false, true])
  phoneAsleep('gggggggg77777777;iPhone18%2C2')
  phoneSeen(me)
  assert.deepEqual([setup().phones[0]!.here, setup().phones[0]!.asleep], [true, false])
  phoneLeft(me)
})

test('the phone hears that the setup waits for a first video, and a phone that was disconnected is gone', async () => {
  let k = 0
  const ask = async (method: string, path: string, about: string) => {
    const t = String(Math.floor(Date.now() / 1000)), n = `g${k++}`.padEnd(24, 'y')
    const r = await fetch(`${base}${path}`, { method, headers: { authorization: `Yap t=${t},n=${n},b=-,s=${signature(token, method, path, t, n)}`, 'x-yappy-phone': about } })
    return (await r.json()) as { ok: boolean; firstVideo?: boolean }
  }
  const iphone = 'aaaaaaaa11111111;iPhone18%2C2', pixel = 'bbbbbbbb22222222;Google%20Pixel%209'
  assert.equal((await fetch(`${base}/do?k=${key}&what=first-video`, { method: 'POST' })).status, 200)
  assert.deepEqual(await ask('GET', '/v1/hello', iphone), { ok: true, firstVideo: true })
  await ask('POST', '/v1/goodbye', pixel)
  assert.deepEqual([setup().phones.map(p => p.model), !!setup().phone], [['iPhone18,2'], true])
  // The last one: now no phone is connected, also after a restart.
  await ask('POST', '/v1/goodbye', iphone)
  assert.deepEqual([setup().phones, setup().phone, existsSync(join(process.env.YAPPERBOARD_HOME!, '.phone'))], [[], null, false])
})

test('the code in the window is the one the phone can read', async () => {
  const p = (await (await fetch(`${base}/pair?k=${key}`)).json()) as { name: string; qr: string }
  assert.match(p.qr, /^yapperboard:\/\/pair\?d=/)
  assert.equal(JSON.parse(Buffer.from(p.qr.split('d=')[1]!, 'base64url').toString()).token, token)
})

interface Part { id: string; bytes: number; share: number; done: boolean; problem: string | null }
const status = async () => ((await (await fetch(`${base}/status?k=${key}`)).json()) as { setup: { model: boolean; modelShare: number; browser: boolean; problem: string | null; parts: Part[]; asked: boolean } }).setup
/** Waits until it is so, at most a few seconds. */
async function until(what: () => boolean): Promise<void> {
  for (let k = 0; k < 200 && !what(); k++) await new Promise(r => setTimeout(r, 25))
  assert.ok(what())
}

test('nothing is downloaded before somebody has pressed the button, and the window knows what it would be', async () => {
  const quiet = console.error
  console.error = () => {}
  getReady()
  await new Promise(r => setTimeout(r, 100))
  assert.deepEqual([asked, existsSync(join(temp, 'drawn'))], [[], false])
  const s = await status()
  assert.equal(s.asked, false)
  assert.deepEqual(s.parts.map(p => p.id).slice(0, 2), ['hear', 'draw'])
  assert.ok(s.parts.some(p => p.id === 'music'))
  for (const p of s.parts) assert.ok(p.bytes > 50e6 && p.share === 0 && !p.done && p.problem === null, p.id)
  // What the window of an older app reads, and the phone.
  assert.deepEqual([s.model, s.modelShare, s.browser, s.problem], [false, 0, false, null])
  console.error = quiet
})

test('pressed once it is known for good, everything is tried, and what fails says so and is tried again', async () => {
  const quiet = console.error
  console.error = () => {}
  assert.equal((await fetch(`${base}/do?k=${key}&what=download`, { method: 'POST' })).status, 200)
  assert.equal((await status()).asked, true)
  assert.ok(existsSync(join(process.env.YAPPERBOARD_HOME!, '.setup')))
  await until(() => setup().parts.every(p => p.problem !== null))
  assert.match(setup().problem!, /^The speech model couldn’t be downloaded/)
  const sites = new Set(asked.map(a => new URL(a).host))
  for (const host of ['huggingface.co', 'archive.org']) assert.ok(sites.has(host), host)
  // The internet is back, at least for the drawing tool. Nobody has to say what is missing.
  writeFileSync(join(temp, 'online'), '')
  assert.equal((await fetch(`${base}/do?k=${key}&what=retry`, { method: 'POST' })).status, 200)
  await until(() => setup().browser)
  assert.deepEqual(setup().parts[1], { id: 'draw', bytes: setup().parts[1]!.bytes, share: 1, done: true, problem: null })
  assert.match(readFileSync(join(temp, 'drawn'), 'utf8'), /^browser ensure\n/)
  console.error = quiet
})

test('whoever has the speech model already uses the app already, and isn’t asked', async () => {
  const quiet = console.error
  console.error = () => {}
  process.env.YAPPERBOARD_HOME = join(temp, 'before')
  mkdirSync(join(process.env.YAPPERBOARD_HOME, 'models'), { recursive: true })
  const model = join(process.env.YAPPERBOARD_HOME, 'models', 'ggml-large-v3-turbo-q5_0.bin')
  appendFileSync(model, '')
  truncateSync(model, 574_041_195)
  // As if the app had been started anew.
  const again = (await import(`${'../src/setup.ts'}?again`)) as typeof import('../src/setup.ts')
  assert.equal(again.setup().asked, false)
  again.getReady()
  const s = again.setup()
  assert.deepEqual([s.asked, s.model, s.modelShare, s.parts[0]!.done], [true, true, 1, true])
  await until(() => again.setup().parts.slice(2).every(p => p.problem !== null))
  again.stopSetup()
  console.error = quiet
})
