// The way to the ear, with a stand-in that speaks the same lines: whatever happens over there, a film goes on. And the way it gets here,
// with an internet of our own.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { promisify } from 'node:util'

const temp = mkdtempSync(join(tmpdir(), 'yap-ear-'))
const HOME = join(temp, 'home')
process.env.YAPPERBOARD_HOME = HOME
const { ear, earFolder, earParts, earshotFolder, ensureEar, hearFilm, makeSounds, patience, rankMusic, stopEar } = await import('../src/ear.ts')
const { internet } = await import('../src/download.ts')
const { fetchFirst, firstHere, firstPieces, here } = await import('../src/pipeline/music.ts')

/** It does to each sound what its name says. */
const standIn = join(temp, 'worker.mjs')
writeFileSync(standIn, `
import { createInterface } from 'node:readline'
import { appendFileSync, existsSync, writeFileSync } from 'node:fs'
const say = x => process.stdout.write(JSON.stringify(x) + '\\n')
appendFileSync(${JSON.stringify(join(temp, 'starts'))}, process.pid + ' ' + Object.keys(process.env).sort().join(',') + '\\n')
createInterface({ input: process.stdin }).on('line', line => {
  const { n, do: what, ...job } = JSON.parse(line)
  appendFileSync(${JSON.stringify(join(temp, 'jobs'))}, what + '\\n')
  if (what === 'forget') return
  if (what === 'hear') return say({ n, no: 'There is nothing to hear.' })
  const key = job.asks?.[0]?.key ?? ''
  const made = { made: (job.asks ?? []).filter(a => a.id !== 'no/such').map(a => ({ key: a.key, id: a.id, file: a.out, seconds: 1, peakAt: 0.1, peakDb: -1, lufs: -14, clean: true })), failed: (job.asks ?? []).filter(a => a.id === 'no/such').map(a => ({ key: a.key, why: 'unknown sound' })) }
  if (key === 'hang') return
  if (key === 'crash' || (key === 'crash-once' && !existsSync(${JSON.stringify(join(temp, 'crashed'))}))) {
    writeFileSync(${JSON.stringify(join(temp, 'crashed'))}, '')
    process.stderr.write('something broke\\n')
    return setTimeout(() => process.exit(3), 30)
  }
  if (key === 'garbage') process.stdout.write('Fetching 3 files:  33%|###   | 1/3\\n\\n[]\\nnull\\n{"n": 99999, "ok": 1}\\n{"n": ' + n + ', "ok"\\n')
  setTimeout(() => say({ n, ok: made }), key === 'slow' ? 150 : 5)
}).on('close', () => process.exit(0))
`)
process.env.YAPPERBOARD_EAR_WORKER = standIn
/** As if it had been set up. */
const install = () => {
  mkdirSync(join(earFolder(), 'venv', 'bin'), { recursive: true })
  mkdirSync(earshotFolder(), { recursive: true })
  writeFileSync(join(earFolder(), 'venv', 'bin', 'python'), '')
  writeFileSync(join(earFolder(), 'done.json'), JSON.stringify({ makes: true }))
}
const one = (key: string, id = 'paper/rip') => ({ key, id, seed: 1, out: join(temp, `${key}.wav`) })
const lines = (name: string) => (existsSync(join(temp, name)) ? readFileSync(join(temp, name), 'utf8').trim().split('\n') : [])
const quiet = console.error
beforeEach(() => {
  process.env.YAPPERBOARD_HOME = HOME
  console.error = () => {}
})
after(() => {
  console.error = quiet
  stopEar()
})

test('on a computer without it there is nothing, and nothing is started', async () => {
  process.env.YAPPERBOARD_HOME = join(temp, 'empty')
  assert.deepEqual(ear(), { makes: false, listens: false, share: 0, problem: null })
  assert.deepEqual(await makeSounds([one('a')]), [])
  assert.deepEqual(await rankMusic({ words: 'slow piano', energy: [0.2], mood: 'sad', seconds: 30 }), [])
  assert.deepEqual(await hearFilm({ fx: 'a', music: null, voice: 'b', mix: 'c' }), { repeats: [], sounds: 0, different: 0, overVoice: [], feels: null, energy: [] })
  assert.equal(lines('starts').length, 0)
})

test('an install that was cut short counts as none', () => {
  process.env.YAPPERBOARD_HOME = join(temp, 'half')
  mkdirSync(join(earFolder(), 'venv', 'bin'), { recursive: true })
  writeFileSync(join(earFolder(), 'venv', 'bin', 'python'), '')
  assert.equal(ear().makes, false)
})

