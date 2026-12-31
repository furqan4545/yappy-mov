// The studio voice, against a pretend VoiceStudio and a pretend Fish Audio: nothing here reaches the real ones.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import type { Word } from '../src/types.ts'

const home = mkdtempSync(join(tmpdir(), 'yap-voice-'))
process.env.YAPPERBOARD_HOME = home
delete process.env.FISH_AUDIO_API_KEY
const RATE = 48_000

interface Call {
  method: string
  path: string
  body: string
  headers: Record<string, string | string[] | undefined>
}
let calls: Call[] = []
let open = true
let offered = false
let slow: Promise<void> | null = null
/** One short sound per word, as far apart as the words of somebody talking, with a pause that is too long after the fourth. */
let spokenWords = 8
const sound = (n: number): Buffer => {
  const data = new Float32Array(Math.round(RATE * (n * 0.4 + 2)))
  for (let i = 0; i < data.length; i++) data[i] = Math.sin(i / 3) * 0.001
  for (let k = 0; k < n; k++) for (let i = 0; i < RATE * 0.3; i++) data[Math.round((0.5 + k * 0.4 + (k > 3 ? 1 : 0)) * RATE) + i] = Math.sin((i * 2 * Math.PI * 180) / RATE) * 0.3 * Math.min(1, i / 400, (RATE * 0.3 - i) / 400)
  const file = join(home, 'sound.wav')
  writeWav(file, { rate: RATE, data })
  return readFileSync(file)
}
const pretend = (answer: (c: Call) => { status?: number; json?: unknown; wav?: Buffer }): Server =>
  createServer((req, res) => {
    const parts: Buffer[] = []
    req.on('data', d => parts.push(d as Buffer))
    req.on('end', async () => {
      const c = { method: req.method!, path: req.url!, body: Buffer.concat(parts).toString('latin1'), headers: req.headers }
      if (c.method !== 'GET') calls.push(c)
      const a = answer(c)
      if (c.path === '/profiles' && slow) await slow
      res.statusCode = a.status ?? 200
      res.end(a.wav ?? (a.json === undefined ? '' : JSON.stringify(a.json)))
    })
  })
const studio = pretend(c => {
  if (!open) return { status: 500 }
  if (c.path === '/health') return { json: { status: 'ok' } }
  if (c.path === '/engines/tts') return { json: { backends: [{ id: 'audiocpp-drama3', available: true }] } }
  if (c.path === '/v1/audio/voices') return { json: { voices: [{ id: 'alloy', name: 'Alloy', type: 'openai_alias' }, ...(offered ? [{ id: 'old1', name: 'Sam (Fish Drama 3)', type: 'profile' }] : [])] } }
  if (c.path === '/profiles') return { json: { id: 'new1' } }
  if (c.path === '/generate') return { wav: sound(spokenWords) }
  return { json: {} }
})
const fishAudio = pretend(c => (c.path === '/model' ? { status: 201, json: { _id: 'fish1', visibility: 'private' } } : c.path === '/v1/tts' ? { wav: sound(spokenWords) } : { status: 204 }))

const { writeWav } = await import('../src/pipeline/cut.ts')
const { readWav } = await import('../src/pipeline/audio.ts')
const { loudness } = await import('../src/pipeline/mix.ts')
const { probe } = await import('../src/exec.ts')
const { signature } = await import('../src/auth.ts')
const { Store } = await import('../src/store.ts')
const { Runner } = await import('../src/runner.ts')
const { makeServer } = await import('../src/server.ts')
const { checkWords, speakable, spokenText } = await import('../src/pipeline/voice-words.ts')
const v = await import('../src/pipeline/voice.ts')
const f = await import('../src/pipeline/voice-finish.ts')
const models = await import('../src/voice-models.ts')

