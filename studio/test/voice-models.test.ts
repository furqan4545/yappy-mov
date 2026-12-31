// The models for somebody's own voice: what fits which Mac, getting them, and the program that speaks. The internet, the models and the
// program are stand-ins: nothing here is downloaded, and no real model is touched.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, afterEach, beforeEach, test } from 'node:test'

const temp = mkdtempSync(join(tmpdir(), 'yap-models-'))
process.env.HOME = join(temp, 'home')
process.env.YAPPERBOARD_HOME = join(temp, 'studio')
process.env.YAPPERBOARD_VOICESTUDIO = 'http://127.0.0.1:9'
delete process.env.FISH_AUDIO_API_KEY
const { internet } = await import('../src/download.ts')
const { loadPageKey } = await import('../src/config.ts')
const { makePage } = await import('../src/page.ts')
const { Store } = await import('../src/store.ts')
const { engineOf, findEngine, studioModels } = await import('../src/pipeline/voice-engines.ts')
const m = await import('../src/voice-models.ts')
const { outside } = await import('../src/voice-finder.ts')
outside.places = []

const sum = (d: Buffer) => createHash('sha256').update(d).digest('hex')
const base = join(process.env.YAPPERBOARD_HOME!, 'voice-models')
const model = (id: string) => m.voiceModels().find(x => x.id === id)!

// Small files instead of the big ones, under the same names.
const files = new Map<string, Buffer>()
const real = structuredClone(m.MODELS)
// Each with a size of its own, like the real ones: that is how a copy is found.
for (const [i, x] of Object.values(m.MODELS).entries()) x.files = x.files.map((f, k) => {
  const data = Buffer.alloc(40_000 + k * 1000 + i * 100, f.name)
  files.set(`https://huggingface.co/${x.repo}/resolve/${x.revision}/${x.folder}${f.name}`, data)
  return { name: f.name, bytes: data.length, sha256: sum(data) }
})
// The program: packed the way it is published, with more in it than we take.
const pack = join(temp, 'pack')
mkdirSync(join(pack, 'model_specs'), { recursive: true })
for (const f of ['audiocpp_server', 'audiocpp_cli', 'LICENSE', 'model_specs/zonos3.json']) writeFileSync(join(pack, f), f)
execFileSync('/usr/bin/tar', ['-czf', join(temp, 'pack.tar.gz'), '-C', pack, '.'])
const packed = readFileSync(join(temp, 'pack.tar.gz'))
Object.assign(m.PROGRAM, { bytes: packed.length, sha256: sum(packed) })
files.set(m.PROGRAM.url, packed)

let asked: string[] = []
/** What the internet does: how many times the line breaks after 15,000 bytes, and whether it answers at all. */
const net = { breaks: 0, packBreaks: 0, open: true, hold: null as Promise<void> | null }
internet.get = (async (url: string, init: RequestInit) => {
  const range = new Headers(init.headers).get('range')
  asked.push(range ? `${url} ${range}` : url)
  if (!net.open) throw new Error('no internet')
  await net.hold
  init.signal?.throwIfAborted()
  const data = files.get(url)
  if (!data) return new Response(null, { status: 404 })
  const from = range ? Number(/=(\d+)/.exec(range)![1]) : 0
  const model = url.includes('huggingface')
  const broken = model ? net.breaks > 0 && net.breaks-- : net.packBreaks > 0 && net.packBreaks--
  let sent = false
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (sent) return broken ? c.error(new Error('the line is dead')) : c.close()
      sent = true
      c.enqueue(new Uint8Array(data.subarray(from, broken ? from + (model ? 15_000 : 100) : undefined)))
    },
  }, { highWaterMark: 0 })
  return new Response(body, { status: from ? 206 : 200 })
}) as unknown as typeof fetch
m.breath.ms = 1

const until = async (what: () => boolean) => {
  for (let k = 0; k < 400 && !what(); k++) await new Promise(r => setTimeout(r, 10))
  assert.ok(what())
}
const settled = (id: string) => until(() => model(id).state !== 'loading')
const quietly = async <T>(job: () => Promise<T>): Promise<T> => {
  const loud = console.error
  console.error = () => {}
  return job().finally(() => (console.error = loud))
}
const usual = { chip: 'Apple M5 Pro', memoryGB: 48, freeGB: 400, macos: '27.2' }
beforeEach(() => {
  asked = []
  Object.assign(net, { breaks: 0, packBreaks: 0, open: true, hold: null })
  Object.assign(m.pretend, usual)
  delete process.env.YAPPERBOARD_VOICE_PROGRAM
})
afterEach(async () => {
  await m.stopVoiceProgram()
  for (const x of m.voiceModels()) m.dropVoiceModel(x.id)
})
after(() => rmSync(temp, { recursive: true, force: true }))