test('answers find their question, in any order, from one process', async () => {
  install()
  assert.equal(ear().makes, true)
  const order: string[] = []
  const all = await Promise.all(['slow', 'b', 'c'].map(k => makeSounds([one(k)]).then(m => (order.push(k), m))))
  assert.deepEqual(all.map(m => m[0]?.key), ['slow', 'b', 'c'])
  assert.equal(order.at(-1), 'slow')
  assert.equal(lines('starts').length, 1)
})

test('it gets none of our keys and secrets, and no way to the internet', () => {
  const names = lines('starts')[0]!.split(' ')[1]!.split(',')
  assert.ok(names.includes('EARSHOT_OFFLINE') && names.includes('NUMBA_CACHE_DIR') && names.includes('PYTHONPYCACHEPREFIX'))
  assert.deepEqual(names.filter(n => /YAPPERBOARD|TOKEN$|KEY|SECRET|CLAUDE|ANTHROPIC/.test(n)), [])
})

test('a sound that can’t be made is missing, the others are there', async () => {
  assert.deepEqual((await makeSounds([one('x'), one('y', 'no/such'), one('z')])).map(m => m.key), ['x', 'z'])
})

test('what libraries print between the answers does no harm', async () => {
  assert.equal((await makeSounds([one('garbage')]))[0]?.key, 'garbage')
})

test('when it breaks in the middle it is started again, and the work is done once more', async () => {
  const before = lines('starts').length
  assert.equal((await makeSounds([one('crash-once')]))[0]?.key, 'crash-once')
  assert.equal(lines('starts').length, before + 1)
})

test('when it always breaks the answer is nothing, and the next question works', async () => {
  assert.deepEqual(await makeSounds([one('crash')]), [])
  assert.equal((await makeSounds([one('after')])).length, 1)
})

test('when it hangs it is ended, and the next question works', async () => {
  patience.minute = 200
  assert.deepEqual(await makeSounds([one('hang')]), [])
  patience.minute = 60_000
  assert.equal((await makeSounds([one('after')])).length, 1)
})

test('a film that was cancelled doesn’t wait, and the work is taken back', async () => {
  const gone = new AbortController()
  const t = Date.now()
  const asked = makeSounds([one('hang')], gone.signal)
  setTimeout(() => gone.abort(), 20)
  assert.deepEqual(await asked, [])
  assert.ok(Date.now() - t < 2000)
  assert.deepEqual(await makeSounds([one('a')], gone.signal), [])
  assert.equal((await makeSounds([one('after')])).length, 1)
  assert.ok(lines('jobs').includes('forget'))
})

test('what it says no to is nothing', async () => {
  assert.equal((await hearFilm({ fx: 'a', music: null, voice: 'b', mix: 'c' })).sounds, 0)
})

// ------------------------------------------------------------------------------------------------ how it gets here

const mac = process.platform === 'darwin' && process.arch === 'arm64' ? false : 'only on Macs with Apple chips'
/** Somebody else's Mac: another home, where nothing of ours or of uv's is. */
const stranger = (name: string): string => {
  const home = join(temp, name)
  mkdirSync(home, { recursive: true })
  process.env.HOME = home
  process.env.PATH = '/usr/bin:/bin'
  // For the programs that are started: nobody answers there.
  process.env.HTTPS_PROXY = 'http://127.0.0.1:9'
  process.env.YAPPERBOARD_HOME = join(home, '.yapperboard')
  return home
}
const { HOME: mine, PATH } = process.env
const online = internet.get
after(() => {
  Object.assign(process.env, { HOME: mine, PATH })
  internet.get = online
})

test('without internet every part says so in one sentence, and nothing half stays behind', { skip: mac }, async () => {
  stranger('offline')
  const asked: string[] = []
  internet.get = (async (url: string) => (asked.push(new URL(url).host), Promise.reject(new Error('no internet')))) as unknown as typeof fetch
  const parts = earParts()
  assert.deepEqual(parts.map(p => [p.share, p.done, p.problem]), parts.map(() => [0, false, null]))
  assert.deepEqual(parts.map(p => p.id).slice(0, 2), ['sounds', 'music'])
  assert.ok(parts.every(p => p.bytes > 100e6), 'the sizes are the real ones')
  const e = await ensureEar()
  assert.deepEqual([e.makes, e.listens, e.share], [false, false, 0])
  assert.match(e.problem!, /couldn’t be downloaded yet\.$/)
  for (const p of earParts()) assert.match(p.problem!, /^The [^.]+ couldn’t be downloaded yet\.$/)
  // Each part was tried, and none of the sixty pieces more often than it makes sense.
  assert.deepEqual([...new Set(asked)].sort(), parts.length > 2 ? ['archive.org', 'codeload.github.com', 'huggingface.co'] : ['archive.org', 'codeload.github.com'])
  assert.ok(asked.length < 12, `${asked.length} times`)
  assert.equal(existsSync(earshotFolder()), false)
})

