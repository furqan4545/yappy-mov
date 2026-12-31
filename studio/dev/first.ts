// The prepared film of somebody's first video, without the phone and without a model:
//   node dev/first.ts make <voice file> <folder> [up to three photos or clips]      the finished film, and how long every step took
//   node dev/first.ts look <voice file> <folder> [photos or clips] -- <second> ...  only the stage: what is measured to be wrong, and these moments as
//                                                                                   pictures in <folder>/look. With "words" instead of seconds: every word.
//   node dev/first.ts sound <voice file> <folder>                                   only the sound: <folder>/sound.wav, with the voice, the music and the sounds alone
// Set YAPPERBOARD_HOME to a folder with a link to the speech model in models/, so that nothing of the real app is touched.
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { ffmpeg, probe } from '../src/exec.ts'
import { soundFirst, stageFirst } from '../src/pipeline/first.ts'
import { makeVideo, prepareOwn, type MakeInput } from '../src/pipeline/index.ts'
import { inPlainWords, tryFilm } from '../src/pipeline/stage/desk.ts'
import { stillness } from '../src/pipeline/stage/inspect.ts'
import { hyperframes } from '../src/pipeline/tools.ts'
import type { UploadFile, Video } from '../src/types.ts'

const [, , what, voice, folder, ...rest] = process.argv
if (!folder || !['make', 'look', 'sound'].includes(what!)) {
  console.error('node dev/first.ts make|look|sound <voice file> <folder> [photos or clips] [-- seconds]')
  process.exit(1)
}
const cut = rest.indexOf('--')
const [photos, at] = cut < 0 ? [rest, []] : [rest.slice(0, cut), rest.slice(cut + 1)]
const dir = resolve(folder)
const inDir = join(dir, 'in')
mkdirSync(inDir, { recursive: true })
cpSync(resolve(voice!), join(inDir, 'voice.m4a'))
const files: UploadFile[] = [{ name: 'voice.m4a', kind: 'voice', bytes: 1, received: true }]
photos.forEach((p, k) => {
  const name = `own-${k + 1}${extname(p).toLowerCase()}`
  cpSync(resolve(p), join(inDir, name))
  files.push({ name, kind: /mov|mp4|m4v/i.test(extname(p)) ? 'video' : 'image', bytes: 1, received: true })
})
const video: Video = { id: 'first-0001', createdAt: '', updatedAt: '', rev: 1, state: 'working', step: 'listening', percent: 0, message: '', styleChoice: 'explainer', aiVoice: false, first: true, seconds: (await probe(voice!)).duration, files }
const t0 = Date.now()
let last = ''
const o: MakeInput = {
  video, inDir, dir, stillsDir: join(dir, 'stills'), signal: new AbortController().signal,
  update: p => {
    const line = `${p.percent === undefined ? '' : `${Math.round(p.percent)}% `}${p.message ?? ''}${p.secondsLeft ? ` (~${p.secondsLeft} s left)` : ''}`.trim()
    if (line && line !== last && p.message) console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)} s  ${line}`)
    last = line || last
  },
}

if (what === 'make') {
  const made = await makeVideo(o)
  const { still, spans } = await stillness(made.file)
  console.log(`${made.file}\n${made.result.seconds.toFixed(1)} s, ${(made.result.bytes / 1e6).toFixed(1)} MB, made in ${(made.took / 1000).toFixed(1)} s, still ${(still * 100).toFixed(1)} % of the time${spans.map(s => `\nNothing moves from ${s.from.toFixed(1)} to ${s.to.toFixed(1)} s`).join('')}`)
  console.log((await import('node:fs')).readFileSync(join(dir, 'first.json'), 'utf8'))
} else {
  const s = await stageFirst({ ...o, voice: join(inDir, 'voice.m4a'), ownFiles: () => prepareOwn(o) })
  if (!s) throw new Error('That was not the story.')
  if (what === 'sound') {
    await soundFirst({ dir, words: s.words, seconds: s.seconds, voice: s.voice, out: join(dir, 'sound.wav') })
    process.exit(0)
  }
  console.log(`${s.seconds.toFixed(2)} s, ${Math.round(s.share * 100)} % of the story\n${s.words.map((w, k) => `${k}:${w.s}(${w.t.toFixed(2)}${w.quiet ? '?' : ''})`).join(' ')}`)
  const wrong = inPlainWords(await tryFilm(s.root))
  console.log(wrong.length ? wrong.map(w => `- ${w}`).join('\n') : 'Nothing wrong was measured.')
  const times = at[0] === 'words' ? s.words.map(w => w.t + 0.12) : at.map(Number)
  if (times.length) {
    const out = join(dir, 'look')
    rmSync(out, { recursive: true, force: true })
    await hyperframes(['snapshot', s.root, '--at', times.map(t => t.toFixed(3)).join(','), '--no-end', '--output', out])
    const shots = readdirSync(out).filter(f => /^frame-\d.*\.png$/.test(f)).sort()
    for (const [k, f] of shots.entries()) {
      const to = join(out, `${String(k).padStart(2, '0')}-${times[k]!.toFixed(2)}.jpg`)
      await ffmpeg(['-i', join(out, f), '-q:v', '3', to])
      if (existsSync(to)) rmSync(join(out, f))
    }
    for (const f of readdirSync(out)) if (!/^\d\d-.*\.jpg$/.test(f)) rmSync(join(out, f), { recursive: true })
    const all = readdirSync(out).filter(f => f.endsWith('.jpg')).sort()
    const cols = Math.min(7, all.length)
    if (all.length > 1) await ffmpeg([...all.flatMap(f => ['-i', join(out, f)]), '-filter_complex', `${all.map((_, k) => `[${k}]scale=300:-2[s${k}]`).join(';')};${all.map((_, k) => `[s${k}]`).join('')}xstack=inputs=${all.length}:layout=${all.map((_, k) => `${(k % cols) * 304}_${Math.floor(k / cols) * 538}`).join('|')}:fill=black[o]`, '-map', '[o]', '-frames:v', '1', '-q:v', '3', join(out, 'sheet.part.jpg')])
    if (all.length > 1) renameSync(join(out, 'sheet.part.jpg'), join(out, 'sheet.jpg'))
    console.log(out)
  }
}
process.exit(0)
