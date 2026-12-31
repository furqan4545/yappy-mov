import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { captionChunks, splitLines } from '../src/pipeline/captions.ts'
import { LEAD, TAIL, planCut } from '../src/pipeline/cut.ts'
import { placeWords, parseWhisper, dropGhosts } from '../src/pipeline/listen.ts'
import { HOP, envelope, type Samples } from '../src/pipeline/audio.ts'
import { PAUSES, cutOwn, stumbles, takeOut } from '../src/pipeline/own-cut.ts'
import { addMissed, checkPick } from '../src/pipeline/own-voice.ts'
import { balance } from '../src/pipeline/voice-finish.ts'
import { matchSound } from '../src/pipeline/sound/catalogue.ts'
import { checkPlan } from '../src/pipeline/plan.ts'
import type { Word } from '../src/types.ts'

const say = (text: string, gap = 0.05): Word[] => {
  let at = 0
  return text.split(' ').map((t, i) => {
    const w = { i, text: t, start: at, end: at + 0.3 }
    at += 0.3 + (/[.!?]$/.test(t) ? 0.8 : gap)
    return w
  })
}
const near = (a: number, b: number, by = 0.011) => assert.ok(Math.abs(a - b) <= by, `${a} is not near ${b}`)

test('cutting keeps the words in order, on time, and never lets a removed word back in', () => {
  const words = say('I um I just left the gym. And uh honestly I almost stayed home.')
  const cut = planCut(words, [[2, 6], [9, 13]], 0.5)
  assert.equal(cut.words.map(w => w.text).join(' '), 'I just left the gym. honestly I almost stayed home.')
  near(cut.words[0]!.start, LEAD + Math.min(0.08, words[2]!.start - words[1]!.end))
  for (let k = 1; k < cut.words.length; k++) assert.ok(cut.words[k]!.start >= cut.words[k - 1]!.end - 1e-9, 'words overlap')
  for (const p of cut.pieces) for (const gone of [words[0]!, words[1]!, words[7]!, words[8]!]) assert.ok(p.to <= gone.start + 1e-9 || p.from >= gone.end - 1e-9, `${gone.text} can still be heard`)
  near(cut.seconds, cut.words.at(-1)!.end + TAIL)
})

test('long silences are shortened, short ones are left alone', () => {
  const words = say('Wait. And then nothing. Yes.')
  const cut = planCut(words, [[0, 4]], 0.4)
  near(cut.words[1]!.start - cut.words[0]!.end, 0.4)
  near(cut.words[2]!.start - cut.words[1]!.end, 0.05)
})

test('the plan is repaired: ranges joined, scenes cover exactly what was kept', () => {
  const words = say('a b c d e f g h i j')
  const scene = (from: number) => ({ from, picture: 'x', search: [], own: 'nope.jpg', sound: null })
  const p = checkPlan(
    { title: ' “Hello” ', mood: 'calm', moodWhy: 'ok', style: 'sketch', keep: [{ from: 6, to: 8 }, { from: 1, to: 2 }, { from: 2, to: 4 }], scenes: [scene(7), scene(0), scene(5)], look: { ground: 'red', ink: '#FFFFFF', accent: '#123456', second: '#abcdef', note: '' }, music: { feel: '', energy: 'low', liftAt: 5 }, strong: [2, 5, 7] },
    words, 'auto', [],
  )
  assert.deepEqual(p.keep, [[1, 4], [6, 8]])
  assert.deepEqual(p.scenes.map(s => [s.from, s.to]), [[1, 4], [6, 6], [7, 8]])
  assert.equal(p.title, 'Hello')
  // Pencil is always drawn on light paper, whatever Claude said.
  assert.equal(p.look.ground, '#eceae4')
  assert.equal(p.look.ink, '#1c1f24')
  assert.equal(p.scenes[0]!.own, null)
  assert.equal(p.music.liftAt, 6)
  assert.deepEqual(p.strong, [2])
})