test('every Mac is recommended the one that fits it, and what doesn’t fit says why', () => {
  // The real sizes count here.
  const small = structuredClone(m.MODELS)
  Object.assign(m.MODELS, structuredClone(real))
  const mac = (memoryGB: number, freeGB = 400, macos = '27.2') => {
    Object.assign(m.pretend, { memoryGB, freeGB, macos })
    const all = m.voiceModels()
    return { best: all.filter(x => x.recommended).map(x => x.id), can: all.filter(x => x.can).map(x => x.id), why: Object.fromEntries(all.map(x => [x.id, x.why])) }
  }
  assert.deepEqual(m.voiceModels().map(x => x.id), ['qwen3', 'drama3', 'voxcpm2', 'zonos3'])
  assert.deepEqual([mac(4).best, mac(8).best, mac(16).best, mac(24).best, mac(36).best, mac(48).best, mac(128).best], [[], ['zonos3'], ['qwen3'], ['qwen3'], ['qwen3'], ['qwen3'], ['qwen3']])
  assert.deepEqual([mac(8).can, mac(16).can, mac(36).can], [['zonos3'], ['qwen3', 'voxcpm2', 'zonos3'], ['qwen3', 'drama3', 'voxcpm2', 'zonos3']])
  assert.equal(mac(16).why.drama3, 'Needs a Mac with 36 GB of memory. This one has 16 GB.')
  // A big Mac with a full disk: the next one that fits.
  const full = mac(48, 12.4)
  assert.equal(full.why.drama3, 'Needs 26 GB of free space. There are 12 GB.')
  assert.deepEqual([full.best, mac(48, 6.5).best, mac(48, 3).best], [['qwen3'], ['zonos3'], []])
  assert.equal(mac(48, 400, '13.2').why.zonos3, 'Needs macOS 13.3 or newer. This Mac has 13.2.')
  assert.equal(mac(48, 400, '13.3').why.zonos3, null)
  // Not only the window looks at it.
  mac(16)
  assert.throws(() => m.getVoiceModel('drama3'), /Needs a Mac with 36 GB of memory/)
  assert.throws(() => m.chooseVoiceModel('drama3'), /Needs a Mac with 36 GB of memory/)
  assert.throws(() => m.chooseVoiceModel('voxcpm2'), /isn’t on this Mac yet/)
  assert.equal(asked.length, 0)
  Object.assign(m.MODELS, small)
})

test('this Mac is what it is', () => {
  for (const k of Object.keys(m.pretend)) delete m.pretend[k as keyof typeof m.pretend]
  const it = m.machine()
  assert.ok(it.chip.length > 2 && it.memoryGB >= 4 && it.freeGB > 0 && parseFloat(it.macos) > 10, JSON.stringify(it))
})

test('a download goes on by itself where the line broke, and is chosen when it is there', async () => {
  net.breaks = 2
  m.getVoiceModel('voxcpm2')
  assert.deepEqual([model('voxcpm2').state, model('voxcpm2').can, m.chosenVoiceModel()], ['loading', true, null])
  await settled('voxcpm2')
  const x = model('voxcpm2')
  assert.deepEqual([x.state, x.share, x.chosen, x.problem, m.chosenVoiceModel()], ['ready', 1, true, null, 'voxcpm2'])
  // One revision, never "main", and only the two places that publish it.
  const from = 'https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/b0cc520b36ebcf0434a97184224a670677379895/VoxCPM2-GGUF/voxcpm2-q8_0.gguf'
  assert.deepEqual(asked, [m.PROGRAM.url, from, `${from} bytes=15000-`, `${from} bytes=30000-`])
  // Of the program only what is needed.
  assert.deepEqual(readdirSync(join(base, 'audio.cpp-0.9.9')).sort(), ['LICENSE', 'audiocpp_server', 'model_specs'])
  assert.deepEqual(readdirSync(base).sort(), ['audio.cpp-0.9.9', 'chosen.json', 'seen.json', 'voxcpm2'])
  // The second one doesn't need the program again.
  asked = []
  m.getVoiceModel('zonos3')
  await settled('zonos3')
  assert.deepEqual([asked.length, m.chosenVoiceModel(), model('voxcpm2').state], [3, 'zonos3', 'ready'])
  m.chooseVoiceModel('voxcpm2')
  assert.equal(m.chosenVoiceModel(), 'voxcpm2')
  m.dropVoiceModel('voxcpm2')
  assert.deepEqual([m.chosenVoiceModel(), model('voxcpm2').state, existsSync(join(base, 'voxcpm2'))], [null, 'none', false])
  m.dropVoiceModel('zonos3')
  assert.deepEqual(readdirSync(base), ['chosen.json', 'seen.json'])
})