const token = 'c'.repeat(32)
const store = new Store()
const server = makeServer({ store, runner: new Runner(store, { parallel: 1, forget: false }), token })
const url = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`
before(async () => {
  for (const s of [studio, fishAudio, server]) await new Promise<void>(r => s.listen(0, '127.0.0.1', r))
  process.env.YAPPERBOARD_VOICESTUDIO = url(studio)
  process.env.YAPPERBOARD_FISH = url(fishAudio)
})
after(() => [studio, fishAudio, server].forEach(s => (s.closeAllConnections(), s.close())))
let round = 0
beforeEach(async () => {
  open = true
  offered = false
  slow = null
  spokenWords = 8
  delete process.env.FISH_AUDIO_API_KEY
  process.env.YAPPERBOARD_VOICESTUDIO = url(studio)
  models.chooseVoiceModel(null)
  await v.forgetSpeaker()
  calls = []
  round++
})
/** VoiceStudio is closed: nothing answers at this address. A new one each time, because an answer is believed for ten seconds. */
const closeStudio = () => void (process.env.YAPPERBOARD_VOICESTUDIO = `http://127.0.0.1:${round + 1}`)

let n = 0
const call = async (method: string, path: string, body?: unknown) => {
  const t = String(Math.floor(Date.now() / 1000))
  const nonce = `voice${String(n++).padStart(20, '0')}`
  const text = body === undefined ? undefined : JSON.stringify(body)
  const sum = text === undefined ? '-' : createHash('sha256').update(text).digest('hex')
  const r = await fetch(url(server) + path, { method, headers: { authorization: `Yap t=${t},n=${nonce},b=${sum},s=${signature(token, method, path, t, nonce, sum)}` }, body: text })
  return { status: r.status, ...((await r.json()) as { voice: Awaited<ReturnType<typeof v.voiceState>>; video: { aiVoice?: boolean }; error?: string }) }
}
const say = (text: string, at = 0, step = 0.4): Word[] => text.split(' ').map((t, i) => ({ i, text: t, start: at + i * step, end: at + i * step + step * 0.8 }))
/** A note of 40 words, with a voice that can be heard and a quiet room. */
const note = (words: number, step = 0.4) => {
  const all = say(Array.from({ length: words }, (_, k) => `word${k}${k % 10 === 9 ? '.' : ''}`).join(' '), 0.5, step)
  const data = new Float32Array(Math.round((words * step + 1.5) * RATE))
  for (const w of all) for (let i = Math.round(w.start * RATE); i < w.end * RATE; i++) data[i] = Math.sin(i / 20) * 0.3
  const file = join(home, 'note.wav')
  writeWav(file, { rate: RATE, data })
  return { sample: file, transcript: all }
}
const agreedAt = '2026-12-27T00:00:00.000Z'

test('signs, tags and wild tone words never reach the engine', () => {
  assert.equal(speakable('[clear, confident] Hi (really) there'), '[clear, confident] Hi, really, there')
  assert.equal(speakable('[whisper] Come [laughs] closer <shouting>now</shouting> <|speaker:1|>**please** 🎉'), 'Come closer now please')
  assert.equal(speakable('(warm) We are #1'), 'warm, We are number 1')
  assert.equal(spokenText('[curious] So she types it.'), 'So she types it.')
})

test('the same words count as the same, however they are spelled', () => {
  const same: [string, string][] = [
    ['She pays twenty five dollars, or 30%.', 'She pays $25 or thirty percent.'],
    ['It costs $19.99 in twenty twenty six.', 'It costs nineteen dollars and ninety nine cents in 2026.'],
    ['One hundred and five people came first.', '105 people came 1st.'],
    ["It's Maya's homemade colour.", 'It is Mayas home made color'],
    ['Then Maya can’t go to velodive.com at 3 p.m.', 'Then Maia cannot go to velodive dot com at 3pm.'],
    ['We asked Klaviyo for 1,500 names.', 'We asked Claviyo for fifteen hundred names'],
  ]
  for (const [a, b] of same) assert.deepEqual(checkWords(a, say(b)).notes, [], `${a} / ${b}`)
})

test('wrong, missing and added words are found', () => {
  assert.deepEqual(checkWords('My name is Ali and I can go.', say('My name is Ollie and I can go')).notes, ['ali -> ollie'])
  assert.deepEqual(checkWords('It is free for you.', say('It is for you')).notes, ['missing: free'])
  assert.deepEqual(checkWords('It is free.', say('Hello it is free')).notes, ['added: hello'])
  assert.equal(checkWords('You can copy it.', say("You can't copy it")).ok, false)
  assert.equal(checkWords('She sells 25 cakes.', say('She sells 26 cakes')).ok, false)
})

