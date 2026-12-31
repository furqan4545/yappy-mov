// The app only works with a Mac that can make a video. Everything that can be missing, what stands on the screen then, and that it opens by itself.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { boot, sleep } from './stand-ins/boot.mjs'

const step = (id, text) => ({ id, done: !text, text: text ?? 'Ready' })
const YES = { ready: true, steps: [step('tools'), step('ai')] }
const signedOut = { ready: false, steps: [step('tools'), step('ai', 'Claude is signed out.')] }
const loading = n => ({ ready: false, steps: [step('tools', `Downloading, ${n}%`), step('ai', 'Nothing chosen yet.')] })
let k, g, w, first
before(async () => {
  k = await boot()
  g = await import('../src/lib/gate.ts')
  w = await import('../src/lib/watch.ts')
  first = await import('../src/lib/first.ts')
  Object.assign(w.every, { waiting: 40, open: 60, unreachedWaiting: 60, unreached: 80 })
})
after(() => (k.close(), setTimeout(() => process.exit(), 50)))
let mac
beforeEach(() => {
  mac ??= k.connect.computer.get()
  k.connect.computer.set(mac)
  g.known.set(null)
  g.silence.set(null)
  k.ready = YES
})
const offline = async work => k.offline(async () => (k.connect.lostComputer(), await work())).finally(() => k.connect.lostComputer())

test('no Mac: it has to be connected first', () => {
  k.connect.computer.set(null)
  assert.equal(g.gate(), 'connect')
  assert.deepEqual(g.linesOf(null, g.known.get()), [])
})

test('connected, and the Mac hasn’t said anything yet: it is asked, and nothing is recorded meanwhile', async () => {
  assert.equal(g.gate(), 'asking')
  await k.studio.askMac()
  assert.equal(g.gate(), 'open')
})

test('the setup on the Mac isn’t finished: closed, and the page says what is missing', async () => {
  k.ready = signedOut
  await k.studio.askMac()
  assert.equal(g.gate(), 'setup')
  assert.deepEqual(g.linesOf(mac, g.known.get()).map(l => [l.title, l.done, l.text]), [['Who makes the videos', false, 'Claude is signed out.'], ['Phone and Mac', true, 'Connected to My Mac'], ['Tools for the videos', true, 'Ready']])
  assert.equal(g.titleOf('setup'), 'Finish the setup on your Mac')
  // It doesn't answer any more: then nobody knows how the rest stands, and "connected" isn't said.
  assert.deepEqual(g.linesOf(mac, g.known.get(), { message: 'x' }).map(l => [l.done, l.text]), [[false, 'No answer right now']])
  assert.equal(g.missing(), 'Claude is signed out.')
  k.ready = loading(62)
  await k.studio.askMac()
  assert.equal(g.missing(), 'Downloading, 62%.')
  assert.equal(g.titleOf('setup'), 'Finish the setup on your Mac', 'the AI is missing too')
  k.ready = { ready: false, steps: [step('tools', 'Downloading, 62%'), step('ai')] }
  await k.studio.askMac()
  assert.equal(g.titleOf('setup'), 'Your Mac is getting ready', 'nothing to do there but wait')
})

test('it opens by itself when the setup is finished, and closes again when something goes missing', async () => {
  k.ready = signedOut
  const stop = w.watchMac()
  try {
    await k.until(() => g.gate() === 'setup')
    k.ready = YES
    await k.until(() => g.gate() === 'open', 'opening')
    k.ready = signedOut
    await k.until(() => g.gate() === 'setup', 'closing')
  } finally { stop() }
  const asked = g.known.get()
  k.ready = YES
  await sleep(200)
  assert.equal(g.known.get(), asked, 'nobody looks at it, and it still asks')
})

test('the Mac has only just started and doesn’t know yet: what it said last counts', async () => {
  await k.studio.askMac()
  k.ready = { ready: null, steps: signedOut.steps }
  await k.studio.askMac()
  assert.equal(g.gate(), 'open')
  g.known.set(null)
  await k.studio.askMac()
  assert.equal(g.gate(), 'asking')
})