test('without internet, or with another file than the one that was meant, it says so and can be tried again', () => quietly(async () => {
  net.open = false
  m.getVoiceModel('qwen3')
  await settled('qwen3')
  assert.deepEqual([model('qwen3').state, model('qwen3').problem, m.chosenVoiceModel()], ['problem', 'The download stopped. Check the internet connection and try again.', null])
  net.open = true
  const url = [...files.keys()].find(u => u.includes('qwen3'))!
  const right = files.get(url)!
  files.set(url, Buffer.alloc(right.length, 'x'))
  m.getVoiceModel('qwen3')
  await settled('qwen3')
  assert.deepEqual([model('qwen3').state, model('qwen3').share, model('qwen3').problem], ['problem', 0, 'What came was not the right file, so it was thrown away. Try again later.'])
  files.delete(url)
  m.getVoiceModel('qwen3')
  await settled('qwen3')
  assert.equal(model('qwen3').problem, 'The place it comes from doesn’t answer right now. Try again later.')
  files.set(url, right)
  m.getVoiceModel('qwen3')
  await settled('qwen3')
  assert.equal(model('qwen3').state, 'ready')
}))

test('stopped means gone, also when it is wanted again at once', async () => {
  let go = () => {}
  net.hold = new Promise(r => (go = r))
  m.getVoiceModel('zonos3')
  await until(() => asked.length > 0)
  m.dropVoiceModel('zonos3')
  assert.equal(model('zonos3').state, 'none')
  m.getVoiceModel('zonos3')
  assert.equal(model('zonos3').state, 'loading')
  go()
  await settled('zonos3')
  assert.equal(m.chosenVoiceModel(), 'zonos3')
  net.hold = new Promise(r => (go = r))
  m.getVoiceModel('voxcpm2')
  await until(() => asked.at(-1)!.includes('voxcpm2'))
  m.dropVoiceModel('voxcpm2')
  go()
  await new Promise(r => setTimeout(r, 50))
  assert.deepEqual([existsSync(join(base, 'voxcpm2')), m.chosenVoiceModel()], [false, 'zonos3'])
})

test('what was on its way when the studio ended goes on at the next start, and is chosen only once', async () => {
  mkdirSync(join(base, 'voxcpm2'), { recursive: true })
  writeFileSync(join(base, 'chosen.json'), JSON.stringify({ chosen: null, getting: ['voxcpm2'] }))
  const data = files.get([...files.keys()].find(u => u.includes('VoxCPM2'))!)!
  writeFileSync(join(base, 'voxcpm2', `${m.MODELS.voxcpm2.files[0]!.name}.part`), data.subarray(0, data.length / 2))
  // As if the studio had been started anew.
  const again = (await import(`${'../src/voice-models.ts'}?again`)) as typeof m
  again.MODELS.voxcpm2.files = m.MODELS.voxcpm2.files
  Object.assign(again.PROGRAM, m.PROGRAM)
  Object.assign(again.pretend, usual)
  const x = () => again.voiceModels().find(x => x.id === 'voxcpm2')!
  assert.deepEqual([x().state, x().share], ['loading', 0.5])
  await until(() => x().state === 'ready')
  assert.ok(asked.at(-1)!.endsWith(`bytes=${data.length / 2}-`))
  assert.deepEqual(JSON.parse(readFileSync(join(base, 'chosen.json'), 'utf8')), { chosen: 'voxcpm2', getting: [] })
})

test('a line that breaks while the program comes is no reason to stop either', async () => {
  net.packBreaks = 1
  m.getVoiceModel('zonos3')
  await settled('zonos3')
  assert.deepEqual([model('zonos3').state, asked.filter(a => a.startsWith(m.PROGRAM.url)).length], ['ready', 2])
})