test('the words keep the spelling of the script and the times that were heard', () => {
  const { words } = checkWords('[calm] Her homemade cookies cost $25 — each.', say('Her home made cookies cost twenty five dollars each'))
  assert.deepEqual(words.map(w => w.text), ['Her', 'homemade', 'cookies', 'cost', '$25', 'each.'])
  assert.deepEqual(words.map(w => Number(w.start.toFixed(1))), [0, 0.4, 1.2, 1.6, 2, 3.2])
  assert.ok(Math.abs(words[1]!.end - 1.12) < 1e-9)
})

test('other languages: Japanese by letter, German numbers either way', () => {
  assert.equal(checkWords('今日はジムに行きました。', [{ i: 0, text: '今日は', start: 0, end: 1 }, { i: 1, text: 'ジムに行きました', start: 1, end: 2 }], 'ja').ok, true)
  assert.equal(checkWords('Das kostet 25 Euro.', say('Das kostet fünfundzwanzig Euro'), 'de').ok, true)
  assert.equal(checkWords('Das kostet 25 Euro.', say('Das kostet 25 Dollar'), 'de').ok, false)
})

test('nothing is made without a yes, and the yes keeps its time and its words', async () => {
  assert.equal((await call('GET', '/v1/voice')).voice.state, 'off')
  await assert.rejects(v.makeSpeaker({ ...note(60), agreedAt: '' }), /without a yes/)
  assert.equal((await call('POST', '/v1/voice', { agreed: 'yes' })).status, 400)
  assert.equal((await call('POST', '/v1/voice', { agreed: true })).voice.state, 'none')
  assert.equal(calls.length, 0)
  const yes = v.agreed()!
  assert.ok(Date.now() - Date.parse(yes.agreedAt) < 5000)
  assert.equal(yes.what, v.ASK.voicestudio)
  assert.equal((await fetch(`${url(server)}/v1/voice`)).status, 401)
})

test('the first note makes the voice, and forgetting it removes it everywhere', async () => {
  await assert.rejects(v.makeSpeaker({ ...note(20), agreedAt }), /at least 12 seconds/)
  const s = await v.makeSpeaker({ ...note(100), agreedAt })
  const sent = calls.find(c => c.path === '/profiles')!.body
  assert.ok(sent.includes('audiocpp-drama3') && /word\d+/.test(sent))
  assert.equal(s.profile, 'new1')
  const long = readWav(join(home, 'voice', 'sample.wav'))
  assert.ok(long.data.length / long.rate >= 12 && long.data.length / long.rate <= 25.5)
  const { voice } = await call('GET', '/v1/voice')
  assert.deepEqual([voice.state, voice.engine, voice.made], ['ready', 'voicestudio', s.made])
  assert.equal((await call('DELETE', '/v1/voice')).voice.state, 'off')
  assert.ok(calls.some(c => c.method === 'DELETE' && c.path === '/profiles/new1'))
  assert.ok(!existsSync(join(home, 'voice', 'sample.wav')) && !v.agreed())
})

test('a voice that VoiceStudio already had is offered, taken, and never deleted there', async () => {
  offered = true
  await v.agree()
  assert.deepEqual((await v.voiceState()).offer, { profile: 'old1', name: 'Sam' })
  assert.throws(() => v.takeVoice({ profile: 'old1', name: 'Sam', agreedAt: '' }), /without a yes/)
  v.takeVoice({ profile: 'old1', name: 'Sam', agreedAt })
  assert.equal((await v.voiceState()).state, 'ready')
  await v.forgetSpeaker()
  assert.equal(calls.length, 0)
})

test('forgetting while it is being made leaves nothing behind', async () => {
  let go = () => {}
  slow = new Promise(r => (go = r))
  const made = v.makeSpeaker({ ...note(100), agreedAt })
  while (!calls.length) await new Promise(r => setTimeout(r, 10))
  assert.equal((await v.voiceState()).state, 'making')
  const failed = assert.rejects(made)
  await v.forgetSpeaker()
  go()
  await failed
  assert.equal(v.speaker(), null)
})

