// Every picture of the video belongs to exactly one scene: no empty picture between two scenes, whatever their lengths.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sceneTimes } from '../src/pipeline/project.ts'

test('there is never an empty picture between two scenes', () => {
  for (let first = 20; first < 400; first++) for (const second of [31, 47, 142]) {
    const cuts = [0, first, first + second, first + second * 2].map(f => f / 30), scenes = cuts.slice(1).map((end, k) => sceneTimes({ start: cuts[k]!, end }))
    for (let f = 0; f < first + second * 2; f++) {
      const on = scenes.filter(s => f / 30 >= s.start && f / 30 < s.start + s.length)
      assert.ok(on.length >= 1, `picture ${f} is empty with cuts at ${cuts.map(c => c.toFixed(4)).join(', ')}`)
      assert.ok(on.at(-1) === scenes[cuts.findLastIndex(c => f / 30 >= c - 1e-9)], `picture ${f} shows the wrong scene`)
    }
  }
})
