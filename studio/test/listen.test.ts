// Cutting on the right moment is what the whole edit stands on: these voices report when every word really starts.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { captionChunks } from '../src/pipeline/captions.ts'
import { mostlyNoise, parseWhisper, placeWords, readWhisper, type Anchored } from '../src/pipeline/listen.ts'

const file = (name: string) => new URL(`./fixtures/${name}`, import.meta.url)
const heard = JSON.parse(readFileSync(file('listen.json'), 'utf8')) as Record<string, { level: string; anchors: Anchored[]; truth?: [string, number][] }>
const place = (name: string) => {
  const env = Float32Array.from(new Int8Array(Buffer.from(heard[name]!.level, 'base64')))
  return { env, words: placeWords(heard[name]!.anchors, env, env.length / 100) }
}
const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

test('every word starts when it is really said', () => {
  let checked = 0
  for (const name of ['daniel', 'karen']) {
    const { words } = place(name)
    const truth = heard[name]!.truth!
    let j = 0
    for (const w of words) {
      const k = truth.findIndex((t, n) => n >= j && n < j + 4 && bare(t[0]) === bare(w.text))
      if (k < 0) continue
      j = k + 1
      checked++
      assert.ok(Math.abs(w.start - truth[k]![1]) < 0.15, `${name}: "${w.text}" at ${w.start.toFixed(2)}, really ${truth[k]![1]}`)
    }
    for (let k = 1; k < words.length; k++) assert.ok(words[k]!.start >= words[k - 1]!.end - 1e-9, 'words overlap')
  }
  assert.ok(checked > 50, String(checked))
})

test('the tap on the button and the thinking after it are not part of the first word', () => {
  const first = place('tap').words[0]!
  assert.ok(first.start > 5.8 && first.end - first.start < 1, `${first.start} to ${first.end}`)
})

test('a fan or a song is not a recording of somebody talking', () => {
  for (const name of ['noise', 'music']) assert.equal(mostlyNoise(place(name).words, place(name).env), true, name)
  for (const name of ['daniel', 'karen', 'tap', 'english']) assert.equal(mostlyNoise(place(name).words, place(name).env), false, name)
})

test('Japanese comes back as words, with every letter whole, and captions without spaces', () => {
  const words = parseWhisper(readWhisper(readFileSync(file('japanese.json'))))
  assert.ok(words.length > 20, String(words.length))
  assert.deepEqual(words.slice(0, 5).map(w => w.text), ['今日は、', 'ジム', 'に', '行き', 'ました。'])
  assert.ok(!words.some(w => w.text.includes('\uFFFD')))
  for (let k = 1; k < words.length; k++) assert.ok(words[k]!.first >= words[k - 1]!.first)
  const chunks = captionChunks(words.map((w, i) => ({ i, src: i, text: w.text, start: w.first, end: w.last })), { language: 'ja', upper: true, end: 30 })
  assert.ok(chunks.length > 2 && chunks.every(c => c.lines.length <= 3))
})

test('sentences end at the marks of other languages too', () => {
  const say = (text: string) => text.split(' ').map((t, i) => ({ i, src: i, text: t, start: i * 0.4, end: i * 0.4 + 0.38 }))
  assert.equal(captionChunks(say('میں گھر گیا۔ باہر بارش ہے۔'), { language: 'ur', upper: true, end: 9 }).length, 2)
  assert.equal(captionChunks(say('आज मैं गया। बारिश हो रही।'), { language: 'hi', upper: true, end: 9 }).length, 2)
})
