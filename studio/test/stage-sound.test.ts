// The mixer, with a pretend voice: a tone that comes and goes like somebody talking. And the marks of the director.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { KIT_DIR } from '../src/config.ts'
import { ffmpeg, probe } from '../src/exec.ts'
import { HOP } from '../src/pipeline/audio.ts'
import { packSound } from '../src/pipeline/finish.ts'
import { VOICE_LUFS, lay, loudestPart, loudness, measure, mixFilm, type Laid, type Talk } from '../src/pipeline/mix.ts'
import { RATE, clearness, goRound, readStereo, writeStereo, type Stereo } from '../src/pipeline/sound/samples.ts'
import { moments, moved, stageKit, type Cue } from '../src/pipeline/stage/sound.ts'

const dir = mkdtempSync(join(tmpdir(), 'yap-stage-'))
const kit = stageKit()
const inDb = (x: number) => 20 * Math.log10(x + 1e-9)

/** The loudest moment between two times, in seconds. */
const loudest = (x: Stereo, from = 0, to = x.length / 2 / RATE): number => {
  let best = 0
  let peak = -1
  for (let i = Math.round(from * RATE) * 2; i < Math.round(to * RATE) * 2; i++) if (Math.abs(x[i]!) > peak) [peak, best] = [Math.abs(x[i]!), i >> 1]
  return best / RATE
}
/** The average loudness of a stretch, both sides together. */
const level = (x: Stereo, from: number, to: number): number => {
  const part = x.subarray(Math.round(from * RATE) * 2, Math.round(to * RATE) * 2)
  return inDb(Math.sqrt((part.reduce((a, v) => a + v * v, 0) / part.length) * 2))
}
/** Speaks for 1.6 s, is quiet for 0.4 s, until `end`. */
const voice = (seconds: number, end: number): string => {
  const x = new Float32Array(Math.round(seconds * RATE) * 2)
  for (let i = 0; i < x.length / 2; i++) {
    const t = i / RATE
    if (t % 2 < 1.6 && t < end) x[i * 2] = x[i * 2 + 1] = Math.sin(2 * Math.PI * 190 * t) * 0.1 * (0.55 + 0.45 * Math.sin(2 * Math.PI * 4 * t))
  }
  const file = join(dir, `voice-${seconds}.wav`)
  writeStereo(file, x)
  return file
}
/** Nobody speaks, or somebody does all the time, so loud where words are made clear. */
const silence = (seconds: number, much = 0, clear = 1): Talk => ({ much: new Float32Array(Math.ceil(seconds / HOP)).fill(much), now: new Float32Array(Math.ceil(seconds / HOP)).fill(much), clear: new Float32Array(Math.ceil(seconds / HOP)).fill(clear) })
const soft: Laid[] = await Promise.all(kit.sounds.map(async (s, k) => ({ ...(await measure(join(KIT_DIR, 'stage', 'sounds', s.file))), file: join(KIT_DIR, 'stage', 'sounds', s.file), at: 1 + k * 2, role: 'move', level: 0 }) as Laid))
const thud = soft[kit.sounds.findIndex(s => s.name === 'thud')]!

test('every soft sound in the kit is there, may be used, and says rightly when it is loudest', () => {
  assert.equal(kit.sounds.length, 18)
  for (const [k, s] of kit.sounds.entries()) {
    assert.ok(Math.abs(soft[k]!.peakAt - s.peakAt) < 0.0001, `${s.name} is loudest at ${soft[k]!.peakAt}`)
    assert.match((s as unknown as { licence: string }).licence, /CC0|own code/)
  }
})

