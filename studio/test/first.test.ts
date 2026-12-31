// The prepared film of somebody's first video: that the story is found in what was heard, whatever went wrong while it was read, and that the
// film for it is put together without a model and without the internet. The renderer is a stand-in that paints one coloured picture after the other.
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'

const home = mkdtempSync(join(tmpdir(), 'yap-first-'))
process.env.YAPPERBOARD_HOME = home
process.env.YAPPERBOARD_OFFLINE = '1'
after(() => rmSync(home, { recursive: true, force: true }))
const { KIT_DIR } = await import('../src/config.ts')
const { ffmpeg, which } = await import('../src/exec.ts')
const { signature } = await import('../src/auth.ts')
const { ENOUGH, FIRST_WORDS, breathe, clipTimes, inOrder, lineUp, makeFirst, makeMusic, musicCurve, pickStory, preparedFilm, stageFirst, threeOf, timeStory, waitForParts, when } = await import('../src/pipeline/first.ts')
const { readWav } = await import('../src/pipeline/audio.ts')
const { writeWav, planCut } = await import('../src/pipeline/cut.ts')
const { cutOwn } = await import('../src/pipeline/own-cut.ts')
const { openChrome } = await import('../src/pipeline/real/chrome.ts')
const { inspectFilm } = await import('../src/pipeline/stage/inspect.ts')
const { searchIcons } = await import('../src/pipeline/stage/icons.ts')
const { forbidden } = await import('../src/pipeline/tools.ts')
const { Runner } = await import('../src/runner.ts')
const { makeServer } = await import('../src/server.ts')
const { Store } = await import('../src/store.ts')
import type { Heard } from '../src/pipeline/listen.ts'
import type { OwnFile } from '../src/pipeline/plan.ts'
import type { FirstInput } from '../src/pipeline/first.ts'
import type { Setup } from '../src/setup.ts'
import type { Video, Word } from '../src/types.ts'

const film = preparedFilm()
const { story } = film
const TEXT = story.join(' ')
const RATE = 48_000
/** Words one after the other, a pause after every full stop. */
function spoken(text: string, each = 0.24): Word[] {
  let t = 0.3
  return text.split(' ').map((w, i) => {
    const word = { i, text: w, start: t, end: t + each }
    t += each + (/[.,]$/.test(w) ? 0.4 : 0.03)
    return word
  })
}
/** The story, one sentence after the other, with one of them left out. */
const sentences = TEXT.split(/(?<=\.) /)
const without = (k: number) => sentences.filter((_, n) => n !== k).join(' ')
/** The film's words for what was heard, with the moments the picture and the music need. */
const timed = (text: string, each?: number) => {
  const words = spoken(text, each)
  const cut = planCut(words, [[0, words.length - 1]], 1)
  const times = timeStory(story, cut.words)
  breathe(cut, times)
  return { cut, times }
}
/** What stays of what was heard, as text. */
const kept = (text: string) => {
  const words = spoken(text)
  const p = pickStory(story, words)
  return { ...p, says: p.keep.flatMap(([a, b]) => p.words.slice(a, b + 1)).map(w => w.text).join(' ') }
}

// ---------------------------------------------------------------- the words

test('the story is the same on the phone and here', async () => {
  const phone = join(import.meta.dirname, '..', '..', 'app', 'src', 'lib', 'story.ts')
  if (existsSync(phone)) assert.equal(TEXT, ((await import(phone)) as { STORY: string }).STORY)
  assert.equal(story.length, 41)
})

test('read as it stands, all of it is found', () => {
  const { share, places } = lineUp(story, story)
  assert.equal(share, 1)
  assert.deepEqual(places, story.map((_, k) => [k]))
  assert.equal(kept(TEXT).says, TEXT)
})

test('what Whisper gets wrong keeps its place, and the story stands on the screen', () => {
  const heard = 'right now I am just talking to my phone no camera no edit in but watch what happens to my works they turn in to pictures they find there own music they even right themselves on the screen and all I did was talk'
  const { share, places } = lineUp(story, heard.split(' '))
  assert.ok(share > 0.9, String(share))
  assert.ok(places.every(p => p))
  const times = timeStory(story, spoken(heard).map(w => w))
  assert.deepEqual(times.map(w => w.s), story)
  assert.ok(times.every(w => !w.quiet))
})