test('a voice that can’t be deleted right now is deleted later', async () => {
  await v.makeSpeaker({ ...note(100), agreedAt })
  open = false
  assert.equal((await v.forgetSpeaker()).gone, false)
  open = true
  calls = []
  await v.voiceState()
  for (let k = 0; k < 50 && existsSync(join(home, 'voice', 'to-delete.json')); k++) await new Promise(r => setTimeout(r, 20))
  assert.ok(calls.some(c => c.path === '/profiles/new1') && !existsSync(join(home, 'voice', 'to-delete.json')))
})

test('Fish Audio only with a key, privately, and only after a yes to Fish Audio', async () => {
  await v.agree()
  closeStudio()
  const without = await v.voiceState()
  assert.equal(without.state, 'unavailable')
  assert.ok(without.reason)
  process.env.FISH_AUDIO_API_KEY = 'secret-key'
  const now = (await call('GET', '/v1/voice')).voice
  assert.deepEqual([now.state, now.engine, now.ask], ['off', 'fish', v.ASK.fish])
  await v.agree()
  const s = await v.makeSpeaker({ ...note(100), agreedAt })
  assert.deepEqual([s.engine, s.profile], ['fish', 'fish1'])
  const made = calls.find(c => c.path === '/model')!
  assert.match(made.body, /name="visibility"\r\n\r\nprivate/)
  assert.equal(made.headers.authorization, 'Bearer secret-key')
  assert.ok(!readFileSync(join(home, 'voice', 'speaker.json'), 'utf8').includes('secret'))
  const r = await v.speak({ dir: mkdtempSync(join(home, 'fish-')), parts: ['One two three four five six seven eight.'], speaker: s, hear: (async () => ({ words: say('One two three four five six seven eight') })) as never })
  assert.equal(r.heard.words.length, 8)
  const spoke = calls.find(c => c.path === '/v1/tts')!
  assert.equal(spoke.headers.model, 'drama-3')
  await v.forgetSpeaker()
  assert.ok(calls.some(c => c.method === 'DELETE' && c.path === '/model/fish1'))
})

test('in the cloud studio everybody has a voice of their own', async () => {
  v.takeVoice({ profile: 'p1', name: 'A', agreedAt, owner: 'user-a' })
  assert.equal(v.speaker('user-b'), null)
  assert.equal(v.speaker(), null)
  assert.equal(v.speaker('user-a')!.profile, 'p1')
})

test('a wrong take is spoken again, and the finished voice is dry, level and on time', async () => {
  const s = v.takeVoice({ profile: 'old1', name: 'Sam', agreedAt })
  const dir = mkdtempSync(join(home, 'say-'))
  const text = '(Every) small shop needs one good name.'
  let heard = 0
  const seen: number[] = []
  const hear = (async (o: { file: string }) => {
    const { data, rate } = readWav(o.file)
    seen.push(data.length / rate)
    return { words: say(++heard === 1 ? 'Every small shop needs good name' : 'Every small shop needs one good name', 0.1, 0.36) }
  }) as never
  const steps: string[] = []
  const r = await v.speak({ dir, parts: [text, '...', 'And that is really all there is.'], tone: 'confident', speaker: s, onPart: (a, b) => steps.push(`${a}/${b}`), hear: (async (o: never) => (heard < 2 ? (hear as (o: never) => unknown)(o) : { words: say('And that is really all there is', 0.1, 0.36) })) as never })
  assert.deepEqual(steps, ['1/2', '2/2'])
  const said = calls.filter(c => c.path === '/generate')
  assert.equal(said.length, 3)
  assert.match(said[0]!.body, /name="text"\r\n\r\n\[confident\] Every, small shop/)
  // 8 sounds of 0.4 s with a second of nothing in the middle, 1.12 times as fast: the second is gone.
  assert.ok(seen[0]! > 2.6 && seen[0]! < 3.2, String(seen[0]))
  assert.deepEqual(r.heard.words.map(w => w.i), r.heard.words.map((_, k) => k))
  assert.equal(r.heard.words.map(w => w.text).join(' '), 'Every, small shop needs one good name. And that is really all there is.')
  assert.ok(Math.abs(r.heard.words[7]!.start - (seen[0]! + 0.3 + 0.1)) < 0.03, `${r.heard.words[7]!.start} after ${seen[0]}`)
  const p = await probe(r.file)
  assert.ok(Math.abs(p.duration - r.heard.seconds) < 0.03)
  assert.equal(readWav(r.file).rate, 48_000)
  const level = await loudness(r.file)
  assert.ok(Math.abs(level.lufs + 16) < 0.6 && level.peak <= -1.3, JSON.stringify(level))
  // The same script again costs nothing.
  calls = []
  await v.speak({ dir, parts: [text], tone: 'confident', speaker: s })
  assert.equal(calls.length, 0)
})

