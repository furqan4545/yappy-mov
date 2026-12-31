// Your own computer: everything that can happen between tapping "Make my video" and watching it.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { boot, sleep } from './stand-ins/boot.mjs'

let k
before(async () => ((k = await boot()), k.sync.startSync()))
after(() => (k.close(), setTimeout(() => process.exit(), 50)))

test('a recording becomes a film on the phone', async () => {
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.item(id).phase === 'ready')
  assert.equal(k.film(id), 'film as auto')
})

test('the story of a first video goes off as just that, and is made like it when it is tried again', async () => {
  const id = await k.record()
  k.fail = true
  k.sync.makeFirst(id)
  await k.until(() => k.item(id).phase === 'failed')
  k.fail = false
  const { first, styleChoice, aiVoice, broll } = k.store.get(k.item(id).job)
  assert.deepEqual({ first, styleChoice, aiVoice, broll }, { first: true, styleChoice: 'explainer', aiVoice: false, broll: undefined })
  k.sync.tryAgain(id)
  await k.until(() => k.item(id).phase === 'ready')
  // The same recording as another kind of video is one like any other.
  k.sync.makeIt(id, 'cartoon', 'own')
  assert.equal(k.item(id).first, undefined)
  await k.until(() => k.item(id).phase === 'ready')
})

test('the computer is told which phone it is, with everything that is asked', async () => {
  const real = globalThis.fetch, said = []
  globalThis.fetch = (u, o = {}) => (o.headers?.Authorization?.startsWith('Yap ') && said.push(o.headers['X-Yappy-Phone']), real(u, o))
  try {
    const id = await k.record()
    k.sync.makeIt(id, 'auto', 'own')
    await k.until(() => k.item(id).phase === 'ready')
  } finally { globalThis.fetch = real }
  assert.ok(said.length > 1)
  // One phone, one number, and the way the computer reads it (aboutPhone in studio/src/setup.ts).
  assert.equal(new Set(said).size, 1)
  assert.match(said[0], /^[A-Za-z0-9]{8,32};iPhone18%2C2$/)
})

test('another kind and a new photo after Stop: that is what gets made', async () => {
  const id = await k.record()
  k.makeMs = 1500
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.item(id).phase === 'making' && k.made.at(-1)?.style === 'auto')
  k.sync.stopMaking(id)
  assert.equal(k.item(id).phase, 'draft')
  k.makeMs = 60
  k.addPhoto(id, 1)
  k.sync.makeIt(id, 'cartoon', 'own')
  await k.until(() => k.item(id).phase === 'ready')
  assert.equal(k.film(id), 'film as cartoon')
  assert.deepEqual(k.made.at(-1), { style: 'cartoon', files: ['voice.m4a', 'own-1.jpg'] })
  assert.equal(k.store.all().filter(v => v.state === 'cancelled').length, 0)
})

test('another kind after a failure', async () => {
  const id = await k.record()
  k.fail = true
  k.sync.makeIt(id, 'clips', 'own')
  await k.until(() => k.item(id).phase === 'failed')
  k.fail = false
  k.sync.stopMaking(id)
  k.sync.makeIt(id, 'sketch', 'own')
  await k.until(() => k.item(id).phase === 'ready')
  assert.equal(k.film(id), 'film as sketch')
})

test('"Try again" makes the same one again', async () => {
  const id = await k.record()
  k.fail = true
  k.sync.makeIt(id, '3d', 'own')
  await k.until(() => k.item(id).phase === 'failed')
  k.fail = false
  const job = k.item(id).job
  k.sync.tryAgain(id)
  await k.until(() => k.item(id).phase === 'ready')
  assert.equal(k.item(id).job, job)
})

test('Stop in the middle of sending doesn’t spoil the recording', async () => {
  const id = await k.record()
  k.addPhoto(id, 1)
  k.addPhoto(id, 2)
  k.net.beforeUpload = () => sleep(300)
  k.sync.makeIt(id, 'auto', 'own')
  await sleep(150)
  k.sync.stopMaking(id)
  await sleep(500)
  k.net.beforeUpload = null
  const made = k.made.length
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.item(id).phase === 'ready')
  assert.equal(k.made.length, made + 1)
})

test('walking out of the Wi-Fi in the middle of a file: it notices and finds another way', async () => {
  k.studio.patience.quietMs = 300
  const id = await k.record()
  let dead = true
  k.net.beforeUpload = () => (dead ? new Promise(() => {}) : undefined)
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => /went quiet/.test(k.item(id).problem ?? ''), 'noticing')
  dead = false
  await k.until(() => k.item(id).phase === 'ready', 'getting through')
  // The film on its way back can go quiet as well.
  const next = await k.record()
  k.net.beforeUpload = null
  k.net.beforeDownload = () => new Promise(() => {})
  k.sync.makeIt(next, 'auto', 'own')
  await k.until(() => /went quiet/.test(k.item(next).problem ?? ''), 'noticing the film')
  k.net.beforeDownload = null
  await k.until(() => k.item(next).phase === 'ready', 'getting the film')
  k.studio.patience.quietMs = 45_000
})

test('deleting while the computer is off is remembered until it is back', async () => {
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.item(id).phase === 'ready')
  const { job } = k.item(id)
  assert.ok(k.store.get(job))
  await k.offline(async () => {
    k.sync.forgetInStudio(k.item(id))
    k.lib.removeItem(id)
    await sleep(100)
  })
  assert.ok(k.store.get(job))
  k.reopen()
  await k.until(() => !k.store.get(job), 'deleting')
})

test('a video that vanished from the studio says so, once', async () => {
  const id = await k.record()
  k.makeMs = 4000
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.item(id).phase === 'making' && k.store.get(k.item(id).job)?.state === 'working')
  k.app.go('background')
  k.store.remove(k.item(id).job)
  await k.until(() => k.item(id).phase === 'failed')
  await sleep(50)
  assert.match(k.item(id).problem, /recording is still here/)
  assert.equal(k.notes.filter(n => n[0] === 'show' && n[1] === `news-${id}`).length, 1)
  k.app.go('active')
  k.makeMs = 60
})

test('the list of videos survives being saved a hundred times in a row', async () => {
  const id = await k.record()
  for (let n = 0; n < 100; n++) k.lib.patchItem(id, { sent: n / 100 })
  const { readJson } = await import('../src/lib/files.ts')
  assert.equal(readJson('videos.json', []).find(i => i.id === id).sent, 0.99)
})

test('disconnecting stays disconnected, also while the phone was still looking', async () => {
  const { computer, findComputer, forgetComputer, lostComputer } = await import('../src/lib/connect.ts')
  const was = computer.get()
  const real = globalThis.fetch
  globalThis.fetch = async (...a) => (await sleep(200), real(...a))
  lostComputer()
  const looking = findComputer().catch(e => e.code)
  await sleep(50)
  forgetComputer()
  assert.equal(await looking, 'no_computer')
  assert.equal(computer.get(), null)
  globalThis.fetch = real
  computer.set(was)
})