test('a sound is loudest exactly at its moment, as loud as its role allows, and the next mix sounds the same', () => {
  const frames = 38 * RATE
  const x = lay(soft, frames, silence(38), readStereo)
  // Left and right may peak a moment apart, so which one is louder counts for up to a thousandth of a second.
  for (const s of soft) assert.ok(Math.abs(loudest(x, s.at - 0.5, s.at + 1.4) - s.at) < 0.001, `${s.file} is at ${loudest(x, s.at - 0.5, s.at + 1.4)}, not ${s.at}`)
  assert.deepEqual(lay(soft, frames, silence(38), readStereo), x)
  // One more sound changes nothing about the others.
  assert.deepEqual(lay([...soft, { ...thud, at: 37 }], frames, silence(38), readStereo).subarray(0, 36 * RATE * 2), x.subarray(0, 36 * RATE * 2))
  // What carries the film is louder than a movement, and both have more room when nobody speaks.
  const peak = (role: Laid['role'], talk: number) => inDb(lay([{ ...thud, at: 1, role }], 2 * RATE, silence(2, talk), readStereo).reduce((m, v) => Math.max(m, Math.abs(v)), 0))
  assert.ok(peak('accent', 1) > peak('thing', 1) && peak('thing', 1) > peak('move', 1) && peak('move', 1) > peak('place', 1))
  assert.ok(peak('accent', 0) > peak('accent', 1) + 2)
  assert.ok(peak('accent', 0) < -6)
  // A bright sound on top of a word steps back until the word is clear. A dull one doesn't have to.
  const loud = (name: string, clear: number) => inDb(lay([{ ...soft[kit.sounds.findIndex(s => s.name === name)]!, at: 1, role: 'thing' }], 2 * RATE, silence(2, 1, clear), readStereo).reduce((m, v) => Math.max(m, Math.abs(v)), 0))
  const steps = (name: string) => loud(name, 1) - loud(name, 0.02)
  assert.ok(steps('click') > 1.5 && steps('click') < 4.1 && steps('thud') < steps('click') - 1, `click ${steps('click')}, thud ${steps('thud')}`)
  // Left is left.
  const left = lay([{ ...thud, at: 1, side: -1 }], 2 * RATE, silence(2), readStereo)
  assert.ok(left.filter((_, i) => i % 2 === 0).reduce((m, v) => Math.max(m, Math.abs(v)), 0) > 1.2 * left.filter((_, i) => i % 2 === 1).reduce((m, v) => Math.max(m, Math.abs(v)), 0))
})

test('what makes words clear lies between 1 and 4 kHz', () => {
  const tone = (hz: number) => clearness(Float32Array.from({ length: RATE * 2 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * (i >> 1)) / RATE)))[50]!
  assert.ok(Math.abs(inDb(tone(2000)) - inDb(0.5 / Math.SQRT2)) < 1)
  assert.ok(tone(150) < tone(2000) / 20 && tone(14_000) < tone(2000) / 8)
})

test('what goes on begins at its moment, is over at its end, and goes round when it is too short', () => {
  // Four seconds of soft noise that swell a little every half second.
  let seed = 1
  const noise = Float32Array.from({ length: 4 * RATE * 2 }, (_, i) => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.2 * (1 + 0.3 * Math.sin((2 * Math.PI * (i >> 1)) / RATE / 0.5)))
  const file = join(dir, 'rain.wav')
  writeStereo(file, noise)
  const s: Laid = { file, at: 2, until: 14, peakAt: 1.7, peakDb: -18, lufs: -20, role: 'place', level: 0 }
  const x = lay([s], 20 * RATE, silence(20), readStereo)
  assert.ok(level(x, 0, 2) < -100 && level(x, 14.05, 20) < -100)
  for (let t = 3; t < 12.5; t += 0.5) assert.ok(level(x, t, t + 0.5) > level(x, 5, 6) - 3, `a hole at ${t}`)
  // Three quiet seconds and then a growl: of a short piece the growl is what is heard.
  const late = new Float32Array(5 * RATE * 2)
  for (let i = 3 * RATE * 2; i < 4 * RATE * 2; i++) late[i] = noise[i]!
  assert.ok(level(loudestPart(late, 1.2), 0, 1.2) > -40)
  assert.equal(loudestPart(late, 9), late)
})

