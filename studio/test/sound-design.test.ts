// The sheet of the sound designer, with a stand-in for Claude, and the whole way from sheet to finished sound with a pretend ear.
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const home = mkdtempSync(join(tmpdir(), 'yap-design-'))
process.env.YAPPERBOARD_HOME = home
const { SPEED } = await import('../src/pipeline/finish.ts')
const { loudness } = await import('../src/pipeline/mix.ts')
const { checkPlan, purposeOf } = await import('../src/pipeline/plan.ts')
const { kitSounds } = await import('../src/pipeline/sound/catalogue.ts')
const { checkSheet, designSound, filmText, plainSheet } = await import('../src/pipeline/sound/design.ts')
const { every5, makeSound, opens } = await import('../src/pipeline/sound/film.ts')
const { inARow } = await import('../src/pipeline/sound/make.ts')
const { RATE, writeStereo } = await import('../src/pipeline/sound/samples.ts')
type Plan = import('../src/pipeline/plan.ts').Plan
type TimedScene = import('../src/pipeline/project.ts').TimedScene
type SheetSound = import('../src/pipeline/sound/rules.ts').SheetSound
type Ears = import('../src/pipeline/sound/film.ts').Ears

const words = 'I pour a coffee and I sit down. The door shuts behind me. Rain on the window. And then I finally laugh again.'.split(' ').map((text, i) => ({ i, src: i, text, start: 0.3 + i * 0.8, end: 0.3 + i * 0.8 + 0.5 }))
const seconds = 20
const scene = (n: number, from: number, to: number, x: Partial<TimedScene> = {}): TimedScene => ({ id: `scene${n}`, from, to, picture: 'A small kitchen.', search: [], own: null, sound: null, real: [], say: '', start: from ? words[from]!.start - 0.13 : 0, end: words[to + 1]?.start ?? seconds, words: words.slice(from, to + 1), ...x })
const scenes = [scene(1, 0, 7, { sound: 'coffee poured into a cup', feel: 'slow, tired', energy: 0.2 }), scene(2, 8, 12, { sound: 'a door closing' }), scene(3, 13, 16, { sound: 'rain on a window' }), scene(4, 17, 22, { energy: 0.9 })]
const plan = { title: 'Coffee', kind: 'story', mood: 'calm', style: 'cartoon', music: { feel: 'soft piano', energy: 'low', liftAt: 17 }, scenes, keep: [[0, 22]] } as unknown as Plan
const input = { dir: home, plan, scenes, words, cues: [], seconds, makes: false }
const all = kitSounds()
const known = new Map(all.map(s => [s.id, s]))

/** Answers one after the other, like Claude Code does, and keeps what it was asked. */
function pretendClaude(...answers: unknown[]): () => string[] {
  const dir = mkdtempSync(join(tmpdir(), 'yap-claude-'))
  const file = join(dir, 'claude')
  writeFileSync(join(dir, 'answers.json'), JSON.stringify(answers))
  writeFileSync(file, `#!${process.execPath}
const fs = require('fs')
const n = fs.readdirSync(${JSON.stringify(dir)}).filter(f => f.startsWith('asked')).length
fs.writeFileSync(${JSON.stringify(dir)} + '/asked' + n, fs.readFileSync(0))
const a = JSON.parse(fs.readFileSync(${JSON.stringify(dir)} + '/answers.json'))[n]
if (a === undefined || a === null) process.exit(1)
console.log(JSON.stringify({ type: 'result', subtype: 'success', result: '', structured_output: a, total_cost_usd: 0.1, num_turns: 1 }))
`)
  chmodSync(file, 0o755)
  process.env.YAPPERBOARD_CLAUDE = file
  return () => readdirSync(dir).filter(f => f.startsWith('asked')).sort().map(f => readFileSync(join(dir, f), 'utf8'))
}
const at = (at: number, id: string, x: object = {}) => ({ at, id, role: 'thing' as const, why: 'seen', level: 0, until: null, dur: null, side: null, ...x })
const music = { words: 'slow felt piano, no drums', mood: 'calm', energy: [0.2, 0.3, 0.2, 0.8] }