test('captions break where a person breathes and show every word once', () => {
  const words = say('You don’t have to feel like it. You just have to walk in.').map(w => ({ ...w, src: w.i }))
  const chunks = captionChunks(words, { language: 'en', upper: true, end: 20 })
  assert.equal(chunks.flatMap(c => c.lines.flat()).map(w => w.s).join(' '), 'YOU DON’T HAVE TO FEEL LIKE IT. YOU JUST HAVE TO WALK IN.')
  assert.equal(chunks.length, 2)
  for (let k = 1; k < chunks.length; k++) assert.ok(chunks[k]!.from >= chunks[k - 1]!.to, 'two phrases on screen at once')
  for (const c of chunks) assert.ok(c.lines.length <= 3)
  assert.ok(splitLines(words.slice(0, 7), false).every(l => l.length > 0))
})

test('Whisper’s pieces become words, and words made up over silence are dropped', () => {
  const t = (text: string, at: number) => ({ text, t_dtw: at })
  const anchors = parseWhisper({
    transcription: [
      { text: ' I', offsets: { from: 0, to: 0 }, tokens: [t(' I', 30)] },
      { text: ' don', offsets: { from: 0, to: 0 }, tokens: [t(' don', 50)] },
      { text: "'t", offsets: { from: 0, to: 0 }, tokens: [t("'t", 60)] },
      { text: ' [Music]', offsets: { from: 0, to: 0 }, tokens: [t('[Music]', 70)] },
      { text: ' know', offsets: { from: 0, to: 0 }, tokens: [t(' know', 90)] },
      { text: '.', offsets: { from: 0, to: 0 }, tokens: [t('.', 95)] },
      { text: ' Thank', offsets: { from: 0, to: 0 }, tokens: [t(' Thank', 300)] },
    ],
  })
  assert.deepEqual(anchors.map(a => a.text), ['I', "don't", 'know.', 'Thank'])
  // One second of voice, then silence.
  const env = Float32Array.from({ length: 400 }, (_, k) => (k > 10 && k < 95 ? -20 : -75))
  const heard = dropGhosts(anchors, env, 4)
  assert.deepEqual(heard.map(a => a.text), ['I', "don't", 'know.'])
  const words = placeWords(heard, env, 4)
  near(words[0]!.start, 0.08, 0.03)
  assert.ok(words[2]!.end < 1.05)
})

test('a door that opens never sounds like one that shuts, and an unknown sound is silence', () => {
  const { sounds } = JSON.parse(readFileSync(new URL('../kit/sfx/manifest.json', import.meta.url), 'utf8'))
  const of = (ask: string) => matchSound<{ file: string; main: string[]; words: string[] }>(ask, sounds)?.file ?? null
  assert.equal(of('a heavy door swinging open'), 'door-open.m4a')
  assert.equal(of('a heavy door slams shut'), 'door-heavy.m4a')
  assert.equal(of('door closing softly'), 'door-close.m4a')
  assert.equal(of('light rain on pavement'), 'rain-street.m4a')
  assert.equal(of('a spaceship landing'), null)
})

// Keep my original voice

/** A voice made of tones: every word is a sound, everything between them is quiet. */
const tones = (spans: [number, number][], seconds: number): Samples => {
  const rate = 16_000
  const data = new Float32Array(seconds * rate)
  for (const [a, b] of spans) for (let i = Math.round(a * rate); i < b * rate; i++) data[i] = 0.4 * Math.sin((2 * Math.PI * 180 * i) / rate)
  return { rate, data }
}
const sounding = (v: Samples): [number, number][] => {
  const env = envelope(v)
  const out: [number, number][] = []
  env.forEach((x, k) => {
    if (x < -40) return
    const last = out[out.length - 1]
    if (last && k * HOP - last[1] < 0.025) last[1] = k * HOP
    else out.push([k * HOP, k * HOP])
  })
  return out
}

test('the original voice: silences go, a word that was cut never comes back, and every word knows its new time', () => {
  // "So [um] this is it. [3 s] It it works."
  const spans: [number, number][] = [[1, 1.3], [1.8, 2.3], [2.9, 3.2], [3.3, 3.5], [3.6, 4], [7, 7.3], [7.4, 7.7], [7.8, 8.4]]
  const words = ['So', 'um', 'this', 'is', 'it.', 'It', 'it', 'works.'].map((text, i): Word => ({ i, text, start: spans[i]![0], end: spans[i]![1] }))
  const r = cutOwn(tones(spans, 10), words, [[0, 0], [2, 4], [6, 7]], 'tight')
  assert.equal(r.words.map(w => w.text).join(' '), 'So this is it. it works.')
  const heard = sounding(r.voice)
  assert.equal(heard.length, 6)
  heard.forEach(([a, b], k) => (near(a, r.words[k]!.start, 0.03), near(b, r.words[k]!.end, 0.03)))
  const gaps = heard.slice(1).map(([a], k) => a - heard[k]![1])
  assert.ok(Math.max(...gaps) < PAUSES.tight[2] + 0.04, `a silence of ${Math.max(...gaps)} s stayed`)
  assert.ok(gaps[3]! > gaps[0]!, 'a full stop gets more air than the middle of a sentence')
  // 2.1 s of words, 0.8 s of short silences, and a moment before and after.
  near(r.voice.data.length / r.voice.rate, 3.7, 0.15)
})