test('what failed once doesn’t come back by itself after somebody has chosen another one', () => quietly(async () => {
  net.open = false
  m.getVoiceModel('drama3')
  await settled('drama3')
  const getting = () => (JSON.parse(readFileSync(join(base, 'chosen.json'), 'utf8')) as { getting: string[] }).getting
  // Until then it does.
  assert.deepEqual(getting(), ['drama3'])
  net.open = true
  m.getVoiceModel('voxcpm2')
  await settled('voxcpm2')
  assert.deepEqual([m.chosenVoiceModel(), getting()], ['voxcpm2', []])
}))

test('when an update of the app needs a newer program, that comes by itself', async () => {
  m.getVoiceModel('zonos3')
  await settled('zonos3')
  rmSync(join(base, `audio.cpp-${m.PROGRAM.version}`), { recursive: true })
  assert.equal(m.chosenVoiceModel(), null)
  const later = (await import(`${'../src/voice-models.ts'}?later`)) as typeof m
  later.MODELS.zonos3.files = m.MODELS.zonos3.files
  Object.assign(later.PROGRAM, m.PROGRAM)
  Object.assign(later.pretend, usual)
  asked = []
  later.voiceModels()
  await until(() => later.chosenVoiceModel() === 'zonos3')
  assert.deepEqual(asked, [m.PROGRAM.url])
})

test('a model that another program has fetched already is cloned instead of downloaded, when it is really the same', async () => {
  const f = m.MODELS.drama3.files[0]!
  const theirs = join(process.env.HOME!, '.cache', 'huggingface', 'hub', 'models--Jmica--Drama-3-GGUF', 'blobs')
  mkdirSync(theirs, { recursive: true })
  const data = files.get([...files.keys()].find(u => u.includes('Drama'))!)!
  writeFileSync(join(theirs, f.sha256), data)
  m.pretend.freeGB = 5
  m.getVoiceModel('drama3')
  await settled('drama3')
  assert.deepEqual([m.chosenVoiceModel(), asked], ['drama3', [m.PROGRAM.url]])
  m.dropVoiceModel('drama3')
  assert.deepEqual(readFileSync(join(theirs, f.sha256)), data)
  // As long, but another one.
  m.pretend.freeGB = 400
  writeFileSync(join(theirs, f.sha256), Buffer.alloc(data.length, 'y'))
  m.getVoiceModel('drama3')
  await settled('drama3')
  assert.equal(m.chosenVoiceModel(), 'drama3')
  assert.ok(asked.at(-1)!.endsWith('drama-3-backbone-8bit-experts-Q3_K_S.gguf'))
})

test('a model that lies anywhere on this Mac is found, shown as here, and never downloaded again', async () => {
  const home = process.env.HOME!
  const put = (at: string, data: Buffer) => (mkdirSync(join(home, at, '..'), { recursive: true }), writeFileSync(join(home, at), data))
  const of = (id: keyof typeof m.MODELS) => m.MODELS[id].files.map(f => ({ ...f, data: files.get([...files.keys()].find(u => u.endsWith(`/${f.name}`))!)! }))
  const [qwen] = of('qwen3')
  put('Library/Application Support/Some App/models/my voice.bin', qwen!.data)
  // One of three files is not the model, and our own folder isn't another copy.
  put('models/x/backbone.gguf', of('zonos3')[0]!.data)
  // Where macOS asks for a permission, only the list of all models looks.
  put('Downloads/vox.gguf', of('voxcpm2')[0]!.data)
  const here = () => m.voiceModels().filter(x => x.here).map(x => x.id)
  assert.deepEqual(here(), [])
  // Asked again for every row the window draws: that is still one search.
  for (let k = 0; k < 5; k++) m.lookOnThisMac(false, 0)
  // Pressed before the search is through: it waits for it.
  m.getVoiceModel('qwen3')
  await settled('qwen3')
  assert.deepEqual([m.chosenVoiceModel(), asked, m.isLooking()], ['qwen3', [m.PROGRAM.url], false])
  // Once is enough for a day, and the next start knows it at once.
  m.lookOnThisMac()
  assert.equal(m.isLooking(), false)
  const kept = JSON.parse(readFileSync(join(base, 'seen.json'), 'utf8')) as { open: number; guarded: number; places: string[] }
  assert.ok(Date.now() - kept.open < 10_000 && kept.guarded === 0 && kept.places.some(x => x.endsWith('my voice.bin')))
  rmSync(join(base, 'seen.json'))
  // Somebody's first time, and then the start after that.
  const new_ = (await import(`${'../src/voice-models.ts'}?first-start`)) as typeof m
  Object.assign(new_.MODELS, m.MODELS)
  new_.lookOnThisMac()
  assert.equal(new_.isLooking(), true)
  await until(() => !new_.isLooking())
  const again = (await import(`${'../src/voice-models.ts'}?second-start`)) as typeof m
  Object.assign(again.MODELS, m.MODELS)
  Object.assign(again.pretend, usual)
  assert.equal(model('qwen3').here, false)
  m.dropVoiceModel('qwen3')
  assert.deepEqual([again.voiceModels().filter(x => x.here && x.id !== 'drama3').map(x => x.id), again.isLooking()], [['qwen3'], false])
  assert.deepEqual(here(), ['qwen3'])
  assert.ok(existsSync(join(home, 'Library/Application Support/Some App/models/my voice.bin')))
  m.lookOnThisMac(true)
  assert.equal(m.isLooking(), false)
  await until(() => here().includes('voxcpm2'))
  assert.deepEqual(here(), ['qwen3', 'voxcpm2'])
  // Gone again since: then it is downloaded like for everybody.
  rmSync(join(home, 'Library/Application Support/Some App'), { recursive: true })
  assert.deepEqual(here(), ['voxcpm2'])
})