test('Claude reads the words with their seconds, the scenes, the gaps, the moments and the whole catalogue', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yap-sheet-'))
  const asked = pretendClaude({ music, sounds: [at(2.7, 'kit/pour', { until: 4.4 }), at(9.8, 'kit/door-close', { side: -0.4 })] })
  const d = await designSound({ ...input, dir, cues: [{ at: 9.83, what: 'the door falls shut' }] })
  assert.equal(d.by, 'claude')
  assert.deepEqual(d.sheet.sounds.map(s => [s.id, s.at, s.until, s.side]), [['kit/pour', 2.7, 4.4, undefined], ['kit/door-close', 9.83, undefined, -0.4]])
  assert.equal(asked().length, 1)
  const text = asked()[0]!
  for (const part of ['kit/pour: water being poured into a cup', 'coffee(2.7)', 'feels slow, tired, energy 0.2', '9.83 the door falls shut', 'is a story', 'Nobody speaks: ', 'at most 2 in the whole film']) assert.ok(text.includes(part), part)
  for (const s of all) assert.ok(text.includes(`${s.id}: `), s.id)
  // An interrupted film goes on with the sheet it has. One that was planned anew gets a new one.
  process.env.YAPPERBOARD_CLAUDE = '/nowhere'
  assert.deepEqual((await designSound({ ...input, dir })).sheet, d.sheet)
  assert.equal((await designSound({ ...input, dir, plan: { ...plan, title: 'Tea' } })).by, 'code')
})

test('without Claude there are still the few sounds the scenes asked for, on the word that names them', async () => {
  pretendClaude(null)
  const d = await designSound({ ...input, dir: mkdtempSync(join(tmpdir(), 'yap-sheet-')) })
  assert.equal(d.by, 'code')
  assert.deepEqual(d.sheet.sounds.map(s => [s.id, s.role]), [['kit/pour', 'thing'], ['kit/door-close', 'thing'], ['kit/rain-window', 'place']])
  assert.ok(Math.abs(d.sheet.sounds[1]!.at - words[9]!.end) < 1e-9, 'the door is heard on "door"')
  assert.deepEqual(d.sheet.music, { words: 'soft piano', mood: 'calm', energy: [0.2, 0.3, 0.3, 0.9] })
  // The director's words are enough, too, and rain goes on through two scenes.
  const s = plainSheet({ plan, seconds, cues: [{ at: 5, what: 'a bunch of keys jingling' }], scenes: [scene(1, 0, 12, { sound: 'rain on a window' }), scene(2, 13, 22, { sound: 'rain on a window' })] }, all)
  assert.deepEqual(s.sounds.map(x => [x.id, x.at, x.until]), [['kit/rain-window', 0, seconds], ['kit/keys', 5, undefined]])
})

test('numbers and names are never trusted', () => {
  const s = checkSheet({ music: { mood: 'loud', energy: [5, NaN] as number[] }, sounds: [at(-3, ' kit/keys '), at(2, 'kit/rain-window', { until: null, level: 40 }), at(4, 'kit/fireworks'), at(5, 'kit/keys', { role: 'boss', until: 5.1 }), { at: 'x' } as never] }, input, known)
  assert.deepEqual(s.sounds.map(x => [x.id, x.at, x.role, x.level]), [['kit/keys', 0, 'thing', 0], ['kit/rain-window', 2, 'place', 4], ['kit/fireworks', 4, 'thing', 0], ['kit/keys', 5, 'thing', 0]])
  // Rain ends with its scene, and fireworks that last eight seconds are there after four.
  assert.equal(s.sounds[1]!.until, scenes[0]!.end)
  assert.ok(Math.abs(s.sounds[2]!.until! - 4 - 4 * SPEED) < 1e-9)
  assert.equal(s.sounds[3]!.until, undefined)
  assert.equal(s.music.mood, 'calm')
  assert.deepEqual(s.music.energy, [1, 0.3, 0.3, 0.9])
})

