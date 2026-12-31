// The person's own folder: what is found in it, what Claude is told about it, and that a video never fails because of it.
import assert from 'node:assert/strict'
import { chmodSync, existsSync, readFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, test } from 'node:test'

const home = realpathSync(mkdtempSync(join(tmpdir(), 'yap-broll-')))
process.env.HOME = home
process.env.YAPPERBOARD_HOME = join(home, '.yapperboard')
mkdirSync(process.env.YAPPERBOARD_HOME)
const { brollFolder, brollInfo, folderProblem, listFolder, makeFolder, placeOf, setFolder } = await import('../src/broll-folder.ts')
const { keyOf, lookThrough, noteDown, shotRow, shotsOf, stretches } = await import('../src/pipeline/broll.ts')
const { ffmpeg } = await import('../src/exec.ts')
const { checkSpoken } = await import('../src/pipeline/plan.ts')

const mine = join(home, 'Movies', 'Yappy B-roll')
beforeEach(() => rmSync(mine, { recursive: true, force: true }))

test('nothing there yet, then empty, then ready', async () => {
  assert.equal(brollFolder(), mine)
  assert.deepEqual(await brollInfo(), { place: 'Movies › Yappy B-roll', files: 0, state: 'new', choosing: false })
  makeFolder()
  assert.equal((await brollInfo()).state, 'empty')
  writeFileSync(join(mine, 'a.JPG'), 'x')
  makeFolder()
  assert.deepEqual(await brollInfo(), { place: 'Movies › Yappy B-roll', files: 1, state: 'ready', choosing: false })
})

test('any picture and clip counts, also in folders inside it, the newest first; everything else is left alone', async () => {
  makeFolder()
  mkdirSync(join(mine, 'Beach', '2024'), { recursive: true })
  mkdirSync(join(mine, 'Old.photoslibrary'))
  const files = ['one.heic', 'Beach/two.MOV', 'Beach/2024/three.webm', 'four.CR3', 'notes.txt', 'song.mp3', '.hidden.jpg', 'Old.photoslibrary/five.jpg']
  files.forEach((f, k) => (writeFileSync(join(mine, f), 'x'), utimesSync(join(mine, f), 1000 + k, 1000 + k)))
  writeFileSync(join(mine, 'nothing.png'), '')
  assert.deepEqual((await listFolder()).map(f => [f.name, f.kind]), [['four.CR3', 'image'], ['Beach/2024/three.webm', 'video'], ['Beach/two.MOV', 'video'], ['one.heic', 'image']])
})

