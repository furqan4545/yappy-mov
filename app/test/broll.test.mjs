// The person's own folder of pictures and clips: off until they said yes to it, and only the computer they said yes to is told.
import assert from 'node:assert/strict'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { boot } from './stand-ins/boot.mjs'

let k
before(async () => ((k = await boot()), k.sync.startSync()))
after(() => (k.close(), setTimeout(() => process.exit(), 50)))
const plan = (route = 'own') => k.broll.brollPlan(route)
const make = async () => {
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own', undefined, plan() === 'on')
  await k.until(() => k.item(id).phase === 'ready')
  return k.made.at(-1)
}

test('never asked, or our paid studio: no switch', async () => {
  assert.equal(plan(), 'hidden')
  await k.broll.refreshBroll()
  assert.equal(plan(), 'new')
  assert.equal(plan('cloud'), 'hidden')
})

test('without a yes the computer is not told to look anywhere', async () => {
  assert.equal((await make()).broll, undefined)
  assert.equal(existsSync(k.clips), false)
})

test('yes: the folder is made, the count is there, and the video may use it', async () => {
  await k.broll.useFolder()
  assert.equal(plan(), 'on')
  assert.ok(existsSync(k.clips))
  assert.match(k.broll.aboutFolder(k.broll.theFolder(), 'My Mac'), /^Empty\. .* on My Mac\.$/)
  writeFileSync(join(k.clips, 'beach.mov'), 'x')
  await k.until(() => (void k.broll.refreshBroll(), k.broll.theFolder().files === 1))
  assert.equal(k.broll.aboutFolder(k.broll.theFolder(), 'My Mac'), '1 picture or video')
  assert.equal((await make()).broll, true)
})

test('off again: not used, and turned on without asking twice', async () => {
  k.settings.set(s => ({ ...s, broll: false }))
  assert.equal(plan(), 'off')
  assert.equal((await make()).broll, undefined)
  k.settings.set(s => ({ ...s, broll: true }))
  assert.equal(plan(), 'on')
})

test('another computer has another folder: it asks again', () => {
  const was = k.settings.get()
  k.settings.set(s => ({ ...s, brollFrom: 'another computer' }))
  assert.equal(plan(), 'new')
  k.settings.set(() => was)
})

test('"Choose another folder" reaches the computer, and says so when it can’t', async () => {
  await k.broll.chooseOnComputer()
  await k.offline(() => assert.rejects(k.broll.chooseOnComputer()))
})

test('the chooser is open until it is closed on the computer', async () => {
  assert.equal(k.broll.theFolder().choosing, true)
  const { chooserClosed } = await import('../../studio/src/broll-folder.ts')
  chooserClosed()
  await k.until(() => (void k.broll.refreshBroll(), !k.broll.theFolder().choosing))
})

test('a yes given while the computer is off: the folder is made as soon as it is back', async () => {
  rmSync(k.clips, { recursive: true })
  k.settings.set(s => ({ ...s, broll: false, brollFrom: null }))
  await k.until(() => (void k.broll.refreshBroll(), k.broll.theFolder().state === 'new'), 'the empty place', 12_000)
  await k.offline(() => k.broll.useFolder())
  assert.equal(existsSync(k.clips), false)
  assert.equal(plan(), 'on')
  await k.broll.refreshBroll()
  assert.ok(existsSync(k.clips))
})

test('a video that waited and meets another computer doesn’t take the yes with it', async () => {
  const id = await k.record()
  await k.offline(async () => {
    k.sync.makeIt(id, 'auto', 'own', undefined, true)
    await k.until(() => k.item(id).problem, 'the first try')
    k.settings.set(s => ({ ...s, brollFrom: 'the computer before this one' }))
  })
  await k.until(() => (k.reopen(), k.item(id).phase === 'ready'))
  assert.equal(k.made.at(-1).broll, undefined)
})