test('music that is too short goes round on the beat, without a gap', () => {
  // 100 beats a minute for 30 s, the first of every four louder, then a last note that dies away.
  const beat = 0.6
  const x = new Float32Array(36 * RATE * 2)
  for (let i = 0; i < x.length / 2; i++) {
    const t = i / RATE
    const n = Math.floor(t / beat)
    const since = t - n * beat
    x[i * 2] = x[i * 2 + 1] = t < 30 ? Math.sin(2 * Math.PI * 220 * t) * (0.05 + (n % 4 ? 0.2 : 0.5) * Math.exp(-since * 12)) : Math.sin(2 * Math.PI * 220 * t) * 0.3 * Math.exp(-(t - 30) * 3)
  }
  for (const bar of [0, 4 * beat]) {
    const y = goRound(x, 80 * RATE, bar)
    assert.equal(y.length, 80 * RATE * 2)
    for (let t = 0; t < 79; t += 0.6) assert.ok(level(y, t, t + 0.6) > level(x, 0.6, 1.2) - 1, `quiet at ${t}`)
    // The loud beats still come every 2.4 s, also after it went round twice.
    for (let k = 1; k < 32; k++) assert.ok(Math.abs(loudest(y, k * 2.4 - 1.2, k * 2.4 + 1.2) - k * 2.4) < 0.03, `bar ${k} is at ${loudest(y, k * 2.4 - 1.2, k * 2.4 + 1.2)}`)
  }
  assert.equal(goRound(x, 10 * RATE).length, 10 * RATE * 2)
})

test('however many sounds there are, they stay well under the voice', () => {
  const crowd = Array.from({ length: 400 }, (_, k): Laid => ({ ...soft[(k * 7) % 18]!, at: k * 0.05, role: 'accent', level: 4 }))
  const x = lay(crowd, 21 * RATE, silence(21, 1), readStereo)
  for (let t = 0.5; t < 19.6; t += 0.4) assert.ok(level(x, t, t + 0.4) < VOICE_LUFS - 9, `${level(x, t, t + 0.4)} at ${t}`)
})

test('a whole film: the right loudness, the voice on top, each layer alone, and nothing else left lying around', async () => {
  const seconds = 90
  const music = join(KIT_DIR, 'music', 'angry-improv-for-evil.m4a')
  const out = join(dir, 'film.wav')
  // This music is 54 s long, so it has to go round here. A lone thud lands while nobody speaks.
  const sounds = [...Array.from({ length: 40 }, (_, k): Laid => ({ ...soft[(k * 7) % 18]!, at: 1 + k * 2.1, role: 'thing' })).filter(c => Math.abs(c.at - 41.8) > 1.6 && c.at % 2 < 1.1), { ...thud, at: 41.8, role: 'accent', level: 4 } satisfies Laid]
  const input = { voice: voice(seconds, 88), seconds, lastWordEnd: 87.6, sounds, music: { file: music, from: 2, opens: [{ at: 0, db: 0 }, { at: 60, db: 0 }, { at: 63, db: 3 }] }, out }
  const t0 = Date.now()
  const layers = await mixFilm(input)
  assert.ok(Date.now() - t0 < 20_000)
  const all = await loudness(out)
  assert.ok(Math.abs(all.lufs + 14) <= 0.5, `${all.lufs} LUFS`)
  assert.ok(all.peak <= -1.5, `peak ${all.peak}`)
  assert.equal((await probe(out)).duration, seconds)
  const x = readStereo(out)
  assert.ok(Math.abs(loudest(x, 41.65, 41.95) - 41.8) < 0.001, `the thud is at ${loudest(x, 41.65, 41.95)}`)
  // While nobody speaks there is only music left, and once the thud.
  for (let t = 2; t < 86; t += 2) if (t !== 40) assert.ok(level(x, t + 0.1, t + 1.5) - level(x, t + 1.65, t + 1.95) > 8, `at ${t}`)
  assert.ok(level(x, 89.99, 90) < -45)
  // What is listened to afterwards: the sounds alone are silent where there is none.
  assert.ok(level(readStereo(layers.fx), 42.6, 42.9) < -60)
  assert.ok(Math.abs((await loudness(layers.voice)).lufs - VOICE_LUFS) < 0.5)
  assert.ok((await loudness(layers.music!)).lufs < VOICE_LUFS - 12)
  const first = readFileSync(out)
  await mixFilm(input)
  assert.ok(first.equals(readFileSync(out)))
  assert.deepEqual(readdirSync(dir).filter(f => f.startsWith('film')).sort(), ['film.wav', 'film.wav.fx.wav', 'film.wav.music.wav', 'film.wav.voice.wav'])
  // Without music and without sounds it is still a film.
  const bare = await mixFilm({ ...input, music: null, sounds: [], out: join(dir, 'bare.wav') })
  assert.equal(bare.music, null)
  assert.ok(existsSync(bare.fx))
})

