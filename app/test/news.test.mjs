// Somebody's video is done, and they are not looking: they hear about it, once, whatever the phone and the computer were doing meanwhile.
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, test } from 'node:test'
import { boot, sleep } from './stand-ins/boot.mjs'

let k
const READY = 'Your video is ready'
/** "At the latest in 20 seconds", for these tests. */
const LATEST = 250
const normal = () => {
  k.notify.latest.ms = LATEST
  k.sync.away.ms = 20
  k.studio.patience.quickMs = 2000
}
before(async () => ((k = await boot()), normal(), await k.notify.setUpNotifications(), k.sync.startSync()))
beforeEach(() => {
  k.makeMs = 300
  k.fail = false
  k.net.beforeDownload = null
  k.net.beforeUpload = null
  k.net.carried.length = 0
  k.ios.version = 27
  k.ios.wakes = true
  Object.assign(k.waits, { everyMs: 15_000, longestMs: 25 * 60_000 })
  k.sync.olderMac.clear()
  Object.assign(k.perm, { granted: true, canAskAgain: false, answer: true })
  k.ios.asked.length = 0
  k.ios.fetch = k.ios.line
})
afterEach(() => k.open())
after(() => (k.close(), setTimeout(() => process.exit(), 50)))

const state = id => k.store.get(k.item(id).job)?.state
/** Sent off, being made, and iOS holds the call for it. */
async function making() {
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.item(id).phase === 'making' && k.ios.calls.has(k.item(id).job), 'the call')
  return id
}
/** The studio has started it, but the phone never hears that: the app fell asleep in that very moment. */
async function startUnheard() {
  const line = globalThis.fetch
  globalThis.fetch = (url, o) => (String(url).endsWith('/start') ? line(url, o).then(() => new Promise(() => {})) : line(url, o))
  try {
    const id = await k.record()
    k.sync.makeIt(id, 'auto', 'own')
    await k.until(() => ['queued', 'working', 'done'].includes(state(id)), 'the start')
    assert.equal(k.item(id).phase, 'sending')
    return id
  } finally {
    globalThis.fetch = line
  }
}
const quietAfter = async (id, news) => {
  await sleep(LATEST * 2)
  assert.deepEqual(k.news(id), news)
}

test('done while the app sleeps, on an older iPhone: iOS wakes it, they hear it once, and the film is there', async () => {
  k.ios.version = 18
  const id = await making()
  assert.equal(k.ios.island.size, 0)
  k.sleep()
  await k.until(() => k.news(id).length, 'the news')
  await k.until(() => k.item(id).phase === 'ready', 'the film')
  assert.equal(k.film(id), 'film as auto')
  k.open()
  await quietAfter(id, [READY])
})

test('two at once: each has its own call, and each is said once', async () => {
  k.ios.version = 18
  const [a, b] = [await making(), await making()]
  assert.equal(new Set(k.ios.asked).size, 2)
  k.sleep()
  await k.until(() => k.news(a).length, 'the first')
  k.sleep()
  await k.until(() => k.news(b).length, 'the second')
  await k.until(() => k.item(a).phase === 'ready' && k.item(b).phase === 'ready', 'both films')
  await quietAfter(a, [READY])
  await quietAfter(b, [READY])
})

test('the film takes long to get here: they hear it all the same, and not once more when it arrives', async () => {
  const id = await making()
  let through
  k.net.beforeDownload = url => (url.endsWith('/result') ? new Promise(ok => (through = ok)) : undefined)
  k.app.go('background')
  await k.until(() => state(id) === 'done', 'the video')
  const from = Date.now()
  await k.until(() => k.news(id).length, 'the news')
  assert.ok(Date.now() - from < LATEST + 200, `${Date.now() - from} ms`)
  assert.equal(k.item(id).phase, 'making')
  k.net.beforeDownload = null
  through()
  await k.until(() => k.item(id).phase === 'ready', 'the film')
  await quietAfter(id, [READY])
})

test('stopped meanwhile: nobody waits for it any more, and nothing is said', async () => {
  const id = await making()
  const { job } = k.item(id)
  k.sync.stopMaking(id)
  assert.equal(k.ios.calls.has(job), false)
  assert.equal(k.ios.island.has(id), false)
  k.sleep()
  await quietAfter(id, [])
})