test('a stumble goes, and of a sentence that is said twice the last time stays', () => {
  const p = kept('Um, right now, I’m just uh talking to my phone. No camera. No editing. But watch what hap- But watch what happens to my words. They turn into pictures. They turn into pictures. They find their own music. They even write themselves on the screen. And all I did was talk. Okay, stop.')
  assert.equal(p.says.toLowerCase(), TEXT.toLowerCase())
  // The second time of both, in one piece.
  const said = p.words.map(w => w.text.toLowerCase())
  const second = said.lastIndexOf('pictures.')
  assert.ok(p.keep.some(([a, b]) => a <= second - 3 && b >= second))
  assert.ok(!p.keep.some(([a, b]) => said.slice(a, b + 1).some(w => /^(um,|uh|hap-|okay,)$/.test(w))))
})

test('whoever begins the whole story again is heard from there', () => {
  const p = kept(`Right now, I’m just talking to, sorry, once more. ${TEXT}`)
  assert.equal(p.says, TEXT)
  assert.equal(p.keep.length, 1)
})

test('words that were left out have a time, but are not shown', () => {
  const times = timeStory(story, spoken('Right now, I’m just talking to my phone. No camera. But watch what happens to my words. They turn into pictures. They find their music. They write themselves on the screen. And all I did was talk.'))
  assert.deepEqual(times.filter(w => w.quiet).map(w => w.s), ['No', 'editing.', 'own', 'even'])
  for (let k = 1; k < times.length; k++) assert.ok(times[k]!.t > times[k - 1]!.t, `${times[k]!.s} comes before ${times[k - 1]!.s}`)
})

test('whoever skips a whole sentence keeps the others in one piece', () => {
  let first = 0
  for (const [k, gone] of sentences.entries()) {
    const last = first + gone.split(' ').length - 1
    const { times } = timed(without(k))
    // Three sentences begin with "They", and two with "No": it is always the skipped one that is missing.
    assert.deepEqual(times.flatMap((w, n) => (w.quiet ? [n] : [])), Array.from({ length: last - first + 1 }, (_, n) => first + n), gone)
    // The voice never stops in the middle of what somebody did say.
    times.forEach((w, n) => {
      const next = times[n + 1]
      if (!w.quiet && next && !next.quiet && !w.s.endsWith('.')) assert.ok(next.t - w.e < 0.42, `${(next.t - w.e).toFixed(2)} s after "${w.s}" without "${gone}"`)
      if (next) assert.ok(next.t > w.t, `${next.s} comes before ${w.s} without "${gone}"`)
    })
    first = last + 1
  }
})

test('something else is not the story', () => {
  const other = 'So today I want to talk about my dog. He is just the best. Every morning we go to the park and all he does is run, and I look at my phone and talk to my mother. No kidding. They all know him there, and my words are not enough to say what happens when he sees a bird.'
  assert.ok(lineUp(story, other.split(' ')).share < ENOUGH / 2)
  assert.ok(lineUp(story, []).share === 0)
  // Half of it is too little, most of it is enough.
  assert.ok(lineUp(story, story.slice(0, 18)).share < ENOUGH)
  assert.ok(lineUp(story, story.slice(0, 29)).share >= ENOUGH)
})

// ---------------------------------------------------------------- the times

test('picture and music get their moment, and voice and words stay together', () => {
  const words = spoken(TEXT)
  const cut = planCut(words, [[0, 40]], 1)
  const times = timeStory(story, cut.words)
  const before = { times: times.map(w => ({ ...w })), seconds: cut.seconds, pieces: cut.pieces.map(p => ({ ...p })) }
  breathe(cut, times)
  for (const [k, silence] of [[22, 0.75], [27, 0.8]] as const) assert.ok(times[k + 1]!.t - times[k]!.e >= silence - 0.01)
  assert.equal(times[22]!.t, before.times[22]!.t)
  const more = times[40]!.t - before.times[40]!.t
  assert.ok(more > 0.4 && Math.abs(cut.seconds - before.seconds - more) < 0.01)
  // Every word still lies on the same sound of the recording.
  const source = (pieces: typeof cut.pieces, t: number) => { const p = pieces.findLast(x => x.at <= t + 1e-6)!; return p.from + t - p.at }
  times.forEach((w, k) => assert.ok(Math.abs(source(cut.pieces, w.t + 0.01) - source(before.pieces, before.times[k]!.t + 0.01)) < 0.01, w.s))
})

