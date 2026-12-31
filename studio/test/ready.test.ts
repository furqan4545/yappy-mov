// Whether the phone may record: only when this computer has everything a video needs.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'

const home = mkdtempSync(join(tmpdir(), 'yap-ready-'))
process.env.YAPPERBOARD_HOME = home
const { judge, notReady, startAt, stepsOf } = await import('../src/ready.ts')
const { BRAINS } = await import('../src/brain.ts')
const { makeServer } = await import('../src/server.ts')
const { Store } = await import('../src/store.ts')
const { Runner } = await import('../src/runner.ts')
const { loadToken } = await import('../src/config.ts')
const { signature } = await import('../src/auth.ts')
import type { BrainId, BrainInfo, BrainState, Tested } from '../src/brain.ts'
import type { Ready } from '../src/ready.ts'
import type { Setup } from '../src/setup.ts'

const mac = (shares = [1, 1, 1], more: Partial<Setup> = {}, problem: string | null = null): Setup =>
  ({ claude: 'ready', asked: true, parts: shares.map((share, k) => ({ id: ['hear', 'draw', 'music'][k], bytes: 100, share, done: share === 1, problem: share === 1 ? null : problem })), ...more }) as unknown as Setup
const thinks = (chosen: BrainId, about: Partial<BrainInfo> = {}, more: { claudeKey?: boolean; program?: string | null; plan?: string } = {}): BrainState =>
  ({ chosen, claudeKey: !!more.claudeKey, accounts: { claude: { program: more.program === undefined ? 'Claude Code' : more.program, plan: more.plan ?? null } }, brains: Object.entries(BRAINS).map(([id, b]) => ({ id, ...b, can: 'yes', why: null, tested: null, testing: false, ...(id === chosen ? about : {}) })) }) as unknown as BrainState
const missing = (s: Setup, b: BrainState) => stepsOf(s, b).filter(x => !x.done).map(x => `${x.id}: ${x.text}`)

test('everything is there: nothing is missing', () => {
  assert.deepEqual(missing(mac(), thinks('opus')), [])
  // What can only be known by asking the model isn't held against anybody.
  assert.deepEqual(missing(mac(), thinks('fable', { can: 'unknown' })), [])
})

test('each thing that is missing is said in words for the phone', () => {
  assert.deepEqual(missing(mac([0, 0, 0], { asked: false }), thinks('opus')), ['tools: Press Download in Yappy on your Mac.'])
  assert.deepEqual(missing(mac([1, 0.5, 0.31]), thinks('opus')), ['tools: Downloading, 60%'])
  assert.deepEqual(missing(mac([1, 1, 0.999]), thinks('opus')), ['tools: Downloading, 99%'])
  assert.deepEqual(missing(mac([1, 0.5, 1], {}, 'The drawing tool couldn’t be downloaded. Check the internet connection and try again.'), thinks('opus')), ['tools: A download didn’t work. Your Mac tries again by itself. Check its internet.'])
  const none = { can: 'no' as const, why: 'Needs Claude Code on this Mac.' }, out = { can: 'no' as const, why: 'Claude is signed out. Sign in under Accounts, or use a key.' }
  assert.deepEqual(missing(mac(undefined, { claude: 'none' }), thinks('opus', none, { program: null })), ['ai: Nothing chosen yet.'])
  assert.deepEqual(missing(mac(undefined, { claude: 'installing' }), thinks('opus', none, { program: null })), ['ai: Claude is being installed.'])
  assert.deepEqual(missing(mac(undefined, { claude: 'signingIn' }), thinks('opus', out)), ['ai: Finish signing in, in the browser on your Mac.'])
  assert.deepEqual(missing(mac(undefined, { claude: 'signedOut' }), thinks('opus', out)), ['ai: Claude is signed out.'])
  assert.deepEqual(missing(mac(), thinks('opus', { can: 'no', why: 'Your Claude plan is Free, and Claude Code needs Pro or higher.' }, { plan: 'Free' })), ['ai: Your Claude plan is Free. Videos need Claude Pro or Max.'])
  assert.deepEqual(missing(mac(), thinks('astra', { can: 'no', why: 'Your ChatGPT plan is Free, and GPT-6.3 Astra needs Plus or higher.' })), ['ai: Your ChatGPT plan is Free, and GPT-6.3 Astra needs Plus or higher.'])
  assert.deepEqual(missing(mac([1, 0.5, 1], {}, 'There is not enough free space on this Mac.'), thinks('opus')), ['tools: There is not enough free space on your Mac.'])
  assert.deepEqual(missing(mac(), thinks('astra', { can: 'no', why: 'Needs OpenAI’s Codex on this Mac.' })), ['ai: GPT-6.3 Astra needs OpenAI’s Codex on your Mac.'])
  assert.deepEqual(missing(mac(undefined, { claude: 'signedOut' }), thinks('deepseek', { can: 'no', why: 'Needs a key from DeepSeek or OpenRouter. Put it in under Accounts.' })), ['ai: DeepSeek V4.1 Flash needs a key from DeepSeek or OpenRouter.'])
  assert.deepEqual(missing(mac(), thinks('sonnet', { can: 'no', why: 'There is no money left on your OpenRouter account.' }, { claudeKey: true })), ['ai: There is no money left on your OpenRouter account.'])
})

test('somebody with DeepSeek or ChatGPT needs no Claude plan', () => {
  assert.deepEqual(missing(mac(undefined, { claude: 'signedOut' }), thinks('deepseek')), [])
  assert.deepEqual(missing(mac(undefined, { claude: 'none' }), thinks('astra', {}, { program: null })), [])
})