test('a sound that belongs to something in the picture is heard exactly then, also when Claude would rather wait for the gap', () => {
  const cues = [{ at: 5.13, what: 'a cup breaks into pieces on the kitchen tiles' }, { at: 8.42, what: 'thud' }]
  const s = (x: number, why: string) => checkSheet({ sounds: [at(x, 'kit/plate-break', { why })] }, { ...input, cues }, known).sounds[0]!.at
  assert.equal(s(5.4, 'the coffee cup hits the tiles and breaks'), 5.13)
  assert.equal(s(5.4, 'he laughs out loud'), 5.4)
  assert.equal(s(8.4, 'something lands'), 8.42)
  assert.equal(s(6, 'the coffee cup hits the tiles and breaks'), 6)
})

test('films planned before there was a sound designer still work, and new plans say what the film is for', () => {
  assert.equal(purposeOf({ kind: 'business' }), 'advert')
  assert.equal(purposeOf({ kind: 'business', purpose: 'launch' }), 'launch')
  assert.match(filmText({ ...input, scenes: scenes.map(({ feel: _, energy: __, ...s }) => s) }), /scene1, 0\.0 to .* s\n/)
  const raw = { title: 'T', mood: 'calm', moodWhy: '', style: 'cartoon', purpose: 'launch', look: { ground: '', ink: '', accent: '', second: '', note: '' }, music: { feel: '', energy: 'low', liftAt: null }, strong: [], scenes: [{ from: 0, picture: 'x', search: [], own: null, sound: null, feel: ' proud ', energy: 7 }] }
  const p = checkPlan(raw as never, words, 'cartoon', [])
  assert.deepEqual([p.purpose, p.scenes[0]!.feel, p.scenes[0]!.energy], ['launch', 'proud', 1])
  const old = checkPlan({ ...raw, purpose: 'boss', scenes: [{ from: 0, picture: 'x', search: [], own: null, sound: null }] } as never, words, 'cartoon', [])
  assert.ok(!('purpose' in old) && !('feel' in old.scenes[0]!) && !('energy' in old.scenes[0]!))
})

test('the music opens where the feeling turns, once, and its energy is told in fives', () => {
  const sheet = { music: { words: '', mood: 'calm' as const, energy: [0.2, 0.3, 0.2, 0.9] }, sounds: [] }
  const curve = opens({ plan, sheet, scenes, words })
  const turn = words[17]!.start / SPEED
  const db = (t: number) => curve.findLast(p => p.at <= t)!.db
  assert.ok(db(turn + 3) > db(turn - 0.1) + 3, JSON.stringify(curve))
  assert.ok(curve.every((p, k) => !k || p.at > curve[k - 1]!.at))
  assert.ok(curve.every(p => p.db < 6 && p.db > -4))
  assert.deepEqual(every5(sheet, scenes, seconds), [0.2, 0.3, 0.9, 0.9])
})

test('one step becomes a walk: as many as there is time for, by turns, and none like the one before', () => {
  const take = (v: number) => new Float32Array(2000).fill(v)
  const x = inARow([take(0.1), take(0.2), take(0.4)], 3, 0.5, 'Coffee')
  const starts: number[] = []
  for (let i = 2; i < x.length; i += 2) if (x[i]! > 0 && x[i - 2] === 0) starts.push(i / 2 / RATE)
  assert.equal(starts.length, 5, 'and the first one at 0')
  starts.forEach((t, k) => assert.ok(Math.abs(t - (k + 1) * 0.5) < 0.05, `${t}`))
  const level = (t: number) => x[Math.round((t + 0.005) * RATE) * 2]!
  assert.equal(new Set([0, ...starts].map(t => level(t).toFixed(4))).size, 6)
  assert.deepEqual(inARow([take(0.1), take(0.2), take(0.4)], 3, 0.5, 'Coffee'), x)
})

