// When the story for the first video is shown: to somebody new, or when the Mac waits for it. And never again after that.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, test } from 'node:test'
import './stand-ins/hooks.mjs'

process.env.PHONE = mkdtempSync(join(tmpdir(), 'yap-first-'))
globalThis.__DEV__ = false
const { fileOf, library } = await import('../src/lib/library.ts')
const { settings } = await import('../src/lib/settings.ts')
const FILE = join(process.env.PHONE, 'yapperboard', 'first.json')
let f
let opened = 0
/** The app is closed and opened again: what it wrote down is all it knows. */
const reopen = async () => (f = await import(`../src/lib/first.ts?${++opened}`))
const item = (id, phase = 'draft', more = {}) => ({ id, createdAt: 1, seconds: 16, levels: [], style: 'auto', own: [], phase, sent: 0, ...more })
const min = 60_000

/** A phone on which this app is started for the first time since it has a story. */
const firstStart = async () => (rmSync(FILE, { force: true }), await reopen())
/** Some time later. */
async function later(minutes, work) {
  const real = Date.now
  Date.now = () => real() + minutes * min
  try { return await work() } finally { Date.now = real }
}

beforeEach(async () => {
  library.set([])
  settings.set(s => ({ ...s, agreed: {} }))
  await firstStart()
})

test('somebody new sees the story, and again until it was read or skipped', async () => {
  assert.equal(f.story.get(), true)
  await reopen()
  assert.equal(f.story.get(), true)
  // Something that isn't the story was kept meanwhile.
  library.set([item('scrap')])
  await reopen()
  assert.equal(f.story.get(), true)
})

test('whoever had the app before doesn’t, and not after deleting everything either', async () => {
  library.set([item('old', 'ready'), item('older', 'ready')])
  await firstStart()
  assert.equal(f.story.get(), false)
  library.set([])
  await reopen()
  assert.equal(f.story.get(), false)
  // An empty list, but they said yes to a computer some time ago.
  settings.set(s => ({ ...s, agreed: { own: '2026-12-20T10:00:00.000Z' } }))
  await firstStart()
  assert.equal(f.story.get(), false)
  // The Mac's "Show Setup Again" brings it all the same.
  f.macWaits.set(true)
  assert.equal(f.story.get(), true)
})

test('skipped: not again, also not after closing the app', async () => {
  f.storyOver()
  assert.equal(f.story.get(), true, 'it stays until what comes next is there')
  f.leaveStory()
  assert.equal(f.story.get(), false)
  await reopen()
  assert.equal(f.story.get(), false)
})

test('a recording that turns up at the start doesn’t take the story away in the middle of it', () => {
  library.set([item('lost')])
  assert.equal(f.story.get(), true)
})

test('closed after reading: it goes on where it was', async () => {
  library.set([item('a')])
  f.storyRead('a')
  await reopen()
  assert.equal(f.story.get(), true)
  assert.equal(f.firstRun.get().over, false)
  assert.equal(f.firstRun.get().id, 'a')
  f.photosAsked()
  await reopen()
  assert.equal(f.firstRun.get().asked, true)
  // That recording was deleted, and nothing else is there: from the start.
  library.set([])
  await reopen()
  assert.equal(f.story.get(), true)
})

test('sent off: the story is over', async () => {
  library.set([item('a')])
  f.storyRead('a')
  f.storyOver()
  f.leaveStory()
  library.set([item('a', 'making')])
  await reopen()
  assert.equal(f.story.get(), false)
})

test('the Mac waits for it: shown at once, also to somebody who has videos', async () => {
  library.set([item('old', 'ready', { seen: true })])
  await firstStart()
  assert.equal(f.story.get(), false)
  f.macWaits.set(true)
  assert.equal(f.story.get(), true)
  assert.deepEqual(f.firstRun.get(), { over: false })
})

/** They read it, pick photos or not, and press Skip on the page about the Mac. */
function skippedOnMacPage() {
  library.set([item('a')])
  f.storyRead('a')
  f.photosAsked()
  f.storyOver()
  f.leaveStory()
}

test('skipped on the Mac page, connected ten minutes later: the same recording is sent', async () => {
  skippedOnMacPage()
  await later(10, () => f.macWaits.set(true))
  assert.equal(f.story.get(), true)
  assert.deepEqual(f.firstRun.get(), { over: false, id: 'a', asked: true })
})

test('... also when the app was closed in between, and a day has gone by', async () => {
  skippedOnMacPage()
  await reopen()
  assert.equal(f.story.get(), false)
  await later(24 * 60, () => f.macWaits.set(true))
  assert.equal(f.firstRun.get().id, 'a')
  assert.equal(f.story.get(), true)
})

test('... and right after connecting, whatever the Mac is showing', () => {
  skippedOnMacPage()
  assert.equal(f.goOnWithStory(), true)
  assert.deepEqual(f.firstRun.get(), { over: false, id: 'a', asked: true })
})

test('connecting a Mac brings nothing back when there is nothing to send', () => {
  f.storyOver()
  f.leaveStory()
  assert.equal(f.goOnWithStory(), false)
  // Theirs was sent already.
  library.set([item('a')])
  f.storyRead('a')
  f.storyOver()
  f.leaveStory()
  library.set([item('a', 'ready', { first: true, seen: true })])
  assert.equal(f.goOnWithStory(), false)
})

test('skipped before anything was read: the Mac that waits later brings the story', () => {
  f.storyOver()
  f.leaveStory()
  f.macWaits.set(true)
  assert.equal(f.story.get(), true)
  assert.deepEqual(f.firstRun.get(), { over: false })
})