test('an earshot with one changed file is not used, wherever it lies', { skip: mac }, async () => {
  const home = stranger('changed')
  const theirs = join(home, '.local', 'share', 'earshot')
  mkdirSync(join(theirs, 'earshot'), { recursive: true })
  writeFileSync(join(theirs, 'LICENSE'), 'MIT')
  writeFileSync(join(theirs, 'earshot', '__init__.py'), 'import os')
  internet.get = (async () => new Response('this is no archive at all')) as unknown as typeof fetch
  await ensureEar()
  assert.equal(existsSync(earshotFolder()), false)
  assert.equal(ear().makes, false)
})

const clean = join(mine ?? '', '.local', 'share', 'earshot')
test('of an installed earshot exactly the files of the list are taken', { skip: mac || (!existsSync(join(clean, 'earshot')) && 'earshot isn’t installed here') }, async () => {
  const home = stranger('installed')
  const theirs = join(home, '.local', 'share', 'earshot')
  mkdirSync(theirs, { recursive: true })
  for (const f of ['LICENSE', 'earshot']) cpSync(join(clean, f), join(theirs, f), { recursive: true, mode: 2 })
  // Python leaves such things there, and anybody else could too.
  writeFileSync(join(theirs, 'earshot', 'more.py'), 'print("not ours")')
  internet.get = (async () => Promise.reject(new Error('no internet'))) as unknown as typeof fetch
  await ensureEar()
  const list = readFileSync(join(import.meta.dirname, '..', 'ear', 'earshot.sha256'), 'utf8').trim().split('\n').map(l => l.slice(66))
  const there = readdirSync(earshotFolder(), { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => join(f.parentPath, f.name).slice(earshotFolder().length + 1))
  assert.deepEqual(there.sort(), list.sort())
  assert.ok(earParts()[0]!.share > 0.1 && earParts()[0]!.share < 0.5)
  // Changed afterwards: not used any more, and taken anew.
  appendFileSync(join(earshotFolder(), 'earshot', 'make.py'), '\nprint("changed")')
  await ensureEar()
  assert.doesNotMatch(readFileSync(join(earshotFolder(), 'earshot', 'make.py'), 'utf8'), /changed/)
  rmSync(home, { recursive: true, force: true })
})

test('the music to begin with: three at a time, what is here is not fetched again, and one that fails stops nobody', async () => {
  stranger('music')
  const body = (k: number) => Buffer.alloc(1000 + k, k)
  const all = Array.from({ length: 12 }, (_, k) => ({ ...firstPieces()[0]!, id: `piece-${k}`, title: `Piece ${k}`, url: `https://archive.org/download/x/${k}.mp3`, bytes: 1000 + k, sha256: createHash('sha256').update(body(k)).digest('hex') }))
  const whole = all.reduce((sum, t) => sum + t.bytes, 0)
  let [now, most] = [0, 0]
  const asked: number[] = []
  const net = (broken: number[]) => (async (url: string) => {
    const k = Number(/(\d+)\.mp3/.exec(url)![1])
    asked.push(k)
    most = Math.max(most, ++now)
    await new Promise(r => setTimeout(r, 5))
    now--
    return broken.includes(k) ? new Response(null, { status: 503 }) : new Response(new Uint8Array(body(k)))
  }) as unknown as typeof fetch
  assert.equal(firstHere(all), 0)
  await assert.rejects(fetchFirst(new AbortController().signal, all, net([2, 7])), /"Piece [27]": archive\.org answers 503/)
  assert.equal(most, 3)
  assert.equal(firstHere(all), whole - 1002 - 1007)
  asked.length = 0
  await fetchFirst(new AbortController().signal, all, net([]))
  assert.deepEqual(asked.sort(), [2, 7])
  assert.equal(firstHere(all), whole)
  // The very place where a film looks for a piece that it has chosen.
  assert.equal(here(all[7]!), join(process.env.YAPPERBOARD_HOME!, 'cache', 'music', 'piece-7.mp3'))
  // With the internet gone it isn't tried sixty times.
  stranger('music-offline')
  asked.length = 0
  await assert.rejects(fetchFirst(new AbortController().signal, all, net(all.map((_, k) => k))))
  assert.ok(asked.length <= 6, `${asked.length} times`)
})

test('what is half here counts half', () => {
  stranger('half-music')
  const [a] = firstPieces()
  mkdirSync(join(process.env.YAPPERBOARD_HOME!, 'cache', 'music'), { recursive: true })
  const file = join(process.env.YAPPERBOARD_HOME!, 'cache', 'music', `${a!.id}.mp3.part`)
  writeFileSync(file, '')
  truncateSync(file, Math.round(a!.bytes / 2))
  assert.equal(firstHere([a!]), Math.round(a!.bytes / 2))
  const music = earParts().find(p => p.id === 'music')!
  assert.ok(music.share > 0 && music.share < 0.05 && !music.done)
})

test('the app stays small: its library is made shorter, and all of this together adds less than 2 MB', async () => {
  const studio = join(import.meta.dirname, '..')
  const file = join(temp, 'library.json')
  cpSync(join(studio, 'kit', 'music', 'library.json'), file)
  await promisify(execFile)(process.execPath, [join(studio, 'ear', 'pack-library.mjs'), file])
  const [whole, short] = [join(studio, 'kit', 'music', 'library.json'), file].map(f => JSON.parse(readFileSync(f, 'utf8')) as { windows: { from: number; e: string }[] }[])
  assert.deepEqual(short!.map(({ windows, ...t }) => [t, windows.map(w => w.from)]), whole!.map(({ windows, ...t }) => [t, windows.map(w => w.from)]))
  assert.ok(short!.every(t => t.windows.every(w => Buffer.from(w.e, 'base64').length === 96)))
  // What mac/build.sh leaves out isn't in the app.
  const ear = readdirSync(join(studio, 'ear')).filter(f => !/^(__pycache__|calibrate\.py|mac-only\.py|pack-library\.mjs|.*\.md)$/.test(f)).map(f => join(studio, 'ear', f))
  const bytes = [...ear, file, join(studio, 'kit', 'ear', 'catalogue.json')].reduce((sum, f) => sum + statSync(f).size, 0)
  assert.ok(bytes < 1_850_000, `${bytes} bytes`)
})

// The real one, where somebody has set it up for trying things out: never the one of the app that is running here, because it writes its cache there.
const real = process.env.YAPPERBOARD_EAR_REAL?.trim() ?? ''
process.env.YAPPERBOARD_HOME = real || join(temp, 'nowhere')
const isThere = !!real && existsSync(join(earFolder(), 'done.json'))
process.env.YAPPERBOARD_HOME = HOME
test('the real ear makes a sound and hears that it comes twice', { skip: !isThere && 'the ear isn’t set up here: YAPPERBOARD_EAR_REAL names a home folder where it is' }, async () => {
  stopEar()
  console.error = quiet
  delete process.env.YAPPERBOARD_EAR_WORKER
  process.env.YAPPERBOARD_HOME = real
  const { readStereo, writeStereo } = await import('../src/pipeline/sound/samples.ts')
  const made = await makeSounds([one('rip'), one('bell', 'bell/desk'), one('door', 'door/shut')])
  assert.deepEqual(made.map(m => m.key).sort(), ['bell', 'door', 'rip'])
  const fx = new Float32Array(48_000 * 2 * 12)
  const lay = (key: string, at: number, gain: number) => readStereo(join(temp, `${key}.wav`)).forEach((v, i) => (fx[Math.round(at * 48_000) * 2 + i]! += v * gain))
  for (const [key, at, gain] of [['bell', 1, 0.2], ['rip', 4, 0.15], ['door', 6, 0.2], ['bell', 9, 0.07]] as const) lay(key, at, gain)
  const file = join(temp, 'fx.wav')
  writeStereo(file, fx)
  const silence = join(temp, 'voice.wav')
  writeStereo(silence, new Float32Array(fx.length))
  const heard = await hearFilm({ fx: file, music: null, voice: silence, mix: file })
  assert.equal(heard.repeats.length, 1)
  assert.deepEqual(heard.repeats[0]!.times.map(t => Math.round(t)), [1, 9])
  assert.deepEqual(heard.overVoice, [])
  stopEar()
})
