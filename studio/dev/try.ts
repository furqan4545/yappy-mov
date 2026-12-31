// Makes a video from a sound file, without the phone or the server:
//   node dev/try.ts <voice file> <out folder> [style] [model]
// With YAPPERBOARD_OWN=1 the original voice stays, as with the switch on the phone.
// With YAPPERBOARD_MOST=60 only the best 60 seconds stay.
// With YAPPERBOARD_BROLL=<folder> Claude may also pick from the pictures and clips in there.
// Run it again on the same folder and it goes on from the last finished step. Use a new folder to start over.
import { copyFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { stopEar } from '../src/ear.ts'
import { probe } from '../src/exec.ts'
import { makeVideo } from '../src/pipeline/index.ts'
import type { StyleChoice, Video } from '../src/types.ts'

const [, , voice, out, style = 'auto', model] = process.argv
if (!voice || !out) {
  console.error('node dev/try.ts <voice file> <out folder> [auto|explainer|cartoon|sketch|clips|3d] [model]')
  process.exit(1)
}
const dir = resolve(out)
const inDir = join(dir, 'in')
mkdirSync(inDir, { recursive: true })
copyFileSync(voice, join(inDir, 'voice.m4a'))
const video: Video = {
  id: 'try-0001',
  createdAt: '',
  updatedAt: '',
  rev: 1,
  state: 'working',
  step: 'listening',
  percent: 0,
  message: '',
  styleChoice: style as StyleChoice,
  ...(process.env.YAPPERBOARD_OWN ? { aiVoice: false } : {}),
  ...(process.env.YAPPERBOARD_BROLL ? { broll: true } : {}),
  ...(process.env.YAPPERBOARD_MOST ? { most: Number(process.env.YAPPERBOARD_MOST) } : {}),
  seconds: (await probe(voice)).duration,
  files: [{ name: 'voice.m4a', kind: 'voice', bytes: 1, received: true }],
}
const t0 = Date.now()
let last = ''
const made = await makeVideo({
  video,
  inDir,
  dir,
  stillsDir: join(dir, 'stills'),
  model,
  signal: new AbortController().signal,
  update: p => {
    const line = `${p.percent === undefined ? '' : `${Math.round(p.percent)}% `}${p.message ?? ''}${p.secondsLeft ? ` (~${p.secondsLeft}s left)` : ''}`.trim()
    if (line && line !== last) console.log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s  ${line}`)
    if (line) last = line
  },
})
console.log(`\n${made.file}\n${made.result.seconds.toFixed(1)} s of video, ${(made.result.bytes / 1e6).toFixed(1)} MB, made in ${Math.round(made.took / 1000)} s, Claude cost $${made.costUsd.toFixed(2)}`)
// Otherwise it waits a few minutes for more work, and so does this.
stopEar()
if (made.result.credits.length) console.log(made.result.credits.join('\n'))
