// Only the voice, without a film: edits and finishes a recording the way "Keep my original voice" does.
//   node dev/own.ts <voice file> <out folder>
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { listen } from '../src/pipeline/listen.ts'
import { keepOwnVoice } from '../src/pipeline/own-voice.ts'

const [, , voice, out] = process.argv
if (!voice || !out) {
  console.error('node dev/own.ts <voice file> <out folder>')
  process.exit(1)
}
const dir = resolve(out)
mkdirSync(dir, { recursive: true })
const t0 = Date.now()
const since = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`
const heard = await listen(dir, resolve(voice))
const own = await keepOwnVoice({ dir, recording: resolve(voice), heard, onStep: what => console.log(since(), what) })
console.log(own.heard.words.map(w => w.text).join(' '))
console.log(`${heard.seconds.toFixed(1)} s became ${own.heard.seconds.toFixed(1)} s, in ${since()}, Claude $${own.costUsd.toFixed(2)}`)
console.log(own.file)