test('a program from before this: nobody is locked out by it', async () => {
  k.ready = undefined
  await k.studio.askMac()
  assert.equal(g.gate(), 'open')
})

test('a program from before the question itself (1.3.7): it is their Mac all the same', async () => {
  const real = globalThis.fetch
  globalThis.fetch = (u, o) => (String(u).endsWith('/v1/hello') ? Promise.resolve(new Response(JSON.stringify({ error: 'not_found', message: 'Nothing here.' }), { status: 404 })) : real(u, o))
  try { await k.studio.askMac() } finally { globalThis.fetch = real }
  assert.equal(g.gate(), 'open')
  assert.equal(g.silence.get(), null)
})

test('the first time this version is opened, with the Mac asleep: whoever has a film from it goes on', async () => {
  const id = await k.record()
  const file = join(k.phone, 'yapperboard', 'ready.json')
  const fresh = async n => { writeFileSync(file, 'null'); return (await import(`../src/lib/gate.ts?update=${n}`)).gate() }
  assert.equal(await fresh(1), 'asking')
  k.lib.patchItem(id, { route: 'own', phase: 'ready', first: true })
  assert.equal(await fresh(2), 'asking', 'the story of the setup says nothing about the rest')
  k.lib.patchItem(id, { first: undefined })
  assert.equal(await fresh(3), 'open')
  k.lib.removeItem(id)
})

test('a Mac that is off is disconnected, and another one connected meanwhile: that one stays', async () => {
  await offline(async () => {
    k.studio.leaveComputer()
    await sleep(100)
    const next = { ...mac, name: 'New Mac', token: 'the-token-of-the-new-mac-1234567890' }
    k.connect.computer.set(next)
    await sleep(2300)
    assert.equal(k.connect.computer.get()?.name, 'New Mac')
    k.studio.leaveComputer()
    await sleep(2300)
    assert.equal(k.connect.computer.get(), null)
  })
})

test('another Mac with Yappy at the old address: that is no new code', async () => {
  await k.studio.askMac()
  k.connect.computer.set({ ...mac, name: 'My own Mac', token: 'another-token-altogether-1234567890' })
  k.connect.lostComputer()
  await k.studio.askMac()
  assert.equal(g.gate(), 'away')
})

test('away from home with the Mac asleep: whoever was ready goes on, whoever never was doesn’t', async () => {
  await offline(() => k.studio.askMac())
  assert.equal(g.gate(), 'away')
  assert.match(g.silence.get().message, /^Can’t reach My Mac/)
  await k.studio.askMac()
  assert.equal(g.gate(), 'open')
  assert.equal(g.silence.get(), null)
  await offline(() => k.studio.askMac())
  assert.equal(g.gate(), 'open')
  assert.ok(g.silence.get())
  k.ready = signedOut
  await k.studio.askMac()
  await offline(() => k.studio.askMac())
  assert.equal(g.gate(), 'setup')
})

test('the Mac has a new code: this phone isn’t connected any more', async () => {
  await k.studio.askMac()
  k.connect.computer.set({ ...k.connect.computer.get(), token: 'another-token-altogether-1234567890' })
  k.connect.lostComputer()
  await k.studio.askMac()
  assert.equal(g.gate(), 'code')
  // Scanned again: the same Mac, and all is well.
  k.connect.computer.set(mac)
  k.connect.lostComputer()
  assert.notEqual(g.gate(), 'code')
  await k.studio.askMac()
  assert.equal(g.gate(), 'open')
})

test('what one Mac said doesn’t open the app for another one', async () => {
  await k.studio.askMac()
  assert.equal(g.gate({ ...mac, token: 'somebody-elses-mac-1234567890abcdef' }), 'asking')
})

test('it is remembered: the app opens at once the next time', async () => {
  k.ready = signedOut
  await k.studio.askMac()
  assert.equal(JSON.parse(readFileSync(join(k.phone, 'yapperboard', 'ready.json'), 'utf8')).ready, false)
  k.ready = YES
  await k.studio.askMac()
  const again = await import('../src/lib/gate.ts?again')
  assert.equal(again.gate(), 'open')
})