test('a voice that keeps saying something else is not used', async () => {
  const s = v.takeVoice({ profile: 'old1', name: 'Sam', agreedAt })
  await assert.rejects(v.speak({ dir: mkdtempSync(join(home, 'bad-')), parts: ['One two three four five six.'], speaker: s, hear: (async () => ({ words: say('Something else was said here today') })) as never }), /words right/)
  assert.equal(calls.length, 3)
})

/** Two models lie on this Mac, tiny ones, and a stand-in for the program that runs them. */
function withModels(): void {
  Object.assign(models.pretend, { memoryGB: 48, macos: '27.2' })
  process.env.YAPPERBOARD_VOICE_PROGRAM = join(import.meta.dirname, 'voice-stand-in.ts')
  for (const id of ['voxcpm2', 'zonos3'] as const) {
    models.MODELS[id].files = [{ name: 'model.gguf', bytes: 3, sha256: '' }]
    mkdirSync(join(home, 'voice-models', id), { recursive: true })
    writeFileSync(join(home, 'voice-models', id, 'model.gguf'), 'abc')
  }
  writeFileSync(join(home, 'voice-models', 'say.wav'), sound(8))
}

test('a model on this Mac: asked first, then made from a note, and nothing leaves the computer', async () => {
  withModels()
  models.chooseVoiceModel('zonos3')
  // VoiceStudio is open too, but this is what somebody has chosen.
  offered = true
  const { voice } = await call('GET', '/v1/voice')
  assert.deepEqual([voice.state, voice.engine, voice.ask], ['off', 'local', v.ASK.local])
  assert.match(v.ASK.local, /stays on this computer/)
  assert.equal((await call('POST', '/v1/voice', { agreed: true })).voice.state, 'none')
  await assert.rejects(v.makeSpeaker({ ...note(20), agreedAt }), /at least 12 seconds/)
  const s = await v.makeSpeaker({ ...note(100), agreedAt })
  assert.deepEqual([s.engine, v.speaker()!.id, (await call('GET', '/v1/voice')).voice.state], ['local', s.id, 'ready'])
  const mine = join(home, 'voice', 'local', s.profile)
  assert.match(readFileSync(join(mine, 'words.txt'), 'utf8'), /^word\d+ word\d+/)
  assert.ok(readWav(join(mine, 'sample.wav')).data.length > 12 * RATE && !existsSync(join(home, 'voice', 'sample.wav')))
  assert.equal(calls.length, 0)
  // Without a model there is no voice, and the phone can say whose is missing.
  open = false
  closeStudio()
  models.chooseVoiceModel(null)
  const gone = await v.voiceState()
  assert.deepEqual([gone.state, gone.name], ['unavailable', 'My voice'])
  assert.deepEqual(await v.forgetSpeaker(), { gone: true })
  assert.ok(!existsSync(mine) && !v.agreed())
})