test('packed into the video, the sound never goes over what a phone can play', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'yap-pack-')), 'sharp.wav')
  // Hard edges: exactly what packing makes louder than it was.
  await ffmpeg(['-f', 'lavfi', '-i', 'aevalsrc=0.82*sgn(sin(2*PI*440*t))*gt(mod(t\\,0.5)\\,0.4):s=48000:d=4', '-ac', '2', file])
  const out = await packSound(file)
  assert.ok((await loudness(file)).peak < -1)
  assert.ok((await loudness(out)).peak <= -0.3, String((await loudness(out)).peak))
})

test('hundreds of marks become a few moments, typing is one of them, and words count more than names', () => {
  const cues: Cue[] = [
    ...Array.from({ length: 200 }, (_, k) => ({ at: k * 0.2, what: ['pop-a', 'tick-b', 'swish-in', 'swish-out'][k % 4]! })),
    ...Array.from({ length: 20 }, (_, k) => ({ at: 10 + k * 0.08, what: `key-${1 + (k % 4)}`, level: -6 })),
    { at: 20.05, what: 'a coffee cup is set down on the table' }, { at: 30.05, what: 'thud' }, { at: 99, what: 'thud' }, { at: NaN, what: 'thud' },
  ]
  const seen = moments(cues, 40)
  assert.ok(seen.length <= 36, `${seen.length}`)
  const typing = seen.filter(m => m.what.startsWith('letters are typed'))
  assert.equal(typing.length, 1)
  assert.ok(Math.abs(typing[0]!.until! - 11.52) < 0.01)
  assert.ok(seen.some(m => m.at === 20.05 && m.what.startsWith('a coffee cup')))
  assert.ok(seen.some(m => m.at === 30.05 && m.what.startsWith('something heavy lands')))
  assert.ok(seen.every((m, k) => !k || m.at >= seen[k - 1]!.at))
  assert.deepEqual(moments([], 40), [])
})

test('a film that was changed takes its sounds along', () => {
  const before = [{ at: 5, what: 'the door shuts' }, { at: 9, what: 'thud' }]
  assert.ok(Math.abs(moved(5.1, before, [{ at: 5.4, what: 'the door shuts' }, { at: 9, what: 'thud' }]) - 0.4) < 1e-9)
  assert.equal(moved(9, before, before), 0)
  assert.ok(Math.abs(moved(5, before, [{ at: 6.5, what: 'the door shuts' }]) - 1.5) < 1e-9)
  // Another thud a second later is another thud.
  assert.equal(moved(9, before, [{ at: 9.9, what: 'thud' }]), 0)
  // Gone, or never on a mark: it stays where it is.
  assert.equal(moved(5, before, [{ at: 9, what: 'thud' }]), 0)
  assert.equal(moved(7, before, [{ at: 5.4, what: 'the door shuts' }]), 0)
})