test('the drums come in with the word, however fast somebody reads', async () => {
  if (!which('ffmpeg')) return
  for (const each of [0.16, 0.5]) {
    const cut = planCut(spoken(TEXT, each), [[0, 40]], 1)
    const times = timeStory(story, cut.words)
    const dir = mkdtempSync(join(home, 'music-'))
    const m = await makeMusic({ dir, words: times, seconds: cut.seconds })
    // Above 5000 Hz there is nothing before the drums.
    const high = join(dir, 'high.wav')
    await ffmpeg(['-i', m.file, '-af', 'highpass=f=6000:p=2,highpass=f=6000:p=2', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', high])
    const { data } = readWav(high)
    const first = data.findIndex(v => Math.abs(v) > 0.004)
    assert.ok(Math.abs(first / 16000 - times[27]!.t / 1.15) < 0.12, `${(first / 16000).toFixed(2)} s instead of ${(times[27]!.t / 1.15).toFixed(2)} s`)
    const curve = musicCurve(times, cut.seconds)
    for (let k = 1; k < curve.length; k++) assert.ok(curve[k]!.at >= curve[k - 1]!.at - 0.02)
  }
})

test('where nobody speaks, the music carries the moment, and it steps back for the next word', () => {
  for (const [each, text] of [[0.24, TEXT], [0.16, TEXT], [0.5, TEXT], [0.24, without(4)], [0.24, without(5)], [0.24, without(6)]] as const) {
    const { cut, times } = timed(text, each)
    const curve = musicCurve(times, cut.seconds)
    for (let k = 1; k < curve.length; k++) assert.ok(curve[k]!.at >= curve[k - 1]!.at)
    const at = (t: number) => { const k = Math.max(1, curve.findIndex(p => p.at > t)); const [p, q] = [curve[k - 1]!, curve[k]!]; return p.db + ((q.db - p.db) * (t - p.at)) / Math.max(1e-6, q.at - p.at) }
    // After "pictures" and after "music": at least 6 dB more than under the words around it.
    for (const [k, before] of [[22, 21], [27, 27]] as const) {
      const middle = (times[k]!.e + times[k + 1]!.t) / 2 / 1.15
      assert.ok(at(middle) >= at(times[before]!.t / 1.15 + 0.03) + 6, `${times[k]!.s} at ${each}`)
      assert.ok(at(times[k + 1]!.t / 1.15) <= at(middle) - 6, `after ${times[k]!.s} at ${each}`)
    }
  }
})

test('their own pictures: one is seen three times, of two the first comes back', () => {
  assert.deepEqual(threeOf([], [1, 2, 3]), [1, 2, 3])
  assert.deepEqual(threeOf([7], [1, 2, 3]), [7, 7, 7])
  assert.deepEqual(threeOf([7, 8], [1, 2, 3]), [7, 8, 7])
  // The tallest one opens as big as the screen, the widest one lies there as a print.
  const [wide, square, tall] = [{ width: 1600, height: 900 }, { width: 900, height: 900 }, { width: 900, height: 1600 }]
  assert.deepEqual(inOrder([wide, square, tall]), [tall, wide, square])
  assert.deepEqual(inOrder([wide, tall]), [tall, wide])
  const times = timeStory(story, spoken(TEXT))
  const clip = { file: 'assets/own-1.mp4', w: 1920, h: 1080, own: true as const, clip: true as const }
  const own = [{ name: 'own-1.mp4', kind: 'video' as const, width: 1920, height: 1080, seconds: 2 }]
  const clips = clipTimes([clip, clip, clip], times, own, 18)
  assert.deepEqual(clips.map(c => c.id), ['clip-first-a', 'clip-first-b', 'clip-first-c'])
  // Never longer than there is of it.
  assert.ok(clips.every(c => c.until - c.at <= 2.001 - c.from && c.until <= 18))
})

// ---------------------------------------------------------------- what is prepared

test('everything the film needs is in the app, and it is small', () => {
  const folder = join(KIT_DIR, 'first')
  const acts = readdirSync(folder).filter(f => /^act\d\.js$/.test(f))
  assert.equal(acts.length, 6)
  const pictures = new Set(readdirSync(join(folder, 'pictures')).filter(f => f !== 'manifest.json'))
  const used = new Set<string>(film.pictures.map(p => p.file))
  for (const n of 'abc') used.add(`note-${n}.webp`)
  for (const f of acts) {
    const js = readFileSync(join(folder, f), 'utf8')
    assert.deepEqual(forbidden(js), [], f)
    for (const m of js.matchAll(/'([\w-]+\.(?:jpg|webp))'/g)) (assert.ok(pictures.has(m[1]!), `${f} shows ${m[1]}`), used.add(m[1]!))
    // Pictures that are named without their ending, in a list.
    for (const m of js.matchAll(/'([a-z]+)'/g)) if (pictures.has(`${m[1]}.jpg`)) used.add(`${m[1]}.jpg`)
    for (const m of js.matchAll(/E\('([\w-]+)'\)/g)) assert.ok(film.icons.includes(m[1]!), `${f} uses the icon ${m[1]}`)
  }
  // Nothing is in there for nothing, and it is written down where each of them comes from.
  assert.deepEqual([...pictures].sort(), [...used].sort())
  assert.deepEqual(Object.keys((JSON.parse(readFileSync(join(folder, 'pictures', 'manifest.json'), 'utf8')) as { files: object }).files).sort(), [...pictures].sort())
  assert.deepEqual(readdirSync(join(folder, 'sounds')).sort(), [...new Set(film.sounds.map(s => s.file.slice('sounds/'.length)))].sort())
  for (const n of film.icons) assert.ok(existsSync(join(KIT_DIR, 'stage', 'icons', `${n}.png`)) && searchIcons(n)[0])
  for (const p of film.pictures) assert.ok(pictures.has(p.file))
  for (const s of film.scenes) assert.ok(existsSync(join(folder, 'stills', `${s.id}.jpg`)))
  assert.ok(existsSync(join(KIT_DIR, film.music.file)) && film.music.licence === 'CC0-1.0')
  const size = (d: string): number => readdirSync(d, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? size(join(d, f.name)) : statSync(join(d, f.name)).size), 0)
  assert.ok(size(folder) < 3_000_000, `${size(folder)} bytes`)
})

test('few sounds, none of them again and again, each on its word', () => {
  const times = timeStory(story, spoken(TEXT))
  const many = new Map<string, number>()
  for (const s of film.sounds) {
    assert.ok(existsSync(join(KIT_DIR, 'first', s.file)), s.file)
    assert.ok(s.what && s.from && s.licence)
    many.set(s.file, (many.get(s.file) ?? 0) + 1)
    assert.ok(!s.until || when(s.until, times) > when(s.at, times))
  }
  assert.ok(Math.max(...many.values()) <= 2)
  assert.ok(film.sounds.length <= 14)
  assert.equal(when({ word: 9 }, times), times[9]!.t)
  assert.equal(when({ word: 9, edge: 'end', plus: 0.5 }, times), times[9]!.e + 0.5)
})

// ---------------------------------------------------------------- all the way through

/** A voice of beeps, one for each word, as if it had been heard and cut already. */
function recorded(name: string, text: string): { dir: string; o: FirstInput; said: Partial<Video>[] } {
  const dir = join(home, name)
  mkdirSync(join(dir, 'work'), { recursive: true })
  mkdirSync(join(dir, 'in'), { recursive: true })
  const words = spoken(text)
  const data = new Float32Array(Math.round((words[words.length - 1]!.end + 0.5) * RATE))
  for (const w of words) for (let i = Math.round(w.start * RATE); i < w.end * RATE; i++) data[i] = 0.3 * Math.sin((i * 2 * Math.PI * 180) / RATE)
  const heard: Heard = { language: 'en', seconds: data.length / RATE, words, tone: {} as Heard['tone'] }
  writeFileSync(join(dir, 'work', 'heard.words.json'), JSON.stringify(heard))
  // Cut the way keepOwnVoice does it, which finds its own work done.
  if (lineUp(story, words.map(w => w.text)).share >= ENOUGH) {
    const p = pickStory(story, words)
    const cut = cutOwn({ rate: RATE, data }, p.words, p.keep, p.pace)
    writeWav(join(dir, 'work', 'own.wav'), cut.voice)
    writeFileSync(join(dir, 'work', 'own.json'), JSON.stringify({ ...heard, words: cut.words, seconds: cut.voice.data.length / RATE }))
  }
  const said: Partial<Video>[] = []
  const video = { id: name, first: true, styleChoice: 'explainer', aiVoice: false, files: [{ name: 'voice.m4a', kind: 'voice', bytes: 1, received: true }] } as unknown as Video
  return { dir, said, o: { video, inDir: join(dir, 'in'), dir: join(dir, 'work'), stillsDir: join(dir, 'stills'), signal: new AbortController().signal, update: p => said.push(p), voice: join(dir, 'in', 'voice.m4a'), ownFiles: async () => [] } }
}
const nobody = async () => false

test('the way through: heard, staged, sounded, drawn and checked, without anybody being asked', { skip: which('ffmpeg') ? false : 'no ffmpeg here' }, async () => {
  const bin = join(home, 'bin')
  mkdirSync(bin, { recursive: true })
  // Paints as long as the film is, at the pace it is asked for, and says how far it is.
  writeFileSync(join(bin, 'hyperframes'), `#!/bin/sh
long=$(sed -n 's/.*data-composition-id="main".*data-duration="\\([0-9.]*\\)".*/\\1/p' "$2/index.html" | head -1)
echo '{"pct": 40}'
ffmpeg -v error -y -f lavfi -i "testsrc2=s=1080x1920:r=$6:d=$long" -c:v libx264 -preset ultrafast -pix_fmt yuv420p "$4"
echo '{"pct": 100}'
`)
  chmodSync(join(bin, 'hyperframes'), 0o755)
  const path = process.env.PATH
  process.env.PATH = `${bin}${delimiter}${path}`
  try {
    const { dir, o, said } = recorded('first-way-01', TEXT)
    const made = (await makeFirst(o, nobody))!
    assert.equal(made.costUsd, 0)
    assert.deepEqual([made.result.width, made.result.height, made.result.credits], [1080, 1920, []])
    assert.ok(statSync(made.poster).size > 1000)
    const last = (k: keyof Video) => said.findLast(p => p[k] !== undefined)?.[k]
    assert.equal(last('title'), 'My first video')
    assert.equal(last('words'), TEXT)
    assert.equal((last('scenes') as Video['scenes'])!.length, 5)
    assert.equal(readdirSync(o.stillsDir).length, 5)
    const percents = said.flatMap(p => (p.percent === undefined ? [] : [p.percent]))
    assert.deepEqual(percents, [...percents].sort((a, b) => a - b))
    const messages = [...new Set(said.flatMap(p => p.message ?? []))]
    for (const m of ['Listening to you', 'Setting the stage', 'Adding the music']) assert.ok(messages.includes(m), m)
    assert.ok(messages.every(m => !/studio|b-roll|pair|route|render|model|whisper/i.test(m)), messages.join(', '))
    assert.ok(existsSync(join(dir, 'work', 'first.json')))
  } finally {
    process.env.PATH = path
  }
})

test('the phone gets the small pictures of the scenes, from the address it was given', { skip: which('ffmpeg') ? false : 'no ffmpeg here' }, async () => {
  const token = 'a'.repeat(32)
  const store = new Store()
  const { o, said } = recorded('first-stills-1', TEXT)
  store.create({ id: 'first-stills-1', state: 'uploading', step: 'sending', percent: 0, message: '', styleChoice: 'explainer', first: true, seconds: 5, files: [] })
  await stageFirst({ ...o, stillsDir: join(store.dir('first-stills-1'), 'stills') }, {}, nobody)
  const server = makeServer({ store, runner: new Runner(store, { parallel: 1, forget: false, make: () => Promise.reject(new Error('Nothing is made here')) }), token })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  try {
    const scenes = said.findLast(p => p.scenes)!.scenes!
    assert.equal(scenes.length, 5)
    for (const [k, s] of scenes.entries()) {
      const t = String(Math.floor(Date.now() / 1000))
      const nonce = `nonce${String(k).padStart(20, '0')}`
      const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${s.still}`, { headers: { authorization: `Yap t=${t},n=${nonce},b=-,s=${signature(token, 'GET', s.still!, t, nonce)}` } })
      assert.equal(res.status, 200, s.still!)
      assert.deepEqual(Buffer.from(await res.arrayBuffer()), readFileSync(join(KIT_DIR, 'first', 'stills', `${s.id}.jpg`)))
    }
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('it was something else: a model makes a film of that, and without one the person is asked to read it once more', async () => {
  const { o } = recorded('first-other-1', 'My dog is the best dog in the whole wide world. He runs and runs, and he never gets tired of it.')
  assert.equal(await makeFirst(o, async () => true), null)
  await assert.rejects(makeFirst(o, nobody), new RegExp(FIRST_WORDS))

  const store = new Store()
  const runner = new Runner(store, { parallel: 1, forget: false, make: async x => (await makeFirst({ ...o, ...x, dir: o.dir }, nobody))! })
  store.create({ id: 'first-other-2', state: 'uploading', step: 'sending', percent: 0, message: '', styleChoice: 'explainer', first: true, seconds: 5, files: [] })
  runner.add('first-other-2')
  while (!['done', 'failed'].includes(store.get('first-other-2')!.state)) await new Promise(r => setTimeout(r, 20))
  // The same recording can't become the story by trying again.
  assert.deepEqual(store.get('first-other-2')!.error, { message: FIRST_WORDS, canRetry: false })
})

test('while the two parts are still on their way it waits and says how far they are', async () => {
  const at = (hear: number, draw: number, asked = true, problem: string | null = null) => () => ({ asked, problem: 'Signing in didn’t work. Try again.', parts: [{ id: 'hear', bytes: 600, share: hear, done: hear === 1, problem: null }, { id: 'draw', bytes: 100, share: draw, done: draw === 1, problem }, { id: 'music', bytes: 900, share: 0, done: false, problem: null }] }) as unknown as Setup
  const looks = [at(0.5, 0.5), at(1, 0.5, true, 'no internet'), at(1, 1)]
  const said: string[] = []
  const o = { signal: new AbortController().signal, update: (p: Partial<Video>) => void said.push(p.message!) }
  await waitForParts(o, () => looks.shift()!(), 5)
  assert.deepEqual(said, ['Your Mac is still getting ready, 49%', 'Your Mac can’t finish getting ready. Is it online?'])
  // Nobody has pressed Download: then whoever needs a part gets it, as always.
  await waitForParts(o, at(0, 0, false), 5)
  assert.equal(said.length, 2)
  const stop = new AbortController()
  setTimeout(() => stop.abort(), 20)
  await assert.rejects(waitForParts({ ...o, signal: stop.signal }, at(0, 0), 5))
})

const chrome = await openChrome().catch(() => null)
await chrome?.close()

test('the film runs for every voice: whole, with words missing, and with their own pictures', { skip: chrome && which('ffmpeg') ? false : 'no Chrome here' }, async () => {
  const pictures = join(home, 'pictures')
  mkdirSync(pictures, { recursive: true })
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=1200x1600:d=1', '-frames:v', '1', join(pictures, 'own-1.jpg')])
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:d=2:r=30', '-pix_fmt', 'yuv420p', join(pictures, 'own-2.mp4')])
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=2400x400:d=1', '-frames:v', '1', join(pictures, 'own-3.jpg')])
  const kinds: Record<string, OwnFile> = {
    'own-1.jpg': { name: 'own-1.jpg', kind: 'image', width: 1200, height: 1600 },
    'own-2.mp4': { name: 'own-2.mp4', kind: 'video', width: 1280, height: 720, seconds: 2 },
    'own-3.jpg': { name: 'own-3.jpg', kind: 'image', width: 2400, height: 400 },
  }
  const short = 'Right now, I’m just talking to my phone. No editing. But watch what happens to my words. They turn into pictures. They find their music. They even write themselves on screen. And all I did was talk.'
  const ways: [string, string[]][] = [
    [TEXT, []], [TEXT, ['own-3.jpg']], [short, ['own-1.jpg', 'own-2.mp4']], [TEXT, ['own-1.jpg', 'own-2.mp4', 'own-3.jpg']],
    // One sentence is missing: the first, the one on the cards, the one with the pictures, the one with the music, the one that is written, the last.
    [without(0), ['own-2.mp4']], [without(3), []], [without(4), ['own-1.jpg']], [without(5), []], [without(6), ['own-1.jpg']], [without(7), []],
  ]
  for (const [k, [text, own]] of ways.entries()) {
    const { o } = recorded(`first-runs-${k}`, text)
    o.ownFiles = async () => own.map(f => (writeFileSync(join(o.dir, f), readFileSync(join(pictures, f))), kinds[f]!))
    const s = (await stageFirst(o, {}, nobody))!
    // The name is written after the last word, said or not, and then there is time to see it.
    assert.ok(Math.abs(s.seconds - s.words[40]!.e - 2.5) < 0.05, `${s.seconds} s, and the last word ends at ${s.words[40]!.e}`)
    const report = await inspectFilm(s.root, s.seconds)
    const which = `way ${k}`
    assert.equal(report.error, null, which)
    assert.deepEqual(report.faults.filter(f => /is not there|camera moves/.test(f)), [], which)
    assert.ok(report.quiet.every(q => q.to - q.from < 1.2), `${which}: ${JSON.stringify(report.quiet)}`)
    assert.deepEqual(report.hollow.filter(h => h.to - h.from > 1.2), [], which)
  }
})