/** A second of speech, a gap, a second of speech. */
const voice = (dir: string): string => {
  const x = new Float32Array(Math.round((seconds / SPEED) * RATE) * 2)
  for (let i = 0; i < x.length / 2; i++) if ((i / RATE) % 1.4 < 1 && i / RATE < 15.5) x[i * 2] = x[i * 2 + 1] = 0.1 * Math.sin((2 * Math.PI * 190 * i) / RATE)
  writeStereo(join(dir, 'fast.wav'), x)
  return join(dir, 'fast.wav')
}
const ears = (made: (id: string) => boolean = () => true): Ears => ({
  ear: () => ({ makes: true, listens: true, share: 1, problem: null }),
  rankMusic: async () => [],
  makeSounds: async asks => asks.filter(a => made(a.id)).map(a => {
    const x = new Float32Array(Math.round((a.dur ?? 0.4) * RATE) * 2)
    for (let i = 0; i < x.length / 2; i++) x[i * 2] = x[i * 2 + 1] = 0.5 * Math.sin((2 * Math.PI * 700 * i) / RATE) * Math.exp((-i / RATE) * 8)
    writeStereo(a.out, x)
    return { key: a.key, id: a.id, file: a.out, seconds: x.length / 2 / RATE, peakAt: 0.001, peakDb: -6, lufs: -16, clean: true }
  }),
})
const sheetOf = (sounds: SheetSound[]) => ({ film: '', sheet: { music: { words: 'slow piano', mood: 'calm' as const, energy: [0.2, 0.3, 0.2, 0.8] }, sounds }, cues: [], out: [], by: 'claude' as const, costUsd: 0 })
const placed = (at: number, id: string, x: Partial<SheetSound> = {}): SheetSound => ({ at, id, why: 'seen', role: 'thing', level: 0, ...x })
const report = (dir: string) => JSON.parse(readFileSync(join(dir, 'sound.json'), 'utf8')) as { used: { id: string; heardAt: number; level: number }[]; changed: { what: string }[]; rounds: number; music: { id: string } }

test('from sheet to sound: mixed once, and only the mix is left', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yap-made-'))
  const r = await makeSound({ dir, plan, scenes, words, cues: [], designed: sheetOf([placed(3, 'kit/keys'), placed(9, 'kit/door-close'), placed(12, 'kit/rain-window', { role: 'place', until: 15 })]), voice: voice(dir), seconds, out: join(dir, 'sound.wav') }, ears())
  assert.match(r.line, /^Sound: 3 sounds, 3 different; music: .+, calm$/)
  assert.deepEqual(readdirSync(dir).sort(), ['fast.wav', 'sound.json', 'sound.wav'])
  const { lufs } = await loudness(join(dir, 'sound.wav'))
  assert.ok(Math.abs(lufs + 14) < 0.6, `${lufs} LUFS`)
  assert.deepEqual(report(dir).used.map(u => u.heardAt), [3, 9, 12].map(t => Number((t / SPEED).toFixed(2))))
  assert.ok(existsSync(join(home, 'music-used.json')))
})

test('a computer without an ear uses the kit under the same rules', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yap-made-'))
  const deaf: Ears = { ...ears(), ear: () => ({ makes: false, listens: false, share: 0, problem: null }), makeSounds: async () => assert.fail('it cannot make sounds') }
  await makeSound({ dir, plan, scenes, words, cues: [], designed: sheetOf([placed(3, 'kit/keys'), placed(5, 'kit/keys'), placed(9, 'stage/pop-a', { role: 'move' }), placed(11, 'stage/pop-b', { role: 'move' })]), voice: voice(dir), seconds, out: join(dir, 'sound.wav') }, deaf)
  const o = report(dir)
  assert.deepEqual(o.used.map(u => u.id), ['kit/keys', 'stage/pop-a'])
})