test('deleted after it was done, before it was said: nothing is said', async () => {
  const id = await making()
  k.net.beforeDownload = () => new Promise(() => {})
  k.app.go('background')
  await k.until(() => k.item(id).remote?.state === 'done', 'the video')
  const i = k.item(id)
  k.sync.forgetInStudio(i)
  k.lib.removeItem(id)
  await quietAfter(id, [])
})

test('an older program on the Mac doesn’t know the call: asked once, and the rest works as before', async () => {
  k.ios.fetch = async () => new Response('{"error":"not_found"}', { status: 404 })
  k.makeMs = 1200
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => state(id) === 'working', 'the start')
  await sleep(100)
  for (let n = 1; n < 6; n++) (k.store.update(k.item(id).job, { percent: 10 + n }), await sleep(40))
  assert.equal(k.ios.asked.length, 1)
  await k.until(() => k.item(id).phase === 'ready', 'the film')
})

test('it takes longer than one call lasts: another one is made, and they still hear it', async () => {
  k.ios.version = 18
  k.waits.longestMs = 150
  k.makeMs = 700
  const id = await making()
  k.sleep()
  const { asked } = k.ios
  await k.until(() => asked.length > 1, 'the next call')
  k.waits.longestMs = 60_000
  k.sleep()
  await k.until(() => k.news(id).length, 'the news')
  await quietAfter(id, [READY])
})

test('the way to the Mac is gone (a new address): the app looks for it again and waits there', async () => {
  k.ios.version = 18
  k.makeMs = 900
  let bad = 2
  k.ios.fetch = async (...a) => (bad-- > 0 ? (await sleep(80), new Response('', { status: 530 })) : k.ios.line(...a))
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.ios.asked.length, 'the first call')
  k.sleep()
  await k.until(() => k.ios.asked.length > 2, 'the third call')
  k.sleep()
  await k.until(() => k.news(id).length, 'the news')
  await quietAfter(id, [READY])
})

test('the Mac never comes back: the app doesn’t ask forever', async () => {
  k.ios.version = 18
  k.makeMs = 4000
  k.ios.fetch = async () => (await sleep(5), new Response('', { status: 530 }))
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.ios.asked.length, 'the first call')
  k.app.go('background')
  await sleep(700)
  const many = k.ios.asked.length
  assert.ok(many < 12, `${many} calls`)
  await sleep(500)
  assert.equal(k.ios.asked.length, many)
  k.sync.stopMaking(id)
})

test('a recording that is still going up isn’t started over when a waiting call ends', async () => {
  k.ios.version = 18
  k.waits.longestMs = 60
  let through
  k.net.beforeUpload = () => new Promise(ok => (through = ok))
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => through, 'the upload')
  k.app.go('background')
  await k.until(() => k.ios.asked.length > 4, 'a few calls')
  assert.equal(k.net.carried.length, 1)
  k.waits.longestMs = 60_000
  through()
  await k.until(() => k.news(id).length, 'the news')
  await quietAfter(id, [READY])
})

test('left right after sending it off, before the Mac’s answer was here: it goes on at once when they are back', async () => {
  const id = await startUnheard()
  k.app.go('background')
  await sleep(50)
  k.open()
  await k.until(() => k.item(id).phase === 'ready', 'the film', 3000)
  await quietAfter(id, [READY])
})

test('the Mac falls asleep: the Dynamic Island doesn’t go on for nothing, and all is well when they are back', async () => {
  k.makeMs = 1000
  k.sync.away.stuckMs = 1000
  const id = await making()
  k.app.go('background')
  await k.offline(async () => {
    k.store.update(k.item(id).job, { percent: 20 })
    await k.until(() => !k.ios.island.has(id), 'the end of it')
  })
  k.sync.away.stuckMs = 5 * 60_000
  assert.deepEqual(k.ios.seen.at(-1).slice(0, 3), ['end', id, true])
  assert.match(k.ios.seen.at(-1)[3], /^Can’t reach /)
  k.open()
  await k.until(() => k.item(id).phase === 'ready', 'the film')
  await quietAfter(id, [READY])
})

test('in the app, but looking at something else: a banner. Looking at this video: none', async () => {
  const id = await making()
  await k.until(() => k.item(id).phase === 'ready', 'the film')
  await quietAfter(id, [READY])

  const next = await making()
  const leave = k.notify.watching(next)
  await k.until(() => k.item(next).phase === 'ready', 'the film')
  await quietAfter(next, [])
  leave()
  k.app.go('background')
  await quietAfter(next, [])
})

