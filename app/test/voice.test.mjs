// The studio voice: when it is offered, when it asks, and what the computer is told.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { boot } from './stand-ins/boot.mjs'

let k
before(async () => ((k = await boot()), k.sync.startSync()))
after(() => (k.close(), setTimeout(() => process.exit(), 50)))
const plan = () => k.voice.voicePlan('own')
const local = { state: 'off', name: null, engine: 'voicestudio', reason: null, made: null }

test('an older computer program: no switch, and nothing about it is sent', () => k.withVoice(null, async () => {
  assert.equal(plan(), 'hidden')
  assert.equal(k.voice.oldStudio(), true)
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.item(id).phase === 'ready')
  assert.deepEqual(k.asked, [{ what: 'video', aiVoice: undefined }])
}))

test('on from the start, but it asks before a copy is made', () => k.withVoice(local, async () => {
  assert.equal(k.voice.oldStudio(), false)
  assert.equal(plan(), 'ask')
  assert.equal(k.voice.voicePlan('cloud'), 'hidden')
}))

test('"Keep my original voice" is remembered', () => k.withVoice(local, async () => {
  k.voice.answerVoice(false)
  assert.equal(plan(), 'off')
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own', false)
  await k.until(() => k.item(id).phase === 'ready')
  assert.deepEqual(k.asked, [{ what: 'video', aiVoice: false }])
  // Turned off again by hand: still no yes, so it asks.
  k.settings.set(s => ({ ...s, aiVoice: true }))
  assert.equal(plan(), 'ask')
}))

test('"Use my studio voice": the computer hears the yes first, then gets the video', () => k.withVoice(local, async () => {
  k.voice.answerVoice(true)
  assert.equal(plan(), 'on')
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own', true)
  await k.until(() => k.item(id).phase === 'ready')
  assert.deepEqual(k.asked, [{ what: 'POST {"agreed":true}', signed: true }, { what: 'video', aiVoice: true }])
  assert.equal(k.voice.theVoice().state, 'none')
  assert.equal(plan(), 'on')
  // Told once. The next video doesn't say it again.
  k.asked = []
  const next = await k.record()
  k.sync.makeIt(next, 'auto', 'own', true)
  await k.until(() => k.item(next).phase === 'ready')
  assert.deepEqual(k.asked, [{ what: 'video', aiVoice: true }])
}))

test('a yes given while the computer is off is told as soon as it is back', () => k.withVoice(local, async () => {
  const id = await k.record()
  await k.offline(async () => {
    k.voice.answerVoice(true)
    k.sync.makeIt(id, 'auto', 'own', true)
    await k.until(() => /reach/.test(k.item(id).problem ?? ''), 'waiting')
  })
  k.reopen()
  await k.until(() => k.item(id).phase === 'ready')
  assert.deepEqual(k.asked.map(a => a.what), ['POST {"agreed":true}', 'video'])
}))

test('sending the recording to Fish Audio is another question', () => k.withVoice({ ...local, engine: 'fish' }, async () => {
  // A yes for a copy that stays on the computer doesn't count here.
  const { computer, markOf } = await import('../src/lib/connect.ts')
  k.settings.set(s => ({ ...s, voiceAgreed: `${markOf(computer.get())}:computer` }))
  assert.equal(plan(), 'ask')
  k.voice.answerVoice(true)
  assert.equal(plan(), 'on')
  k.settings.set(s => ({ ...s, voiceAgreed: null }))
}))

test('deleting it takes the yes back', () => k.withVoice({ ...local, state: 'ready', name: 'Ali' }, async () => {
  assert.equal(plan(), 'on')
  await k.voice.deleteStudioVoice()
  assert.ok(k.asked.some(a => a.what === 'DELETE' && a.signed))
  assert.equal(k.voice.theVoice().state, 'off')
  assert.equal(plan(), 'ask')
}))

test('a Mac without a program for voices: nothing to choose, no dead switch', () => k.withVoice({ ...local, state: 'unavailable', name: null, reason: 'A studio voice needs VoiceStudio.' }, async () => {
  assert.equal(plan(), 'hidden')
}))

test('not available: off, with the first sentence of the computer’s reason', () => k.withVoice({ ...local, state: 'unavailable', name: 'Ali', reason: 'VoiceStudio isn’t open on this computer. Until it is, videos keep the voice you recorded.' }, async () => {
  assert.equal(plan(), 'cant')
  assert.equal(k.voice.whyNot(k.voice.theVoice()), 'VoiceStudio isn’t open on this computer.')
}))

test('out of reach: what the computer said last time still counts', () => k.withVoice({ ...local, state: 'ready' }, () => k.offline(async () => {
  await k.voice.refreshVoice()
  assert.equal(plan(), 'on')
})))