test('sent off just when something went missing: the recording waits, says why, and goes by itself', async () => {
  k.sync.startSync()
  await k.studio.askMac()
  const id = await k.record()
  k.ready = signedOut
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.item(id).problem, 'saying why')
  assert.equal(k.item(id).phase, 'sending')
  assert.equal(k.item(id).problem, 'Finish the setup in Yappy on your Mac. Claude is signed out.')
  // The first screen knows it too, without waiting for its turn.
  await k.until(() => g.gate() === 'setup', 'closing')
  assert.equal(k.made.length, 0)
  k.ready = YES
  await k.studio.askMac()
  await k.until(() => k.item(id).phase === 'ready', 'going by itself', 3000)
})

test('airplane mode: said at once and by its name, and over at once', async () => {
  const { network } = await import('./stand-ins/network.mjs')
  await k.studio.askMac()
  const stop = w.watchMac()
  Object.assign(w.every, { open: 60_000, unreached: 60_000 })
  try {
    await sleep(100)
    let id
    await offline(async () => {
      network(false)
      assert.match(g.silence.get().message, /^Your phone is offline/)
      assert.equal(g.gate(), 'open', 'what is said meanwhile waits on the phone')
      assert.equal(g.titleOf('away'), 'Your phone is offline')
      id = await k.record()
      k.sync.makeIt(id, 'auto', 'own')
      await k.until(() => k.item(id).problem, 'saying why')
      assert.match(k.item(id).problem, /^Your phone is offline\. It goes on by itself/)
    })
    const at = Date.now()
    network(true)
    await k.until(() => g.silence.get() === null, 'coming back')
    await k.until(() => k.item(id).phase === 'ready', 'going by itself')
    assert.ok(Date.now() - at < 1200, `${Date.now() - at} ms`)
  } finally { stop(); Object.assign(w.every, { open: 60, unreached: 80 }) }
})

test('what stands on the first screen', () => {
  const at = (gate, more = {}) => g.firstScreen({ gate, busy: false, macWaits: false, ...more, story: { due: false, on: false, read: false, ...more.story } })
  assert.equal(at('open'), 'home')
  for (const no of ['connect', 'setup', 'code', 'asking', 'away']) assert.equal(at(no), 'closed', no)
  // Never in the middle of a recording.
  for (const no of ['connect', 'setup', 'code', 'asking', 'away']) assert.equal(at(no, { busy: true }), 'home', no)
  // Somebody new: first the Mac, then the story, because the Mac's setup asks for it, and then the rest of the setup.
  const story = { due: true }
  assert.equal(at('connect', { story }), 'closed')
  assert.equal(at('asking', { story }), 'closed')
  assert.equal(at('setup', { story }), 'closed')
  assert.equal(at('setup', { story, macWaits: true }), 'story')
  assert.equal(at('open', { story }), 'story')
  // Begun: it isn't taken away, also when the window on the Mac is closed meanwhile. Read and not sent yet: it goes on.
  assert.equal(at('setup', { story: { due: true, on: true } }), 'story')
  assert.equal(at('away', { story: { due: true, on: true } }), 'story')
  assert.equal(at('setup', { story: { due: true, read: true } }), 'story')
  assert.equal(at('connect', { story: { due: true, on: true, read: true } }), 'closed')
  // The film of it didn't work out, and they pressed "Read it again".
  first.readAgain('some-id')
  const run = first.firstRun.get()
  assert.equal(at('setup', { story: { due: first.story.get(), read: !!(run.id ?? run.before) } }), 'story')
  first.storyOver()
  first.leaveStory()
  assert.equal(at('setup', { macWaits: true }), 'closed', 'read a moment ago: now the rest of the setup')
})

test('the story of the setup is made before the setup is finished', async () => {
  k.ready = signedOut
  const id = await k.record()
  k.sync.makeFirst(id)
  await k.until(() => k.item(id).phase === 'ready')
  assert.equal(k.film(id), 'film as explainer')
  assert.ok(first.macWaits)
})
