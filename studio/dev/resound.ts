// Makes only the sound of a finished film anew and puts it under the same pictures, so that two ways of doing it can be compared:
//   node dev/resound.ts <work folder of the film> <the finished video> <out.mp4> [model]
// Nothing is written into the film's own folders: everything new lies in <out.mp4>.sound, also the voice, the music and the sounds
// alone, and sound.json, which says what was used and why. Run it again and the sheet that is there is used; delete it for a new one.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ensureEar, stopEar } from '../src/ear.ts'
import { ffmpeg, probe } from '../src/exec.ts'
import { ownSongs } from '../src/music-folder.ts'
import { planCut } from '../src/pipeline/cut.ts'
import { SPEED, checkVideo, packSound } from '../src/pipeline/finish.ts'
import type { Heard } from '../src/pipeline/listen.ts'
import type { Plan } from '../src/pipeline/plan.ts'
import { FPS, timeScenes } from '../src/pipeline/project.ts'
import { designSound } from '../src/pipeline/sound/design.ts'
import { makeSound } from '../src/pipeline/sound/film.ts'
import type { Directed } from '../src/pipeline/stage/direct.ts'

const [, , work, video, out, model] = process.argv
if (!work || !video || !out) {
  console.error('node dev/resound.ts <work folder of the film> <the finished video> <out.mp4> [model]')
  process.exit(1)
}
const json = <T>(name: string): T | null => (existsSync(join(work, name)) ? (JSON.parse(readFileSync(join(work, name), 'utf8')) as T) : null)
const plan = json<Plan>('plan.json')!
const spoken = json<{ heard: Heard }>('spoken.json')
const heard = plan.spoken && spoken ? spoken.heard : json<Heard>('own.json')!
const heavy = ['sad', 'romantic', 'calm'].includes(plan.mood)
const cut = planCut(heard.words, plan.keep, !plan.spoken ? 1 : heavy ? 0.75 : 0.45)
const seconds = Math.round(cut.seconds * FPS) / FPS
const long = (await probe(video)).duration
if (Math.abs(long - seconds / SPEED) > 0.6) throw new Error(`The video is ${long.toFixed(1)} s long, and this work belongs to one of ${(seconds / SPEED).toFixed(1)} s.`)

const dir = resolve(`${out}.sound`)
mkdirSync(dir, { recursive: true })
const scenes = timeScenes(plan, cut)
const cues = json<Directed>('directed.json')?.report.cues ?? []
const took = async <T>(what: string, job: Promise<T>): Promise<T> => {
  const t0 = Date.now()
  const r = await job
  console.log(`${what}: ${((Date.now() - t0) / 1000).toFixed(1)} s`)
  return r
}
const ears = await took('The ear', ensureEar())
console.log(`makes sounds: ${ears.makes}, listens: ${ears.listens}${ears.problem ? `, ${ears.problem}` : ''}`)
const songs = await took('The music folder', ownSongs())
console.log(`${songs.length} songs of their own`)
const designed = await took('The sheet', designSound({ dir, plan, scenes, words: cut.words, cues, seconds, songs, makes: ears.makes, model }))
const made = await took('Making, mixing, listening', makeSound({ dir, plan, scenes, words: cut.words, cues, designed, songs, voice: resolve(work, 'fast.wav'), seconds, out: join(dir, 'sound.wav'), keep: true }))
stopEar()

const sound = await packSound(join(dir, 'sound.wav'))
await ffmpeg(['-i', video, '-i', sound, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-shortest', '-movflags', '+faststart', resolve(out)])
await checkVideo(resolve(out), seconds / SPEED)
const sheet = JSON.parse(readFileSync(join(dir, 'sound.json'), 'utf8')) as { used: { heardAt: number; id: string; says: string; role: string; why: string }[]; changed: { at: number; what: string }[]; out: { at: number; why: string }[]; music: { title: string; from: number } | null; sheet: { music: { words: string } } }
const list = [
  made.line,
  `Music: ${sheet.sheet.music.words}`,
  ...sheet.used.map(u => `${u.heardAt.toFixed(1).padStart(6)} s  ${u.id.padEnd(24)} ${u.role.padEnd(7)} ${u.why}`),
  ...sheet.out.map(x => `Left out before: ${x.why}`),
  ...sheet.changed.map(x => `Changed at ${x.at} s: ${x.what}`),
]
writeFileSync(join(dir, 'list.txt'), list.join('\n'))
console.log(`\n${list.join('\n')}\n\n${resolve(out)}`)