test('what VoiceStudio has is used there, and the one that was chosen speaks', async () => {
  const seen: { path: string; body: string }[] = []
  const studio = createServer(async (req, res) => {
    let body = ''
    for await (const d of req) body += (d as Buffer).toString('latin1')
    seen.push({ path: req.url!, body })
    if (req.url === '/engines/tts') return res.end(JSON.stringify({ backends: [{ id: 'audiocpp-drama3', available: true }, { id: 'voxcpm2', available: true }] }))
    if (req.url === '/generate') return res.end('RIFF and then some sound')
    res.end('{}')
  })
  await new Promise<void>(r => studio.listen(0, '127.0.0.1', r))
  const before = process.env.YAPPERBOARD_VOICESTUDIO
  process.env.YAPPERBOARD_VOICESTUDIO = `http://127.0.0.1:${(studio.address() as AddressInfo).port}`
  try {
    // VoiceStudio says that it could run VoxCPM2, but its files were never fetched.
    assert.deepEqual(await studioModels(), ['drama3'])
    m.chooseStudioModel('voxcpm2')
    assert.match((await findEngine('voicestudio')).reason!, /VoxCPM2 isn’t installed in it/)
    m.chooseStudioModel('drama3')
    const out = join(temp, 'studio.wav')
    const drama = (await findEngine('voicestudio')).engine!
    await drama.say({ text: '[warm] Hello there.', profile: 'p', language: 'en', out })
    assert.ok(seen.at(-1)!.body.includes('audiocpp-drama3') && seen.at(-1)!.body.includes('[warm] Hello there.'))
    assert.deepEqual([drama.model, drama.pace], [undefined, undefined])
    m.chooseStudioModel('voxcpm2')
    const other = engineOf('voicestudio')
    await other.say({ text: '[warm] Hello there.', profile: 'p', language: 'en', out })
    // It would read the tone word aloud.
    assert.ok(/name="engine"\s+voxcpm2/.test(seen.at(-1)!.body) && !seen.at(-1)!.body.includes('[warm]'))
    assert.deepEqual([other.model, await other.pace!('p')], ['voxcpm2', 0])
    assert.throws(() => m.chooseStudioModel('qwen3'), /VoiceStudio can’t speak with Qwen3-TTS/)
  } finally {
    process.env.YAPPERBOARD_VOICESTUDIO = before
    m.chooseStudioModel('drama3')
    studio.closeAllConnections()
    studio.close()
  }
})

// ---------------------------------------------------------------------------------------------- the program

