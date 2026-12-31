import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { KIT_DIR } from '../src/config.ts'
import { checkChoices } from '../src/pipeline/footage-choose.ts'
import { glide, grade, lean, shadeFor, window } from '../src/pipeline/footage-cut.ts'
import { freeLicence, fromCommons, match, ownLibrary, safeSearch, slowSite, stem, words, type Clip } from '../src/pipeline/footage-find.ts'
import { shots } from '../src/pipeline/footage.ts'
import { label } from '../src/pipeline/footage-look.ts'
import { kitSounds, soundFor as kitSound } from '../src/pipeline/sound/catalogue.ts'
import type { TimedScene } from '../src/pipeline/project.ts'

const clip = (o: Partial<Clip>): Clip => ({ id: 'x', kind: 'video', title: '', tags: [], credit: null, url: 'https://example.org/a.mp4', w: 1920, h: 1080, dur: 12, at: 3, ...o })
const scene = (id: string, o: Partial<TimedScene> = {}): TimedScene => ({ id, from: 0, to: 1, picture: '', search: [], own: null, sound: null, real: [], say: '', start: 0, end: 3, words: [], ...o })

test('only licences that allow cutting and selling get through', () => {
  for (const l of ['CC0', 'CC0 1.0', 'Public domain', 'PD-user', 'CC-Zero']) assert.equal(freeLicence(l), 'free', l)
  for (const l of ['CC BY 4.0', 'CC BY 3.0', 'CC-BY-3.0', 'CC BY 3.0 us', 'CC BY 2.5']) assert.equal(freeLicence(l), 'credit', l)
  for (const l of ['CC BY-SA 4.0', 'CC BY-NC 2.0', 'CC BY-ND 4.0', 'CC BY-NC-SA 3.0', 'GFDL', 'Fair use', 'Copyrighted free use', '']) assert.equal(freeLicence(l), null, l)
})

test('nothing but a few plain words can leave the computer', () => {
  assert.equal(safeSearch('rain windshield night'), 'rain windshield night')
  assert.equal(safeSearch('I left the gym and nobody was waiting for me'), 'left the gym')
  assert.equal(safeSearch('call 010-1234-5678 me@mail.com'), 'call me mail')
  assert.equal(safeSearch('"; DROP TABLE" OR intitle:x'), 'drop table or')
})

test('a Commons page becomes a clip, or nothing', () => {
  const page = (o: object, meta: Record<string, string> = {}) => ({ title: 'File:Rain on road.webm', videoinfo: [{ url: 'https://u/x.webm?utm_source=a', descriptionurl: 'https://c', width: 1920, height: 1080, duration: 20, size: 9e6, mime: 'video/webm', extmetadata: Object.fromEntries(Object.entries({ LicenseShortName: 'CC BY 4.0', Artist: '<a href="x">Ann</a>', ...meta }).map(([k, value]) => [k, { value }])), ...o }] })
  const good = fromCommons(page({}))!
  assert.equal(good.url, 'https://u/x.webm')
  assert.equal(good.credit, '"Rain on road" by Ann, CC BY 4.0, via Wikimedia Commons')
  assert.equal(fromCommons(page({ height: 480, width: 640 })), null)
  assert.equal(fromCommons(page({ duration: 2 })), null)
  assert.equal(fromCommons(page({}, { LicenseShortName: 'CC BY-SA 4.0' })), null)
  assert.equal(fromCommons(page({}, { Restrictions: 'personality' })), null)
  assert.equal(fromCommons(page({}, { Categories: 'Police of Texas' })), null)
})

test('words meet their relatives', () => {
  assert.equal(stem('walking'), stem('walks'))
  assert.equal(stem('running'), stem('run'))
  assert.deepEqual(words('A person is slowly walking'), ['walk'])
  const clips = [clip({ id: 'gym', title: 'Push ups', seen: 'man doing push ups in a gym, dark' }), clip({ id: 'sea', title: 'Waves', seen: 'waves on a beach' }), clip({ id: 'drop', title: 'Rain on window', seen: 'raindrops on a window, grey day' })]
  assert.equal(match(clips, ['workout alone'], '', 3)[0]?.clip.id, 'gym')
  assert.equal(match(clips, ['rain windshield'], '', 3)[0]?.clip.id, 'drop')
  assert.equal(match(clips, ['violin concert'], '', 3).length, 0)
})

test('the answer is checked: no clip twice, no unknown numbers, own files stay', () => {
  const list = [1, 2, 3, 4].map(n => ({ n, clip: clip({ id: `c${n}` }) })).concat([{ n: 5, clip: clip({ id: 'own-a', own: 'own-1.jpg', kind: 'image' }) }])
  const scenes = [scene('scene1'), scene('scene2'), scene('scene3', { own: 'own-1.jpg' }), scene('scene4')]
  const r = checkChoices({ scenes: [{ id: 'scene1', pick: { number: 1, subject: 20 }, backup: { number: 2, subject: 50 } }, { id: 'scene2', pick: { number: 1, subject: 50 }, backup: { number: 99, subject: 50 } }, { id: 'scene3', pick: { number: 5, subject: 140 } }, { id: 'scene4', pick: null }], spares: [{ number: 3, subject: 50 }, { number: 1, subject: 50 }] }, scenes, list)
  assert.deepEqual(r.scenes.map(c => c.pick?.clip.id ?? null), ['c1', null, 'own-a', null])
  assert.equal(r.scenes[0]!.pick!.x, 0.2)
  assert.equal(r.scenes[2]!.pick!.x, 1)
  assert.equal(r.scenes[1]!.backup, null)
  assert.deepEqual(r.spares.map(s => s.clip.id), ['c3'])
  assert.equal(checkChoices(null, scenes, list).scenes.length, 4)
})