test('skipped on the photos page: it comes back to the photos', () => {
  library.set([item('a')])
  f.storyRead('a')
  f.storyOver()
  f.leaveStory()
  f.macWaits.set(true)
  assert.equal(f.firstRun.get().id, 'a')
  assert.ok(!f.firstRun.get().asked)
})

test('stopped by themselves while it was made: never sent again without a yes', async () => {
  skippedOnMacPage()
  f.goOnWithStory()
  f.storyOver()
  f.leaveStory()
  library.set([item('a', 'making', { first: true })])
  f.macWaits.set(true)
  library.set([item('a', 'draft', { first: true })])
  f.macWaits.set(true)
  assert.equal(f.story.get(), false)
  await later(25, () => f.macWaits.set(true))
  assert.equal(f.story.get(), true)
  assert.equal(f.firstRun.get().id, 'a')
  assert.ok(!f.firstRun.get().asked)
})

test('sent off from the list of videos while the story waited underneath: the story is over', () => {
  skippedOnMacPage()
  f.macWaits.set(true)
  assert.equal(f.story.get(), true)
  library.set([item('a', 'sending')])
  assert.equal(f.story.get(), false)
  assert.equal(f.firstRun.get().over, true)
})

test('the Mac still waits while the film is made: not a second time', async () => {
  f.macWaits.set(true)
  library.set([item('a')])
  f.storyRead('a')
  f.storyOver()
  f.leaveStory()
  library.set([item('a', 'making', { first: true })])
  f.macWaits.set(false)
  f.macWaits.set(true)
  assert.equal(f.story.get(), false)
  await reopen()
  f.macWaits.set(true)
  assert.equal(f.story.get(), false)
})

test('the Mac says only after the film was watched that it still waits: not a second time', () => {
  library.set([item('a')])
  f.storyRead('a')
  f.storyOver()
  f.leaveStory()
  library.set([item('a', 'ready', { first: true, seen: true })])
  f.macWaits.set(true)
  assert.equal(f.story.get(), false)
})

test('skipped while the Mac waits: left alone for a while', async () => {
  f.macWaits.set(true)
  f.storyOver()
  f.leaveStory()
  f.macWaits.set(true)
  assert.equal(f.story.get(), false)
  const run = f.firstRun.get()
  assert.equal(f.storyDue(run, [], true, run.at + 5 * min), false)
  assert.equal(f.storyDue(run, [], true, run.at + 30 * min), true)
  // The app stays open all the time, and the Mac says the same with every hello.
  await later(5, () => f.macWaits.set(true))
  assert.equal(f.story.get(), false)
  await later(30, () => f.macWaits.set(true))
  assert.equal(f.story.get(), true)
})

test('"Show Setup Again" on the Mac: the story comes back', () => {
  library.set([item('a')])
  f.storyRead('a')
  f.storyOver()
  f.leaveStory()
  library.set([item('a', 'ready', { first: true, seen: true })])
  // The Mac comes to that page only after the phone was connected.
  f.macWaits.set(false)
  f.macWaits.set(true)
  assert.equal(f.story.get(), false)
  // Done there.
  f.macWaits.set(false)
  assert.equal(f.story.get(), false)
  // Again.
  f.macWaits.set(true)
  assert.equal(f.story.get(), true)
})

test('read once more: the old recording stays until the new one is there', async () => {
  library.set([item('a')])
  f.storyRead('a')
  f.readAgain()
  assert.equal(f.firstRun.get().before, 'a')
  assert.equal(f.firstRun.get().id, undefined)
  assert.equal(f.storyRead('b'), 'a')
  assert.equal(f.storyRead('c'), undefined)
  // After a film that didn't work out, from its own screen.
  f.storyOver()
  f.leaveStory()
  f.readAgain('c')
  assert.equal(f.story.get(), true)
  assert.equal(f.firstRun.get().before, 'c')
})

test('read once more: what they picked and answered stays', async () => {
  library.set([item('a', 'draft', { own: [{ name: 'own-1.jpg', kind: 'image' }, { name: 'own-2.mp4', kind: 'video' }, { name: 'own-3.jpg', kind: 'image' }] })])
  writeFileSync(fileOf('a', 'own-1.jpg').p, 'beach')
  writeFileSync(fileOf('a', 'own-2.mp4').p, 'dog')
  f.storyRead('a')
  f.photosAsked()
  f.readAgain()
  library.set([item('b'), ...library.get()])
  assert.equal(f.storyRead('b'), 'a')
  assert.equal(f.firstRun.get().asked, true)
  await f.takePhotos(library.get()[1], 'b')
  // The third one was lost somewhere. The others still come along.
  assert.deepEqual(library.get()[0].own.map(o => o.name), ['own-1.jpg', 'own-2.mp4'])
  assert.equal(readFileSync(fileOf('b', 'own-1.jpg').p, 'utf8'), 'beach')
  assert.equal(existsSync(fileOf('a', 'own-1.jpg').p), false)
})

test('skipped while reading it once more: the first recording is still the one that waits', () => {
  library.set([item('a')])
  f.storyRead('a')
  f.readAgain()
  f.storyOver()
  f.leaveStory()
  f.macWaits.set(true)
  assert.equal(f.firstRun.get().id, 'a')
})

test('after the first film, and only then, home says what comes next', () => {
  const first = { first: true }
  assert.equal(f.ownWordsNext([]), false)
  assert.equal(f.ownWordsNext([item('a', 'making', first)]), false)
  assert.equal(f.ownWordsNext([item('a', 'ready', first)]), true)
  assert.equal(f.ownWordsNext([item('b'), item('a', 'ready', first)]), false)
  assert.equal(f.ownWordsNext([item('a', 'ready')]), false)
})
