// A stage film by hand, from any Claude chat or the terminal: the same steps, checks and sounds as for a voice note from the phone.
//   node dev/stage.ts new <folder> <voice file> [#ground]     words and their times out of a recording or a finished voice
//   node dev/stage.ts get <folder> <wants.json>               real pages, logos and faces from the internet (see wantSchema in plan.ts)
//   node dev/stage.ts icons <ask> [<ask> ...]                 names of 3D icons
//   node dev/stage.ts build <folder>                          puts acts/act1.js, act2.js ... and acts/lines.txt together, and checks them
//   node dev/stage.ts look <folder> <out.jpg> <second> ...    up to 16 moments side by side
//   node dev/stage.ts render <folder> <out.mp4> [mood]        the finished film with music and sounds that Claude chooses, 1.15 times faster (YAPPERBOARD_SPEED=1 for the pace it was spoken at)
// The first line of an act says when it plays: // 11.3 to 24.9
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { ensureEar, stopEar } from '../src/ear.ts'
import { readWav } from '../src/pipeline/audio.ts'
import { planCut, renderCut, type Cut } from '../src/pipeline/cut.ts'
import { SPEED, checkVideo, fasterVoice, renderVideo } from '../src/pipeline/finish.ts'
import { listen } from '../src/pipeline/listen.ts'
import { checkWants, type Plan } from '../src/pipeline/plan.ts'
import { FPS, type TimedScene } from '../src/pipeline/project.ts'
import { gatherReal } from '../src/pipeline/real/find.ts'
import { pageRows, readReals, realRow } from '../src/pipeline/real/see.ts'
import { together } from '../src/pipeline/real/tune.ts'
import { inPlainWords, moments, tryFilm } from '../src/pipeline/stage/desk.ts'
import { fetchIcons, linesProblem, readBook, saveAct, saveLines, saveReals, stageOf, writeFilm } from '../src/pipeline/stage/film.ts'
import { searchIcons } from '../src/pipeline/stage/icons.ts'
import { designSound } from '../src/pipeline/sound/design.ts'
import { makeSound } from '../src/pipeline/sound/film.ts'
import { stillness } from '../src/pipeline/stage/inspect.ts'
import type { Mood } from '../src/types.ts'

const [, , what = '', folder = '', ...more] = process.argv
const dir = resolve(folder)
const root = join(dir, 'video')
const real = join(dir, 'real.json')
const json = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8')) as T

async function build(): Promise<boolean> {
  const { seconds } = stageOf(root)
  const acts = join(root, 'acts')
  for (const f of readdirSync(acts).filter(f => /^act\d+\.js$/.test(f)).sort((a, b) => parseInt(a.slice(3)) - parseInt(b.slice(3)))) {
    const js = readFileSync(join(acts, f), 'utf8')
    const when = /^\/\/\s*([\d.]+)\s*(?:to|-)\s*([\d.]+)/.exec(js)
    if (!when) throw new Error(`${f}: the first line has to say when it plays, for example "// 11.3 to 24.9".`)
    saveAct(root, { n: parseInt(f.slice(3)), from: Number(when[1]), to: Math.min(seconds, Number(when[2])) }, js)
  }
  const lines = existsSync(join(acts, 'lines.txt')) ? readFileSync(join(acts, 'lines.txt'), 'utf8').split('\n').map(l => l.trim()).filter(Boolean) : []
  const wrong = lines.length ? linesProblem(lines, json<Cut>(join(dir, 'cut.json')).words) : 'acts/lines.txt is missing: the words on screen, a few a line, strong ones between *stars*.'
  if (!wrong) saveLines(root, lines)
  await fetchIcons(root)
  const report = await tryFilm(root)
  const all = [...(wrong ? [wrong] : []), ...inPlainWords(report)]
  console.log(all.length ? all.map(l => `- ${l}`).join('\n') : `Nothing wrong. ${report.cues.length} moments that could be heard.`)
  writeFileSync(join(dir, 'cues.json'), JSON.stringify(report.cues))
  return !report.error
}