test('looking at how it is made, and gone before the film is here: they hear it', async () => {
  const id = await making()
  let through
  k.net.beforeDownload = url => (url.endsWith('/result') ? new Promise(ok => (through = ok)) : undefined)
  const leave = k.notify.watching(id)
  await k.until(() => through, 'the film on its way')
  await quietAfter(id, [])
  leave()
  k.app.go('background')
  k.net.beforeDownload = null
  through()
  await k.until(() => k.item(id).phase === 'ready', 'the film')
  await quietAfter(id, [READY])
})

test('it didn’t work: that is said once too, and trying again is news again', async () => {
  k.fail = true
  const id = await making()
  k.app.go('background')
  await k.until(() => k.item(id).phase === 'failed')
  await quietAfter(id, ['Your video needs you'])
  assert.deepEqual(k.ios.seen.at(-1), ['end', id, false])
  k.fail = false
  k.open()
  k.sync.tryAgain(id)
  await k.until(() => k.item(id).phase === 'ready')
  await quietAfter(id, ['Your video needs you', READY])
})

test('the Dynamic Island: one for each video, over when the film is here, and never back once it was ended there', async () => {
  const id = await making()
  assert.equal(k.ios.island.get(id).title, 'Making your video')
  await k.until(() => k.item(id).phase === 'ready')
  await k.until(() => !k.ios.island.has(id), 'the end')
  assert.deepEqual(k.ios.seen.filter(s => s[1] === id), [['begin', id], ['end', id, true]])

  k.makeMs = 800
  const next = await making()
  k.ios.island.delete(next)
  k.ios.say('onStop', { id: next })
  k.store.update(k.item(next).job, { percent: 40 })
  await k.until(() => k.item(next).phase === 'ready')
  assert.equal(k.ios.seen.filter(s => s[1] === next && s[0] === 'begin').length, 1)
})

test('iOS says no to the Dynamic Island a moment later: it is asked again, but not forever', async () => {
  k.makeMs = 1500
  ;(await import('../src/lib/live.ios.ts')).again.ms = 60_000
  const id = await making()
  const begun = () => k.ios.seen.filter(s => s[1] === id && s[0] === 'begin').length
  for (let n = 1; n < 6; n++) {
    if (k.ios.island.delete(id)) k.ios.say('onRefused', { id })
    k.store.update(k.item(id).job, { percent: 10 + n })
    await k.until(() => k.item(id).remote.percent === 10 + n, 'the next number')
  }
  assert.equal(begun(), 3)
  await k.until(() => k.item(id).phase === 'ready')
})

test('the app is opened while a video is being made: it goes into the Dynamic Island at once, not with the next news', async () => {
  k.makeMs = 1500
  k.app.go('inactive')
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.item(id).phase === 'making' && k.ios.calls.has(k.item(id).job), 'the call')
  // It isn't in front yet, and iOS only starts it there.
  assert.equal(k.ios.island.has(id), false)
  k.app.go('active')
  assert.equal(k.ios.island.has(id), true)
  await k.until(() => k.item(id).phase === 'ready')
})

test('iOS says no once, and there is no news for minutes: it is asked again by itself', async () => {
  const { again } = await import('../src/lib/live.ios.ts')
  again.ms = 30
  k.makeMs = 1200
  const id = await making()
  k.ios.island.delete(id)
  k.ios.say('onRefused', { id })
  assert.equal(k.ios.island.has(id), false)
  await k.until(() => k.ios.island.has(id), 'asking again', 500)
  again.ms = 60_000
  await k.until(() => k.item(id).phase === 'ready')
})

test('ended in the Dynamic Island while the recording is still going up: iOS carries it from there', async () => {
  k.net.beforeUpload = () => (k.net.carried.length > 1 ? undefined : new Promise(() => {}))
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.net.carried.length, 'the upload')
  k.app.go('background')
  assert.deepEqual(k.net.carried.map(c => c[1]), ['foreground'])
  k.ios.island.delete(id)
  k.ios.say('onStop', { id })
  await k.until(() => k.net.carried.length > 1, 'the same once more')
  assert.equal(k.net.carried[1][1], 'background')
  await k.until(() => k.news(id).length, 'the news')
  await quietAfter(id, [READY])
})