test('another folder can be chosen, but not a whole disk, the home folder or the Mac’s own', async () => {
  const other = join(home, 'Desktop', 'Trip')
  mkdirSync(other, { recursive: true })
  mkdirSync(join(home, 'Library', 'Mail'), { recursive: true })
  mkdirSync(join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs', 'Clips'), { recursive: true })
  mkdirSync(join(home, 'Tool.app'), { recursive: true })
  symlinkSync('/', join(home, 'link'))
  for (const bad of [home, '/', '/Users', '/System', join(home, 'Library', 'Mail'), join(home, '.yapperboard'), join(home, 'Tool.app'), join(home, 'nope'), join(home, 'link'), join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs'), '/Volumes', 'Trip']) assert.ok(folderProblem(bad), bad)
  assert.equal(folderProblem(join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs', 'Clips')), null)
  assert.equal(setFolder(other), null)
  assert.equal(brollFolder(), other)
  assert.equal((await brollInfo()).place, 'Desktop › Trip')
  assert.equal(placeOf(join(home, 'Library/Mobile Documents/com~apple~CloudDocs/Clips')), 'iCloud Drive › Clips')
  assert.equal(placeOf('/Volumes/Disk/Film'), 'Disk › Film')
  // Moved away afterwards: said, and never made up again.
  rmSync(other, { recursive: true })
  makeFolder()
  assert.equal((await brollInfo()).state, 'missing')
  assert.equal(setFolder(join(home, 'Movies')), null)
})

test('a long clip is offered in stretches that never run over its end', () => {
  assert.deepEqual(stretches(0), [])
  assert.deepEqual(stretches(8), [{ at: 0, seconds: 8 }])
  for (const s of [21, 60, 119, 900]) for (const p of stretches(s)) assert.ok(p.at >= 0 && p.at + p.seconds <= s + 0.01 && p.seconds > 5)
  assert.equal(stretches(900).length, 6)
})

/** Stands in for Claude Code: writes down that it was asked, and gives this answer. */
const claude = (answer: object | string) => {
  const fake = join(home, 'claude')
  const said = typeof answer === 'string' ? { type: 'result', subtype: 'error', is_error: true, result: answer } : { type: 'result', subtype: 'success', is_error: false, result: '', structured_output: answer, total_cost_usd: 0.01, num_turns: 1 }
  writeFileSync(fake, `#!/bin/sh\ncat > /dev/null\necho asked >> "${home}/asked"\nprintf '%s\\n' '${JSON.stringify(said)}'\n`)
  chmodSync(fake, 0o755)
  process.env.YAPPERBOARD_CLAUDE = fake
  rmSync(join(home, 'asked'), { force: true })
}
const asked = () => (existsSync(join(home, 'asked')) ? readFileSync(join(home, 'asked'), 'utf8').trim().split('\n').length : 0)
const lines = (...about: string[]) => ({ stills: about.map((a, k) => ({ number: k + 1, about: a.replace('!', ''), private: a.startsWith('!') })) })
let jobs = 0
const job = () => { const d = join(home, `job${++jobs}`); mkdirSync(d); return d }
/** A folder with these files, the first one the newest. */
const fill = async (name: string, files: Record<string, string[] | null>) => {
  const dir = join(home, name)
  mkdirSync(dir)
  assert.equal(setFolder(dir), null)
  await Promise.all(Object.entries(files).map(async ([f, args], k) => {
    if (args) await ffmpeg(['-f', 'lavfi', ...args, join(dir, f)])
    else writeFileSync(join(dir, f), 'not a film')
    utimesSync(join(dir, f), 2000 - k, 2000 - k)
  }))
  return dir
}
const film = (seconds: number) => ['-i', `testsrc=s=640x360:d=${seconds}:r=10`, '-pix_fmt', 'yuv420p']
const photo = (colour: string, size: string) => ['-i', `color=${colour}:s=${size}`, '-frames:v', '1']

test('Claude looks once: private things and unread files are left out, and the next video asks about nothing', async () => {
  await fill('clips', { 'walk.mov': film(25), 'door.png': photo('red', '300x500'), 'passport.png': photo('blue', '500x300'), 'broken.mp4': null })
  claude(lines('a street in the <morning>', 'the same street, later', 'a red door, close', '!a passport on a table'))
  let looked = -1
  const { shots } = await lookThrough({ dir: job(), said: 'a walk', onLook: n => (looked = n) })
  assert.equal(looked, 4)
  assert.deepEqual(shots.map(s => [s.name, s.at, s.about]), [['broll-1.mp4', 0, 'a street in the morning'], ['broll-2.mp4', 12.5, 'the same street, later'], ['broll-3.jpg', 0, 'a red door, close']])
  assert.equal(shotRow(shots[2]!), '- broll-3.jpg: photo, upright: a red door, close')
  let again = -1
  assert.equal((await lookThrough({ dir: job(), said: '', onLook: n => (again = n) })).shots.length, 3)
  assert.deepEqual([again, asked()], [0, 1])
  // The plan may name them like any other file of theirs, and nothing that isn't there.
  const scene = (own: string | null) => ({ say: 'Look at this street in the morning.', picture: 'x', search: ['x'], own, sound: null, real: [] })
  const plan = checkSpoken({ title: 't', mood: 'calm', moodWhy: '', style: 'clips', look: { ground: '#000000', ink: '#ffffff', accent: '#ff0000', note: '' }, music: { mood: 'calm', search: [], liftAt: null }, wants: [], scenes: [scene('broll-3.jpg'), scene('broll-99.jpg'), scene(null)] } as never, 'clips', shots)
  assert.deepEqual(plan.scenes.map(s => s.own), ['broll-3.jpg', null, null])
})

test('something private in one part of a clip keeps the whole clip out, and what is over at once isn’t offered', async () => {
  await fill('private', { 'long.mp4': film(50), 'blink.mp4': film(0.8), 'fine.mp4': film(5) })
  claude(lines('a desk', '!a bank card on a desk', 'the desk again', 'a flash of light', 'a cat on a chair'))
  assert.deepEqual((await lookThrough({ dir: job(), said: '' })).shots.map(s => s.about), ['a cat on a chair'])
})

test('Claude at its limit: that is said, and after "Try again" the folder counts', async () => {
  await fill('later', { 'cat.mp4': film(4) })
  const dir = job()
  claude('Claude AI usage limit reached')
  await assert.rejects(lookThrough({ dir, said: '' }), /usage limit/)
  claude(lines('a cat'))
  assert.equal((await lookThrough({ dir, said: '' })).shots.length, 1)
})

test('a file that can’t be opened for a moment is looked at the next time', async () => {
  const dir = await fill('locked', { 'cat.mp4': film(4) })
  claude(lines('a cat'))
  chmodSync(join(dir, 'cat.mp4'), 0)
  assert.equal((await lookThrough({ dir: job(), said: '' })).shots.length, 0)
  chmodSync(join(dir, 'cat.mp4'), 0o644)
  assert.equal((await lookThrough({ dir: job(), said: '' })).shots.length, 1)
})

test('a still without a line is looked at again next time, and a very full folder puts what may fit first', () => {
  const book = {}
  noteDown(book, [{ key: 'a', part: 0, known: { kind: 'image', width: 1, height: 1, parts: [{ at: 0, seconds: 0, about: '' }] } }, { key: 'b', part: 0, known: { kind: 'image', width: 1, height: 1, parts: [{ at: 0, seconds: 0, about: '' }] } }], { stills: [{ number: 2, about: 'a dog' }] })
  assert.deepEqual(Object.keys(book), ['b'])
  const files = Array.from({ length: 400 }, (_, k) => ({ path: `/x/${k}.jpg`, name: `${k}.jpg`, kind: 'image' as const, bytes: 1, changed: k }))
  const full = {}
  noteDown(full, files.map(f => ({ key: keyOf(f), part: 0, known: { kind: 'image' as const, width: 1, height: 1, parts: [{ at: 0, seconds: 0, about: '' }] } })), { stills: files.map((_, k) => ({ number: k + 1, about: k === 399 ? 'a surfer on a wave' : 'grey sky' })) })
  const shots = shotsOf(files, full, 'I went to learn how to be a surfer')
  assert.equal(shots.length, 300)
  assert.equal(shots[0]!.about, 'a surfer on a wave')
})