test('a model that was tried and can’t do the work counts as missing, one that only didn’t answer doesn’t', () => {
  const tried = (id: string, problem: string): Tested => ({ at: 1, ok: false, seconds: 3, usd: null, model: null, problem, checks: [{ id: 'program', ok: true, text: '' }, { id: id as 'sees', ok: false, text: '' }, { id: 'shape', ok: null, text: '' }] })
  assert.deepEqual(missing(mac(), thinks('sonnet', { tested: tried('sees', 'Claude Sonnet 5.6 answers, but can’t see pictures well enough to check a video. Try the test again, or choose another model.') })), ['ai: Claude Sonnet 5.6 answers, but can’t see pictures well enough to check a video.'])
  assert.deepEqual(missing(mac(), thinks('sonnet', { tested: tried('answer', 'Claude Sonnet 5.6 didn’t answer.') })), [])
  assert.deepEqual(missing(mac(), thinks('fable', { tested: { ...tried('answer', 'Claude Fable 5.2 needs paid usage credits now, and there are none on your Claude account. Choose another model.'), stays: true } })), ['ai: Claude Fable 5.2 needs paid usage credits now, and there are none on your Claude account.'])
})

test('nobody is locked out right after the start, or because one look went wrong', () => {
  const good = stepsOf(mac(), thinks('opus')), bad = stepsOf(mac(), thinks('opus', { can: 'no', why: 'Claude is signed out.' }))
  startAt(1_000_000)
  // The accounts were not looked at yet, then the key isn't there yet. After that it is really missing.
  assert.equal(judge(good, false, 1_000_100), null)
  assert.equal(judge(bad, true, 1_002_000), null)
  assert.equal(judge(bad, true, 1_021_000), false)
  assert.equal(judge(good, true, 1_030_000), true)
  // It was fine a moment ago.
  assert.equal(judge(bad, true, 1_100_000), null)
  assert.equal(judge(good, true, 1_105_000), true)
  assert.equal(judge(bad, true, 1_200_000), null)
  assert.equal(judge(bad, true, 1_214_000), null)
  assert.equal(judge(bad, true, 1_216_000), false)
  assert.equal(judge(good, true, 1_217_000), true, 'and it opens at once')
})

// ---------------------------------------------------------------- what the phone gets to hear

const token = loadToken(), store = new Store()
let now: Ready = { ready: true, steps: [] }
const added: string[] = []
const runner = new Runner(store, { parallel: 1, forget: false })
runner.add = id => void added.push(id)
const server = makeServer({ store, runner, token, readiness: () => now })
let base = '', k = 0
before(async () => {
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => (server.closeAllConnections(), server.close(), rmSync(home, { recursive: true, force: true })))
async function ask(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const { createHash } = await import('node:crypto')
  const text = body === undefined ? undefined : JSON.stringify(body), sum = text === undefined ? '-' : createHash('sha256').update(text).digest('hex')
  const t = String(Math.floor(Date.now() / 1000)), n = `r${k++}`.padEnd(24, 'z')
  const r = await fetch(`${base}${path}`, { method, body: text, headers: { authorization: `Yap t=${t},n=${n},b=${sum},s=${signature(token, method, path, t, n, sum)}`, ...(text ? { 'content-type': 'application/json' } : {}) } })
  return { status: r.status, body: await r.json() }
}
const video = (id: string, more = {}) => ({ id, styleChoice: 'auto', seconds: 12, files: [{ name: 'voice.m4a', kind: 'voice', bytes: 10 }], ...more })

test('the phone hears with every hello whether this computer is ready, and what is missing', async () => {
  now = { ready: false, steps: [{ id: 'tools', done: true, text: 'Ready' }, { id: 'ai', done: false, text: 'Claude is signed out.' }] }
  assert.deepEqual((await ask('GET', '/v1/hello')).body, { ok: true, firstVideo: false, ...now })
})

test('until then no recording is taken, but the story of the setup is, and what waits goes through later', async () => {
  now = { ready: false, steps: [{ id: 'tools', done: true, text: 'Ready' }, { id: 'ai', done: false, text: 'Claude is signed out.' }] }
  const no = await ask('POST', '/v1/videos', video('video-early-1'))
  // 409: the phone keeps it and asks again by itself.
  assert.deepEqual([no.status, no.body.error, no.body.message], [409, 'not_ready', 'Finish the setup in Yappy on your Mac. Claude is signed out.'])
  assert.equal(store.get('video-early-1'), undefined)
  assert.equal((await ask('POST', '/v1/videos', video('video-story-1', { first: true, styleChoice: 'explainer' }))).status, 200)
  // It can't be said yet: nobody is stopped for that.
  now = { ready: null, steps: now.steps }
  assert.equal((await ask('POST', '/v1/videos', video('video-early-2'))).status, 200)
  // Tried again while it is missing: it waits too, and nothing is thrown away.
  store.update('video-early-2', { state: 'failed', files: [{ name: 'voice.m4a', kind: 'voice', bytes: 10, received: true }] })
  now = { ready: false, steps: now.steps }
  assert.equal((await ask('POST', '/v1/videos/video-early-2/retry', {})).status, 409)
  assert.deepEqual(added, [])
  now = { ready: true, steps: [] }
  assert.equal((await ask('POST', '/v1/videos', video('video-early-1'))).status, 200)
  assert.equal((await ask('POST', '/v1/videos/video-early-2/retry', {})).status, 200)
  assert.deepEqual(added, ['video-early-2'])
  assert.equal(notReady([{ id: 'ai', done: false, text: 'Claude is signed out.' }]), 'Finish the setup in Yappy on your Mac. Claude is signed out.')
})
