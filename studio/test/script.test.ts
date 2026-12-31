import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkSpoken, checkWants, openAddress, type RawSpoken } from '../src/pipeline/plan.ts'
import { countScenes, scriptWords, spokenParts, timeScript } from '../src/pipeline/script.ts'
import type { Word } from '../src/types.ts'

const heard = (text: string, gap = 0.3): Word[] => text.split(' ').map((w, i) => ({ i, text: w, start: i * gap, end: i * gap + gap * 0.8 }))

test('every word of the script gets the time it was heard at, in the script’s own spelling', () => {
  const script = scriptWords('Shopify gives it away for twenty dollars, on purpose.')
  const w = timeScript(script, heard('Shop-ify gives it away for $20 on purpose'), 3)
  assert.equal(w.length, script.length)
  assert.equal(w.map(x => x.text).join(' '), script.join(' '))
  assert.equal(w[0]!.start, 0)
  assert.equal(w[8]!.start.toFixed(2), '2.10')
  for (let k = 1; k < w.length; k++) assert.ok(w[k]!.start >= w[k - 1]!.start, `${w[k]!.text} comes after ${w[k - 1]!.text}`)
  for (const x of w) assert.ok(x.end > x.start, x.text)
})

test('words that were never heard, at the start, in the middle and at the end, still get a place', () => {
  const w = timeScript(['So', 'this', 'is', 'really', 'very', 'good', 'now'], heard('this is good'), 2)
  assert.equal(w.length, 7)
  for (let k = 1; k < w.length; k++) assert.ok(w[k]!.start >= w[k - 1]!.start)
})

test('the script is spoken in parts that hold whole scenes and all of its words', () => {
  const scenes = Array.from({ length: 12 }, (_, k) => ({ say: `This is sentence number ${k} and it has ten words.` }))
  const parts = spokenParts(scenes)
  assert.equal(parts.join(' '), scenes.map(s => s.say).join(' '))
  for (const p of parts) assert.ok(scriptWords(p).length >= 10 && scriptWords(p).length <= 50, p)
})

test('a lonely sign belongs to the word before it', () => {
  assert.deepEqual(scriptWords('Salt & pepper – done'), ['Salt &', 'pepper –', 'done'])
  assert.deepEqual(countScenes([{ say: 'one two' }, { say: 'three' }]).map(s => [s.from, s.to]), [[0, 1], [2, 2]])
})

test('only addresses on the open internet are ever opened', () => {
  for (const u of ['http://localhost:3000', 'http://192.168.1.1/', 'http://10.0.0.2', 'file:///etc/passwd', 'http://router.local', 'https://user:pw@example.com', 'https://example.com:8080', 'http://[::1]/', 'javascript:alert(1)', 'http://2130706433/']) assert.equal(openAddress(u), null, u)
  assert.equal(openAddress('shopify.com/tools'), 'https://shopify.com/tools')
})

const raw = (o: Partial<RawSpoken> = {}): RawSpoken => ({
  title: 'Free names', kind: 'explainer', mood: 'happy', moodWhy: 'You sounded sure.', style: '3d', tone: 'confident',
  wants: [
    { id: 'Shopify Tool', kind: 'page', what: 'Shopify name tool', url: 'https://www.shopify.com/tools/business-name-generator', steps: [{ type: 'homemade cookies' }, {}, { press: 'Generate' }], show: ['Generate'] },
    { id: 'shopify-tool', kind: 'logo', what: 'twice the same name' },
    { id: 'home', kind: 'page', what: 'my router', url: 'http://192.168.0.1', steps: [], show: [] },
  ],
  scenes: [
    { say: '[shouting] Shopify gives names away.', picture: 'The page', search: [], own: null, sound: null, real: ['Shopify Tool', 'nothing'] },
    { say: 'Here is why.', picture: 'The page again', search: [], own: null, sound: null, real: ['shopify-tool'] },
  ],
  look: { ground: '#ffffff', ink: '#111111', accent: '#95bf47', second: '#5e8e3e', note: '' }, music: { feel: 'light', energy: 'mid', liftAt: 2 }, ...o,
})

test('something that is explained is shown with real things, and nothing in the answer is trusted', () => {
  const p = checkSpoken(raw(), 'auto', [])
  assert.equal(p.style, 'real')
  assert.deepEqual(p.wants.map(w => [w.id, w.url]), [['shopify-tool', 'https://www.shopify.com/tools/business-name-generator'], ['home', null]])
  assert.deepEqual(p.wants[0]!.steps, [{ type: 'homemade cookies' }, { press: 'Generate' }])
  assert.deepEqual(p.scenes.map(s => [s.say, s.from, s.to, s.real]), [['Shopify gives names away.', 0, 3, ['shopify-tool']], ['Here is why.', 4, 6, ['shopify-tool']]])
  assert.equal(p.music.liftAt, 4)
  assert.equal(checkSpoken(raw({ kind: 'feeling' }), 'auto', []).style, '3d')
  // Drawn films show them too, in their own look: see real-everywhere.test.ts.
  assert.deepEqual(checkSpoken(raw(), 'sketch', []).wants, p.wants)
  assert.equal(checkWants(undefined).length, 0)
})