test('a sound that nobody could name is kept whole: half a word is worse than one too many', () => {
  // Whisper thinks "you" begins in the middle of a word it didn't hear.
  const spans: [number, number][] = [[1, 1.4], [2.4, 2.9], [3, 3.5]]
  const words: Word[] = [{ i: 0, text: 'best', start: 1, end: 1.4 }, { i: 1, text: 'you', start: 2.7, end: 3.5 }]
  const heard = sounding(cutOwn(tones(spans, 5), words, [[0, 1]], 'tight').voice)
  assert.deepEqual(heard.map(([a, b]) => Math.round((b - a) * 10)), [4, 5, 5])
})

test('only what is clearly a stumble is taken out after the second hearing', () => {
  const heard = say('it was unappro- unappropriate um and visits with it the the end')
  const all = heard.map(w => w.i)
  assert.deepEqual(stumbles(heard, all).map(k => heard[k]!.text), ['unappro-', 'um', 'the'])
  const spans = heard.map(w => [w.start + 0.02, w.end - 0.02] as [number, number])
  const r = takeOut(tones(spans, 5), heard.filter(w => w.text !== 'um'), [{ start: heard[4]!.start, end: heard[5]!.start }])
  assert.equal(sounding(r.voice).length, heard.length - 1)
  near(r.words.at(-1)!.start, heard.at(-1)!.start - (heard[5]!.start - heard[4]!.start), 0.06)
})

test('a word that only the second hearing has is put where the first one has a gap', () => {
  const first: Word[] = [['the', 0, 0.3], ['best', 0.3, 0.7], ['you', 1.6, 2.1], ['can', 2.1, 2.5]].map(([text, start, end], i) => ({ i, text, start, end }) as Word)
  const second: Word[] = [['the', 0, 0.3], ['best', 0.3, 0.7], ['hack', 1.3, 1.8], ['you', 1.8, 2.1], ['can', 2.1, 2.5], ['now', 2.2, 2.4]].map(([text, start, end], i) => ({ i, text, start, end }) as Word)
  const all = addMissed(first, second, 'en')
  assert.deepEqual(all.map(w => w.text), ['the', 'best', 'hack', 'you', 'can'])
  assert.equal(all[3]!.start, 1.8)
})

test('what Claude says it keeps has to be what stands there', () => {
  const words = say('the best thing you can you can do is go over at my breakfast.')
  const pick = (keep: { from: number; to: number; text: string }[]) => checkPick({ pace: 'tight', keep }, words, 'en')
  const r = pick([{ from: 0, to: 2, text: 'The best thing' }, { from: 5, to: 13, text: 'you can do is avoid at my breakfast.' }])
  assert.deepEqual(r.keep, [[0, 2], [5, 13]])
  // One word less than what is heard: then the captions stay with what was heard.
  assert.equal(r.words.map(w => w.text).join(' '), 'The best thing you can you can do is go over at my breakfast.')
  assert.throws(() => pick([{ from: 0, to: 3, text: 'is go over at' }]), /you wrote/)
  assert.throws(() => pick([{ from: 0, to: 40, text: 'the' }]), /0 to 13/)
  assert.throws(() => pick([{ from: 0, to: 5, text: 'the best thing you can you' }, { from: 4, to: 8, text: 'can you can do is' }]), /two stretches/)
})

test('the finish measures where a voice is dull and where it booms', () => {
  const b = balance(tones([[0, 3]], 3))
  assert.equal(b.indexOf(Math.max(...b)), 1)
  assert.ok(b[1]! > -0.5 && b[5]! < -30)
})