test('whoever already had a voice keeps it until a note has made the new one, and finds it again', async () => {
  withModels()
  v.takeVoice({ profile: 'old1', name: 'Sam', agreedAt })
  assert.equal(await v.otherEngine(), 'voicestudio')
  models.chooseVoiceModel('zonos3')
  assert.deepEqual([v.speaker(), v.speaksNow()!.profile], [null, 'old1'])
  const now = await v.voiceState()
  // The same yes: both copies stay on this computer.
  assert.deepEqual([now.state, now.engine, now.agreedAt, now.offer], ['none', 'local', agreedAt, null])
  const quiet = console.error
  console.error = () => {}
  assert.equal((await v.makeSpeaker({ ...note(20), agreedAt })).profile, 'old1')
  closeStudio()
  await assert.rejects(v.makeSpeaker({ ...note(20), agreedAt }), /at least 12 seconds/)
  console.error = quiet
  const s = await v.makeSpeaker({ ...note(100), agreedAt })
  assert.deepEqual([s.engine, s.name, v.speaksNow()!.id, await v.otherEngine()], ['local', 'Sam', s.id, 'voicestudio'])
  // A voice belongs to a person, not to a model.
  models.chooseVoiceModel('voxcpm2')
  assert.equal(v.speaker()!.id, s.id)
  models.chooseVoiceModel(null)
  assert.equal(v.speaker()!.profile, 'old1')
  await v.forgetSpeaker()
  assert.ok(!existsSync(join(home, 'voice', 'local', s.profile)))
  assert.equal(calls.length, 0)
})

test('a model on this Mac is heard again too, and another model speaks everything anew', async () => {
  withModels()
  models.chooseVoiceModel('zonos3')
  const s = await v.makeSpeaker({ ...note(100), agreedAt })
  const dir = mkdtempSync(join(home, 'local-'))
  let heard = 0
  const hear = (async () => ({ words: say(++heard === 1 ? 'Every small shop needs good name' : 'Every small shop needs one good name', 0.1, 0.36) })) as never
  const once = () => v.speak({ dir, parts: ['Every small shop needs one good name.'], tone: 'warm', speaker: s, hear })
  const first = await once()
  assert.deepEqual([first.heard.words.length, first.credit], [7, null])
  const asked = () => readFileSync(join(home, 'voice-models', 'asked.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l) as { input?: string }).filter(x => x.input).map(x => x.input)
  assert.deepEqual(asked(), Array(2).fill('Every small shop needs one good name.'))
  await once()
  assert.equal(asked().length, 2)
  models.chooseVoiceModel('voxcpm2')
  await once()
  assert.equal(asked().length, 3)
  await models.stopVoiceProgram()
})

test('a take is as fast as the person, and never much faster than it was spoken', () => {
  const tone = (seconds: number) => ({ rate: RATE, data: Float32Array.from({ length: seconds * RATE }, (_, i) => 0.3 * Math.sin((i / RATE) * 2 * Math.PI * 180)) })
  const text = 'x'.repeat(90)
  const own = f.paceOf(text, tone(6))
  assert.ok(Math.abs(own - 15) < 0.5, String(own))
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.02, `${a} instead of ${b}`)
  near(f.tempoFor(text, tone(6), own), 1)
  near(f.tempoFor(text, tone(5), own), 5 / 6)
  // The slow ones get the pace that all studio voices have had so far.
  assert.equal(f.tempoFor(text, tone(8), own), f.PACE)
  // It never sounds like another person.
  assert.equal(f.tempoFor(text, tone(4), own * 0.5), 0.8)
  // Two words say little, and signs or another language nothing.
  assert.ok(f.tempoFor('x'.repeat(15), tone(0.5), own) > 0.9)
  assert.deepEqual([f.tempoFor('?!', tone(1), own), f.tempoFor(text, tone(5), 0)], [1, 1])
})

test('the switch travels with the video', async () => {
  const video = (id: string, more: object) => call('POST', '/v1/videos', { id, styleChoice: 'auto', seconds: 12, files: [{ name: 'voice.m4a', kind: 'voice', bytes: 5 }], ...more })
  assert.equal((await video('voice-off-1', { aiVoice: false })).video.aiVoice, false)
  assert.equal((await video('voice-on-1', { aiVoice: true })).video.aiVoice, true)
  assert.ok(!('aiVoice' in (await video('voice-none-1', { aiVoice: 'maybe' })).video))
})