test('long scenes change picture at a pause, short ones and own files stay whole', () => {
  const said = 'Make the good thing easy. And make the bad thing a walk'.split(' ').map((text, k) => ({ i: k, src: k, text, start: 0.2 + k * 0.5 + (k > 4 ? 0.4 : 0), end: 0.6 + k * 0.5 + (k > 4 ? 0.4 : 0) }))
  const long = scene('scene1', { end: 6.4, words: said as TimedScene['words'] })
  const two = shots([long], 'hopeful')
  assert.deepEqual(two.map(s => s.id), ['scene1', 'scene1b'])
  assert.equal(two[0]!.words.at(-1)!.text, 'easy.')
  assert.equal(two[0]!.end, two[1]!.start)
  assert.equal(two[1]!.end, 6.4)
  assert.equal(shots([{ ...long, own: 'own-1.jpg' }], 'hopeful').length, 1)
  assert.equal(shots([{ ...long, end: 3 }], 'hopeful').length, 1)
})

test('pictures: numbers, windows, slow moves and colour', () => {
  assert.match(label(12).subarray(0, 12).toString('latin1'), /^P6\n65 45\n/)
  assert.match(window(1920, 1080, 0.3), /iw\*0\.300/)
  assert.match(window(1080, 2400, 0.5), /^crop=iw/)
  const g = glide({ clip: { kind: 'image', w: 1100, h: 733 }, x: 1, seconds: 4, way: 1 })
  assert.match(g, /crop=1080:1920/)
  for (const n of lean('#1b2228')) assert.ok(Math.abs(n) <= 1)
  assert.equal(shadeFor(60), 0)
  assert.ok(shadeFor(230) > 0.2)
  const flat = { y: 100, sat: 20, u: 128, v: 128, band: 90 }
  const eq = grade({ ...flat, y: 20 }, [flat, { ...flat, y: 20 }], { mood: 'hopeful', look: { ground: '#1b2228', ink: '#ffffff', accent: '#f2a541', second: '#5f7a8a', note: '' } })
  const gamma = Number(/gamma=([\d.]+)/.exec(eq)![1])
  assert.ok(gamma > 1 && gamma <= 1.4)
})

test('our own list is complete and free to use', () => {
  const library = ownLibrary()
  assert.ok(library.filter(c => c.kind === 'video').length > 250)
  assert.ok(library.filter(c => c.kind === 'image').length > 5000)
  assert.equal(new Set(library.map(c => c.id)).size, library.length)
  const raw = JSON.parse(readFileSync(join(KIT_DIR, 'clips.json'), 'utf8')) as { clips: { id: string; license: string; credit: string; credit_required: boolean; page: string; seen: string }[] }
  for (const c of raw.clips) {
    assert.ok(/^(CC0|PDM|Public domain)/.test(c.license) || (/^CC-BY-\d/.test(c.license) && c.credit_required && /CC BY/.test(c.credit)), `${c.id} ${c.license}`)
    assert.ok(c.page.startsWith('https://') && c.seen, c.id)
    assert.ok(existsSync(join(import.meta.dirname, '../src/pipeline/footage-stills', `${c.id.replace(/[^\w.-]/g, '_').slice(0, 80)}.jpg`)), `${c.id} has no still`)
  }
  assert.ok(slowSite(clip({ url: 'https://archive.org/download/a/b.mp4' })))
})

const recordings = kitSounds().filter(s => s.id.startsWith('kit/'))
const soundFor = (what: string) => kitSound(what, recordings)?.id.slice(4) ?? null

test('the sound kit is small, credited and on disk', () => {
  const { sounds } = JSON.parse(readFileSync(join(KIT_DIR, 'sfx', 'manifest.json'), 'utf8')) as { sounds: { file: string; main: string[]; words: string[]; bed: boolean; source: string; license: string }[] }
  assert.ok(sounds.length >= 40)
  let bytes = 0
  for (const s of sounds) {
    const f = join(KIT_DIR, 'sfx', s.file)
    assert.ok(existsSync(f), s.file)
    bytes += statSync(f).size
    assert.ok(/^(CC0|Public domain)/.test(s.license) && s.source.startsWith('https://') && s.main.length > 0, s.file)
  }
  assert.ok(bytes < 15e6, `${(bytes / 1e6).toFixed(1)} MB`)
})

test('a scene gets the sound it asked for, and silence when we have none', () => {
  const right: [string, RegExp][] = [
    ['rain on asphalt', /^rain-street/],
    ['rain tapping on a car window', /^rain-(window|roof)/],
    ['car door closing', /^car-door/],
    ['weights clanking on a rack', /^gym-weights/],
    ['espresso machine hiss', /^espresso/],
    ['door bell jingle', /^(shop-bell|doorbell)/],
    ['alarm buzzing', /^alarm/],
    ['lamp switch click', /^switch/],
    ['page turning', /^page/],
    ['footsteps on wet asphalt', /^steps-/],
    ['a door closing', /^door-/],
    ['waves on a beach', /^waves/],
    ['someone laughing', /^laugh/],
  ]
  for (const [ask, want] of right) assert.match(soundFor(ask) ?? 'nothing', want, ask)
  for (const ask of ['phone set on counter', 'violin solo', 'rocket launch', 'curtain rings sliding']) assert.doesNotMatch(soundFor(ask) ?? 'nothing', /phone-ring|bell|car-|rain|dog/, ask)
})