switch (what) {
  case 'new': {
    const [voice, ground = '#14804f'] = more
    if (!voice) throw new Error('Which voice file?')
    mkdirSync(dir, { recursive: true })
    const heard = await listen(dir, resolve(voice))
    const cut = planCut(heard.words, [[0, heard.words.length - 1]], 0.45)
    renderCut(readWav(join(dir, 'voice.wav')), cut, join(dir, 'cut.wav'))
    writeFileSync(join(dir, 'cut.json'), JSON.stringify(cut))
    writeFilm({ dir, plan: { look: { ground } } as Plan, cut, language: heard.language, reals: readReals(real).reals })
    console.log(`${(Math.round(cut.seconds * FPS) / FPS).toFixed(2)} s\n${cut.words.map(w => `${w.text}(${w.start.toFixed(2)})`).join(' ')}`)
    break
  }
  case 'get': {
    const got = await gatherReal({ root, wants: checkWants(json(resolve(more[0]!))), signal: AbortSignal.timeout(300_000), language: 'en' })
    const all = together(readReals(real), got)
    writeFileSync(real, JSON.stringify(all, null, 1))
    saveReals(root, all.reals)
    console.log([...got.reals.map(r => (r.kind === 'page' || r.kind === 'google' ? `${realRow(r)}\n${pageRows(r, 60)}` : realRow(r))), ...got.missing.map(m => `Not found: ${m.id}: ${m.why}`)].join('\n\n'))
    break
  }
  case 'icons':
    for (const ask of [folder, ...more]) console.log(`${ask}: ${searchIcons(ask, 8).map(i => i.name).join(', ') || 'nothing'}`)
    break
  case 'build':
    if (!(await build())) process.exitCode = 1
    break
  case 'look': {
    const [out, ...at] = more
    writeFileSync(resolve(out!), Buffer.from((await moments(root, at.slice(0, 16).map(Number), undefined, at.length <= 6 ? 420 : 300)).base64, 'base64'))
    break
  }
  case 'render': {
    const [out, mood = 'happy'] = more
    if (!(await build())) process.exit(1)
    const { seconds } = stageOf(root)
    const cut = json<Cut>(join(dir, 'cut.json'))
    const sound = join(dir, 'sound.wav')
    const voice = join(dir, 'fast.wav')
    await fasterVoice(join(dir, 'cut.wav'), voice)
    // Every act counts as a scene. What is seen in it only the marks tell: B.hear(at, "in words").
    const scenes = readBook(root).acts.map((a): TimedScene => {
      const words = cut.words.filter(w => w.start >= a.from && w.start < a.to)
      return { id: `act${a.n}`, from: words[0]?.src ?? 0, to: words[words.length - 1]?.src ?? 0, picture: '', search: [], own: null, sound: null, real: [], say: '', start: a.from, end: a.to, words }
    })
    const plan = { title: basename(dir), kind: 'explainer', mood: mood as Mood, music: { feel: '', energy: 'mid', liftAt: null }, scenes } as unknown as Plan
    const o = { dir, plan, scenes, words: cut.words, cues: json<{ at: number; what: string }[]>(join(dir, 'cues.json')), seconds }
    const designed = await designSound({ ...o, makes: (await ensureEar()).makes })
    await makeSound({ ...o, designed, voice, out: sound })
    stopEar()
    await renderVideo({ root, sound, seconds, out: resolve(out!) })
    const [made, { still, spans }] = await Promise.all([checkVideo(resolve(out!), seconds / SPEED), stillness(resolve(out!))])
    console.log(`${made.seconds.toFixed(1)} s, ${(made.bytes / 1e6).toFixed(1)} MB, still ${(still * 100).toFixed(1)} % of the time (the approved film: 1.6 %)${spans.map(s => `\nNothing moves from ${s.from.toFixed(1)} to ${s.to.toFixed(1)} s`).join('')}`)
    break
  }
  default:
    console.log(readFileSync(import.meta.filename, 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n'))
}
