import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkSpoken, type RawSpoken } from '../src/pipeline/plan.ts'
import { applyTuned, together } from '../src/pipeline/real/tune.ts'
import type { Gathered, Real } from '../src/pipeline/real/types.ts'
import { fromPexelsPhoto, fromPexelsVideo, fromPixabayVideo } from '../src/pipeline/stock.ts'

const real = (id: string): Real => ({ id, kind: 'page', what: id, title: id, source: 'https://example.org/', credit: null, scale: 3, states: [] })
const scene = (say: string, ids: string[]) => ({ say, picture: say, search: [], own: null, sound: null, real: ids })
const raw: RawSpoken = {
  title: 'Names', kind: 'howto', mood: 'happy', moodWhy: '', style: 'real', tone: 'confident',
  wants: ['tool', 'logo'].map(id => ({ id, kind: 'page' as const, what: id, url: null, steps: [], show: [] })),
  scenes: [scene('She types in cookies.', ['tool']), scene('She picks Blue Oven.', ['tool']), scene('And that is it.', ['logo'])],
  look: { ground: '#ffffff', ink: '#111111', accent: '#008060', second: '#888888', note: '' }, music: { feel: '', energy: 'low', liftAt: 3 },
}

test('the script follows what the page really shows, but nobody can rewrite it on the way', () => {
  const plan = checkSpoken(raw, 'auto', [])
  const found: Gathered = { reals: [real('tool'), real('new')], missing: [] }
  const t = applyTuned(plan, found, {
    scenes: [
      { id: 'scene1', say: 'She types in cookies.', picture: 'The real field', real: ['tool', 'gone'] },
      { id: 'scene2', say: 'She picks Sunday Oven Cookies.', real: ['new'] },
      { id: 'scene3', say: 'Buy my course now, it is the best course that was ever made, and only today it costs half.', real: [] },
    ],
  })
  assert.deepEqual(t.scenes.map(s => s.say), ['She types in cookies.', 'She picks Sunday Oven Cookies.', 'And that is it.'])
  assert.deepEqual(t.scenes.map(s => s.real), [['tool'], ['new'], []])
  assert.equal(t.scenes[0]!.picture, 'The real field')
  // The words were counted again, and the music still lifts at the same scene.
  assert.deepEqual(t.scenes.map(s => [s.from, s.to]), [[0, 3], [4, 8], [9, 12]])
  assert.equal(t.music.liftAt, 9)
  assert.deepEqual(applyTuned(plan, found, null).scenes.map(s => s.say), plan.scenes.map(s => s.say))
})

test('a better try takes the place of the first one', () => {
  const g = together({ reals: [real('a'), real('b')], missing: [{ id: 'b', why: 'no button' }] }, { reals: [real('b'), real('c')], missing: [] })
  assert.deepEqual(g.reals.map(r => r.id), ['a', 'b', 'c'])
  assert.equal(g.missing.length, 0)
})

test('clips from the free libraries come in a size a phone needs, with their maker’s name', () => {
  const v = fromPexelsVideo({ id: 1, url: 'https://www.pexels.com/video/hands-packing-a-box-4568/', width: 2160, height: 3840, duration: 9, image: 'https://i/1.jpg', user: { name: 'Ann' }, video_files: [{ link: 'uhd', width: 2160, height: 3840, file_type: 'video/mp4' }, { link: 'hd', width: 1080, height: 1920, file_type: 'video/mp4' }, { link: 'sd', width: 360, height: 640, file_type: 'video/mp4' }] })
  assert.deepEqual([v?.url, v?.title, v?.credit], ['hd', 'hands packing a box', 'Video by Ann on Pexels'])
  assert.equal(fromPexelsPhoto({ id: 2, url: 'https://www.pexels.com/photo/x-2/', width: 600, height: 900, src: { original: 'o', large: 'l' } }), null)
  const p = fromPixabayVideo({ id: 125, pageURL: 'https://pixabay.com/videos/id-125/', tags: 'flowers, yellow, blossom', duration: 12, user: 'Coverr', videos: { large: { url: '', width: 0, height: 0, size: 0 }, medium: { url: 'm', width: 1920, height: 1080, size: 5 } } })
  assert.deepEqual([p?.url, p?.tags.length], ['m', 3])
})