/** The models lie there, and the program is the stand-in. */
function ready(...ids: (keyof typeof m.MODELS)[]): void {
  process.env.YAPPERBOARD_VOICE_PROGRAM = join(import.meta.dirname, 'voice-stand-in.ts')
  for (const id of ids) for (const f of m.MODELS[id].files) {
    mkdirSync(join(base, id), { recursive: true })
    writeFileSync(join(base, id, f.name), Buffer.alloc(f.bytes))
  }
  rmSync(join(base, 'asked.jsonl'), { force: true })
  rmSync(join(base, 'slow'), { force: true })
  writeFileSync(join(base, 'say.wav'), 'RIFF and then some sound')
}
const told = () => (existsSync(join(base, 'asked.jsonl')) ? readFileSync(join(base, 'asked.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l) as any) : [])
const runs = (pid: number) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}
const voice = async () => {
  const sample = join(temp, 'sample.wav')
  writeFileSync(sample, 'RIFF my voice')
  return engineOf('local').make({ sample, transcript: 'the words of the sample', name: '', language: 'en' })
}
const speak = async (text: string, profile: string, signal?: AbortSignal, language = 'en') => {
  const { engine } = await findEngine('local')
  const out = join(temp, 'out.wav')
  await engine!.say({ text, profile, language, out, signal })
  return readFileSync(out, 'latin1')
}

test('every model is asked the way it wants to be, with the same sample', async () => {
  ready('drama3', 'voxcpm2', 'qwen3', 'zonos3')
  const profile = await voice()
  const seen: Record<string, any> = {}
  for (const id of ['drama3', 'voxcpm2', 'qwen3', 'zonos3'] as const) {
    m.chooseVoiceModel(id)
    assert.match(await speak('[clear, confident] Hello there.', profile), /^RIFF/)
    const [start, body] = told().slice(-2)
    seen[id] = { ...body, settings: start.config.models[0] }
    assert.equal(start.config.host, '127.0.0.1')
    assert.ok(start.args.includes('--no-ui'))
    assert.ok(!start.env.some((k: string) => /YAPPERBOARD|KEY|TOKEN/.test(k)), start.env.join())
  }
  const sample = join(process.env.YAPPERBOARD_HOME!, 'voice', 'local', profile, 'sample.wav')
  for (const x of Object.values(seen)) assert.deepEqual([x.voice_ref, x.model, x.response_format, x.settings.id, x.settings.mode], [{ type: 'path', path: sample }, 'voice', 'json', 'voice', 'offline'])
  // Only Drama 3 knows tone words, the others would read them aloud.
  assert.deepEqual(Object.values(seen).map(x => x.input), ['[clear, confident] Hello there.', 'Hello there.', 'Hello there.', 'Hello there.'])
  assert.deepEqual(Object.values(seen).map(x => x.reference_text), [...Array(3).fill('the words of the sample'), undefined])
  assert.deepEqual([seen.voxcpm2.options, seen.voxcpm2.settings.session_options], [{ ultimate_clone: true }, { 'voxcpm2.audiovae_encoder_sample_capacity': 512_000 }])
  assert.deepEqual([seen.zonos3.language, seen.qwen3.language], ['en', undefined])
  assert.ok(seen.zonos3.settings.path.endsWith('zonos3/backbone-ptq.gguf'))
  // Never two in the memory.
  const all = told().filter(x => x.started).map(x => x.started as number)
  assert.deepEqual([all.length, all.filter(runs).length], [4, 1])
  await assert.rejects(speak('Góðan daginn.', profile, undefined, 'is'), /ZONOS3-Mini doesn’t speak Icelandic/)
  await engineOf('local').forget(profile)
  assert.ok(!existsSync(sample))
})

test('it stays for the next sentence, is asked with another seed, and ends when nothing more comes', async () => {
  ready('zonos3')
  m.chooseVoiceModel('zonos3')
  const profile = await voice()
  await speak('One.', profile)
  m.rest.ms = 150
  await speak('Two.', profile)
  const [start, one, two] = told()
  assert.notEqual(one.seed, two.seed)
  assert.equal(two.input, 'Two.')
  assert.ok(runs(start.started))
  await until(() => !runs(start.started))
  m.rest.ms = 120_000
  // And it is there again when it is needed.
  await speak('Three.', profile)
  assert.equal(told().filter(x => x.started).length, 2)
})

test('choosing another model never cuts a sentence off, also when a download chooses itself', async () => {
  ready('zonos3', 'voxcpm2')
  m.chooseVoiceModel('zonos3')
  const profile = await voice()
  for (const other of ['voxcpm2', 'qwen3'] as const) {
    writeFileSync(join(base, 'slow'), '')
    const before = told().length
    const job = speak('A long one.', profile)
    await until(() => told().some((x, k) => k >= before && x.input))
    if (other === 'voxcpm2') m.chooseVoiceModel(other)
    else {
      m.getVoiceModel(other)
      await settled(other)
    }
    assert.equal(m.chosenVoiceModel(), other)
    rmSync(join(base, 'slow'))
    assert.match(await job, /^RIFF/)
    await speak('The next one.', profile)
    assert.equal(told().findLast(x => x.started).config.models[0].family, m.MODELS[other].family)
  }
  const all = told().filter(x => x.started).map(x => x.started as number)
  await until(() => all.filter(runs).length === 1)
})

test('it is known before a video is planned which languages a model speaks', () => {
  assert.deepEqual([m.knowsLanguage('zonos3', 'pl'), m.knowsLanguage('voxcpm2', 'pl'), m.knowsLanguage('zonos3', 'en-US'), m.knowsLanguage('drama3', 'is')], [false, true, true, true])
})

test('a stopped video, a removed model and a sentence that went wrong give the memory back at once', () => quietly(async () => {
  ready('zonos3')
  m.chooseVoiceModel('zonos3')
  const profile = await voice()
  writeFileSync(join(base, 'slow'), '')
  const stop = new AbortController()
  const job = assert.rejects(speak('Never finished.', profile, stop.signal), /Cancelled/)
  await until(() => told().length === 2)
  stop.abort()
  await job
  await until(() => !runs(told()[0].started))
  rmSync(join(base, 'slow'))
  await speak('One.', profile)
  m.dropVoiceModel('zonos3')
  await until(() => !runs(told().findLast(x => x.started).started))
  await assert.rejects(speak('Two.', profile))
  assert.match((await findEngine('local')).reason!, /isn’t on this computer any more/)
  ready('zonos3')
  m.chooseVoiceModel('zonos3')
  writeFileSync(join(base, 'say.wav'), 'no sound')
  await assert.rejects(speak('Three.', profile), /ZONOS3-Mini couldn’t speak/)
  await until(() => !runs(told()[0].started))
}))

// ---------------------------------------------------------------------------------------------- the window

test('the window sees the machine and the models, and its buttons work', async () => {
  const page = makePage({ port: 1, store: new Store(), status: () => ({ tunnel: null, claude: true, model: true, missing: [] }) })
  const server = createServer((req, res) => void page(req, res, new URL(req.url!, 'http://x').pathname))
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const at = (path: string) => `http://127.0.0.1:${(server.address() as AddressInfo).port}/${path}${path.includes('?') ? '&' : '?'}k=${loadPageKey()}`
  const status = async () => ((await (await fetch(at('status'))).json()) as { voices: { machine: unknown; models: ReturnType<typeof m.voiceModels>; other: string | null } }).voices
  const press = async (what: string) => {
    const r = await fetch(at(`do?what=${what}`), { method: 'POST' })
    return { status: r.status, ...((await r.json()) as { ok: boolean; problem: string | null }) }
  }
  try {
    const now = await status()
    assert.deepEqual([now.machine, now.other], [usual, null])
    assert.deepEqual(Object.keys(now.models[0]!).sort(), ['about', 'bytes', 'can', 'chosen', 'credit', 'here', 'id', 'languages', 'maker', 'name', 'needsGB', 'problem', 'recommended', 'share', 'state', 'takesGB', 'why'])
    assert.deepEqual(await press('voice-get&id=zonos3'), { status: 200, ok: true, problem: null })
    await settled('zonos3')
    assert.equal((await status()).models[3]!.chosen, true)
    assert.equal((await press('voice-choose&id=none')).ok, true)
    assert.equal(m.chosenVoiceModel(), null)
    assert.equal((await press('voice-choose&id=zonos3')).ok, true)
    m.pretend.memoryGB = 8
    assert.deepEqual(await press('voice-get&id=drama3'), { status: 400, ok: false, problem: 'Needs a Mac with 36 GB of memory. This one has 8 GB.' })
    assert.deepEqual(await press('voice-get&id=../x'), { status: 400, ok: false, problem: 'There is no such model.' })
    assert.equal((await press('voice-drop&id=zonos3')).ok, true)
    assert.equal((await status()).models[3]!.state, 'none')
    assert.equal((await press('voice-sing&id=zonos3')).status, 400)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