test('Stop in the app: the Lock Screen says that it was stopped, not that it failed', async () => {
  const id = await making()
  k.sync.stopMaking(id)
  assert.deepEqual(k.ios.seen.at(-1), ['end', id, true, 'Stopped'])
})

test('awake by itself in the background (iOS 26): it follows the video as always and says so', async () => {
  const id = await making()
  k.ios.fetch = () => new Promise(() => {})
  k.app.go('background')
  await k.until(() => k.item(id).phase === 'ready', 'the film')
  await quietAfter(id, [READY])
})

test('the check that iOS does now and then says it once as well', async () => {
  k.ios.version = 18
  k.ios.fetch = async () => new Response('', { status: 404 })
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.item(id).phase === 'making', 'the start')
  k.sleep()
  await k.until(() => state(id) === 'done', 'the video')
  k.ios.wake()
  await globalThis.__task()
  await globalThis.__task()
  k.open()
  await k.until(() => k.item(id).phase === 'ready', 'the film')
  await quietAfter(id, [READY])
})

test('that check also knows a video whose start the phone never heard about', async () => {
  k.ios.version = 18
  k.ios.fetch = async () => new Response('', { status: 404 })
  const id = await startUnheard()
  k.sleep()
  await k.until(() => state(id) === 'done', 'the video')
  k.ios.wake()
  await globalThis.__task()
  assert.deepEqual(k.news(id), [READY])
  k.open()
  await k.until(() => k.item(id).phase === 'ready', 'the film')
  await quietAfter(id, [READY])
})

test('Background App Refresh is off, so iOS won’t wake the app: nothing is promised, but they are asked all the same', async () => {
  Object.assign(k.perm, { granted: false, canAskAgain: true, answer: true, asked: 0 })
  k.ios.wakes = false
  assert.equal(await k.notify.askToNotify('own'), false)
  assert.equal(k.perm.asked, 1)
  assert.equal(k.notify.mayTell.get(), 'asleep')
  // Turned on in the phone's settings.
  k.ios.wakes = true
  k.reopen()
  await k.until(() => k.notify.mayTell.get() === 'yes')
})

test('whether we may tell them: asked once, and the answer is true', async () => {
  Object.assign(k.perm, { granted: false, canAskAgain: true, answer: false, asked: 0 })
  assert.equal(await k.notify.askToNotify('own'), false)
  assert.equal(k.notify.mayTell.get(), 'no')
  assert.equal(await k.notify.askToNotify('own'), false)
  assert.equal(k.perm.asked, 1)
  // Turned on in the phone's settings.
  k.perm.granted = true
  k.reopen()
  await k.until(() => k.notify.mayTell.get() === 'yes')
  assert.equal(await k.notify.askToNotify('own'), true)
})

// The last ones, because they start the app again.
test('iOS had ended the app: they hear it all the same, and the app doesn’t say it again when it is opened', async () => {
  const id = await making()
  k.kill()
  await k.until(() => k.news(id).length, 'the news')
  await k.restart()
  normal()
  await k.until(() => k.item(id).phase === 'ready', 'the film')
  assert.equal(k.film(id), 'film as auto')
  await quietAfter(id, [READY])
})

test('said while the film was still on its way, and then the app was ended: it isn’t said again', async () => {
  const id = await making()
  k.net.beforeDownload = () => new Promise(() => {})
  k.app.go('background')
  await k.until(() => k.news(id).length, 'the news')
  k.kill()
  k.net.beforeDownload = null
  await k.restart()
  normal()
  await k.until(() => k.item(id).phase === 'ready', 'the film')
  await quietAfter(id, [READY])
})

test('they leave the house while the app sleeps: the Mac is waited for on the internet as well', async () => {
  await k.restart()
  normal()
  k.ios.version = 18
  k.outside = 'https://some-words.trycloudflare.com'
  // iOS goes on trying the one at home, and says nothing about it.
  k.ios.fetch = (url, o) => (url.startsWith(k.outside) ? k.ios.line(url, o) : new Promise(() => {}))
  const id = await making()
  await k.until(() => k.ios.asked.some(u => u.startsWith(k.outside)), 'the other address')
  k.sleep()
  await k.until(() => k.news(id).length, 'the news')
  await k.until(() => k.item(id).phase === 'ready', 'the film')
  await quietAfter(id, [READY])
  k.outside = null
})
