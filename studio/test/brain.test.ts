// Which model makes the videos: the choice, the accounts, the key, and what becomes of everything that can go wrong. Nothing here asks a
// real model: Claude Code and Codex are played by a small program, and DeepSeek by a server on this computer (brain-stand-in.ts).
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { standIn, type StandIn } from './brain-stand-in.ts'

const home = (process.env.YAPPERBOARD_HOME = mkdtempSync(join(tmpdir(), 'yap-brain-')))
const work = mkdtempSync(join(tmpdir(), 'yap-brain-work-'))
const { which } = await import('../src/exec.ts')
const realClaude = which('claude')
const { BRAINS, accountChanged, brainState, chooseBrain, chosenBrain, effortFor, modelName, setKey, testBrain, useInstead } = await import('../src/brain.ts')
const { ClaudeError, askBrain, askClaude, claudeAccount, cleanEnv, formIn, older } = await import('../src/pipeline/claude.ts')
const { codexAccount, loose, strict } = await import('../src/pipeline/codex.ts')
const { atRouter, claudeBalance, deepseekAt, fit, keepClaudeKey, openDoor } = await import('../src/pipeline/deepseek.ts')
const { newNumber, numberPicture } = await import('../src/pipeline/brain-test-tools.ts')
const { misfit } = await import('../src/pipeline/api.ts')
const { wantSchema } = await import('../src/pipeline/plan.ts')
const { loadPageKey } = await import('../src/config.ts')
const { makePage } = await import('../src/page.ts')
const { makeServer } = await import('../src/server.ts')
const { Runner, plain } = await import('../src/runner.ts')
const { Store } = await import('../src/store.ts')

// ---------------------------------------------------------------------------------------------- the ones who play along

/** Plays Claude Code or Codex. What it does stands in FAKE, and what it was started with is written into a file. */
const actor = (name: string, code: string): string => {
  const file = join(work, name)
  writeFileSync(file, `#!${process.execPath}\nconst fs=require('fs'),a=process.argv.slice(2),how=JSON.parse(process.env.FAKE??'{}');const say=o=>process.stdout.write(JSON.stringify(o)+'\\n');\n${code}`)
  chmodSync(file, 0o755)
  return file
}
const started = (): { args: string[]; env: Record<string, string>; prompt: string } => JSON.parse(readFileSync(join(work, 'started.json'), 'utf8')) as never
const note = `fs.writeFileSync(${JSON.stringify(join(work, 'started.json'))},JSON.stringify({args:a,env:process.env,prompt:fs.readFileSync(0,'utf8')}));`
const fakeClaude = actor('claude', `
if (a[0] === '--version') { console.log((how.version ?? '2.1.360') + ' (Claude Code)'); process.exit() }
if (a[0] === 'auth') { say({ loggedIn: true, authMethod: 'claude.ai', email: 'somebody@example.com', ...how.status }); process.exit() }
${note}
const model = how.model ?? a[a.indexOf('--model') + 1]
say({ type: 'system', subtype: 'init', model, mcp_servers: how.kit ? [{ name: how.kit, status: 'connected' }] : [] })
if (how.error) { say({ type: 'assistant', error: how.code, message: { model: '<synthetic>', content: [{ type: 'text', text: how.error }] } }); say({ type: 'result', subtype: 'success', is_error: true, result: how.error }); process.exit(1) }
say({ type: 'assistant', message: { model, content: [{ type: 'text', text: 'Hello' }] } })
if (how.slow) setTimeout(() => {}, 60000)
else say({ type: 'result', subtype: 'success', is_error: false, result: 'Hello', num_turns: 3, total_cost_usd: 0.02, modelUsage: how.usage ?? { [model]: { outputTokens: 50 } } })
`)
const fakeCodex = actor('codex', `
if (a[0] === '--version') { console.log('codex-cli ' + (how.version ?? '0.181.0')); process.exit() }
if (a[0] === 'app-server') {
  require('readline').createInterface({ input: process.stdin }).on('line', l => { const m = JSON.parse(l)
    if (m.method === 'initialize') say({ id: m.id, result: {} })
    if (m.method === 'account/read') say({ id: m.id, result: { account: how.plan === null ? null : { type: 'chatgpt', email: 'somebody@example.com', planType: how.plan ?? 'plus' } } })
    if (m.method === 'model/list') say({ id: m.id, result: { data: (how.models ?? ['gpt-6.3-astra', 'gpt-6-luna']).map(model => ({ model })) } })
    if (m.method === 'account/rateLimits/read') say({ id: m.id, result: { rateLimits: { primary: { usedPercent: 12.4 } } } })
  }).on('close', () => process.exit())
} else {
  ${note}
  if (how.stderr) { console.error(how.stderr); process.exit(1) }
  say({ type: 'thread.started' }); say({ type: 'turn.started' }); say({ type: 'error', message: 'Reconnecting... 1/5' })
  for (const e of how.events ?? []) say(e)
  if (how.slow) setTimeout(() => {}, 60000)
  else if (how.failed) { say({ type: 'turn.failed', error: { message: how.failed } }); process.exit(1) }
  else { say({ type: 'item.completed', item: { type: 'agent_message', text: how.text ?? 'Hello' } }); say({ type: 'turn.completed', usage: {} }) }
}
`)
const play = (how: object) => void (process.env.FAKE = JSON.stringify(how))
const fails = (kind: string, words: RegExp) => (e: unknown) => {
  assert.ok(e instanceof ClaudeError, String(e))
  assert.equal(e.kind, kind, e.message)
  assert.match(e.message, words)
  return true
}
const task = { dir: work, prompt: 'Say hello.', system: 'Be short.' }
beforeEach(() => {
  process.env.YAPPERBOARD_CLAUDE = fakeClaude
  process.env.YAPPERBOARD_CODEX = fakeCodex
  play({})
})

// ---------------------------------------------------------------------------------------------- the choice

test('Opus as hard as it is good for, until somebody chooses otherwise, and that is still known after a restart', () => {
  assert.deepEqual(chosenBrain(), { id: 'opus', effort: 'xhigh' })
  chooseBrain('sonnet', 'medium')
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'brain.json'), 'utf8')), { chosen: 'sonnet', effort: 'medium', tested: {} })
  assert.deepEqual(chosenBrain(), { id: 'sonnet', effort: 'medium' })
  chooseBrain('opus', 'auto')
})

test('a model that doesn’t know the wish thinks a little harder, never less', () => {
  assert.deepEqual((['low', 'medium', 'high', 'xhigh', 'max', 'auto'] as const).map(e => effortFor('deepseek', e)), ['low', 'high', 'high', 'max', 'max', 'max'])
  assert.equal(effortFor('astra', 'auto'), 'xhigh')
  assert.equal(modelName('claude-opus-5-6-20261221'), 'Claude Opus 5.6')
  assert.equal(modelName('something-else'), 'something-else')
})

test('too old is told from new enough', () => {
  assert.ok(older('2.1.99', '2.1.321') && older('1.9.999', '2.1.321') && older('0.179.9', '0.180.0'))
  assert.ok(!older('2.1.321', '2.1.321') && !older('2.2.0', '2.1.321') && !older('10.0.0', '2.1.321') && !older(null, '2.1.321'))
})

// ---------------------------------------------------------------------------------------------- Claude

test('Claude Code is asked for the very model, without another one to fall back on, and with nothing of how somebody works with it', async () => {
  Object.assign(process.env, { CLAUDE_CODE_EFFORT_LEVEL: 'low', ANTHROPIC_MODEL: 'haiku', CLAUDE_CODE_USER_EMAIL: 'somebody@example.com', YAPPERBOARD_TOKEN: 't'.repeat(32) })
  const a = await askBrain('opus', 'xhigh', task)
  const { args, env, prompt } = started()
  assert.equal(a.model, 'claude-opus-5-6')
  assert.equal(prompt, 'Say hello.')
  assert.equal(args[args.indexOf('--model') + 1], 'claude-opus-5-6')
  assert.equal(args[args.indexOf('--effort') + 1], 'xhigh')
  assert.ok(!args.includes('--fallback-model'))
  assert.equal(env.CLAUDE_CODE_DISABLE_MODEL_ACCESS_FALLBACK, '1')
  for (const k of ['CLAUDE_CODE_EFFORT_LEVEL', 'ANTHROPIC_MODEL', 'CLAUDE_CODE_USER_EMAIL', 'YAPPERBOARD_TOKEN']) assert.equal(env[k], undefined, k)
  // Only a quick look may be done by Sonnet when the chosen one is busy, and not when Sonnet is the chosen one.
  await askBrain('opus', 'xhigh', { ...task, quick: true })
  assert.deepEqual(started().args.slice(-4), ['--effort', 'low', '--fallback-model', 'claude-sonnet-5-6'])
  await askBrain('sonnet', 'xhigh', { ...task, quick: true })
  assert.ok(!started().args.includes('--fallback-model'))
  delete process.env.YAPPERBOARD_TOKEN
})

test('somebody else who answers is stopped at the first word, and noticed at the end', async () => {
  play({ model: 'claude-sonnet-5-6', slow: true })
  const t = Date.now()
  await assert.rejects(askBrain('opus', 'xhigh', task), fails('model', /Opus 5\.6 didn’t answer, claude-sonnet-5-6 did/))
  assert.ok(Date.now() - t < 5000)
  play({ usage: { 'claude-opus-5-6': { outputTokens: 5 }, 'claude-opus-4-8': { outputTokens: 900 } } })
  await assert.rejects(askBrain('opus', 'xhigh', task), fails('model', /claude-opus-4-8 did most of the work/))
})

test('what goes wrong with Claude is one sentence that says what to do', async () => {
  const says = async (how: object, id: 'opus' | 'fable' = 'opus') => {
    play(how)
    return askBrain(id, 'xhigh', task).then(() => assert.fail(), (e: InstanceType<typeof ClaudeError>) => (assert.ok(e instanceof ClaudeError), `${e.kind}: ${plain(e)}`))
  }
  assert.match(await says({ error: "There's an issue with the selected model (claude-opus-5-6). It may not exist or you may not have access to it.", code: 'model_not_found' }), /^model: Your Claude account can’t use Claude Opus 5\.6\. Choose another model/)
  assert.match(await says({ error: 'Claude Fable 5.2 requires usage credits · /model to pick another model' }, 'fable'), /^model: Claude Fable 5\.2 needs paid usage credits/)
  assert.match(await says({ error: 'You’re out of usage credits. /model to switch models.' }), /^limit: Claude has hit its usage limit/)
  assert.match(await says({ error: 'Not logged in · Please run /login' }), /^login: Claude is signed out/)
  assert.match(await says({ error: 'Something odd in /Users/somebody' }), /^failed: Something went wrong while making the video/)
})

test('the plan is told when Claude Code tells it, and nobody who is on Free is sent into a wall', async () => {
  play({ status: { subscriptionType: 'max', planTier: 'max_20x' } })
  assert.equal((await claudeAccount()).plan, 'Max 20x')
  play({ status: { subscriptionType: 'pro' } })
  assert.equal((await claudeAccount()).plan, 'Pro')
  play({ status: {} })
  assert.deepEqual([(await claudeAccount()).plan, (await claudeAccount()).signedIn], [null, true])
  play({ version: '2.1.200' })
  assert.match((await claudeAccount()).old!, /2\.1\.200 on this Mac is too old/)
  play({ status: { subscriptionType: 'free' } })
  const t = await testBrain('opus')
  assert.equal(t.problem, 'Your Claude plan is Free, and Claude Code needs Pro or higher.')
  assert.deepEqual(t.checks.map(c => c.ok), [true, false, null, null, null, null])
  assert.equal(brainState().brains[0]!.can, 'no')
})

// ---------------------------------------------------------------------------------------------- Codex

test('Codex does the same job: our words, our tools, nothing else, and it tells what it is doing', async () => {
  const form = { type: 'object', additionalProperties: false, required: ['a'], properties: { a: { type: 'string' }, b: { type: 'string' } } }
  play({ text: '{"a":"x","b":null}', events: [{ type: 'item.started', item: { type: 'mcp_tool_call', server: 'kit', tool: 'write_scene', arguments: { id: 'scene2', html: '' } } }] })
  const heard: string[] = []
  const a = await askBrain('astra', 'xhigh', {
    ...task, system: 'Say "no" to\nnothing.', schema: form, kit: { command: 'node', args: ['kit.ts', 'a b.json'], env: { X: '1' } },
    onStart: (n, s) => heard.push(`start ${n} ${s}`), onTool: (n, i) => heard.push(`tool ${n} ${String(i.id)}`), onText: t => heard.push(t),
  })
  // Empty only because OpenAI wants every field filled in.
  assert.deepEqual(a.data, { a: 'x' })
  assert.deepEqual(heard, ['start write_scene scene2', 'tool write_scene scene2', '{"a":"x","b":null}'])
  assert.deepEqual([a.model, a.turns, a.costUsd], ['gpt-6.3-astra', 2, 0])
  const { args, env, prompt } = started()
  assert.equal(prompt, 'Say hello.')
  for (const x of ['--ephemeral', '--ignore-user-config', '--ignore-rules', '--no-subagents', 'developer_instructions="Say \\"no\\" to\\nnothing."', 'approval_policy="never"']) assert.ok(args.includes(x), x)
  for (const f of ['shell_tool', 'apps', 'plugins', 'memories']) assert.equal(args[args.indexOf(f) - 1], '--disable')
  assert.match(args.find(x => x.startsWith('mcp_servers.kit='))!, /"args"=\["kit\.ts","a b\.json"\],"env"=\{"X"="1"\}.*"required"=true/)
  assert.equal(env.YAPPERBOARD_TOKEN, undefined)
  assert.ok(!readdirSync(tmpdir()).some(f => f.startsWith('yap-codex-') && Date.now() - statSync(join(tmpdir(), f)).mtimeMs < 5000), 'the form is gone')
})

test('what goes wrong with ChatGPT is one sentence too', async () => {
  const go = () => askBrain('astra', 'xhigh', task)
  play({ failed: "The 'gpt-6.3-astra' model is not supported when using Codex with a ChatGPT account." })
  await assert.rejects(go(), fails('model', /Your ChatGPT plan can’t use GPT-6\.3 Astra, it needs Plus or higher/))
  play({ events: [{ type: 'item.completed', item: { type: 'error', message: 'model rerouted: gpt-6.3-astra -> gpt-6-luna (HighRiskCyberActivity)' } }], slow: true })
  await assert.rejects(go(), fails('model', /didn’t answer, gpt-6-luna did instead/))
  play({ stderr: 'Error: Not logged in. Run `codex login` or set CODEX_API_KEY.' })
  await assert.rejects(go(), fails('login', /ChatGPT is signed out/))
  play({ failed: "You've hit your usage limit. Try again at 5pm." })
  await assert.rejects(go(), fails('limit', /ChatGPT has hit its usage limit/))
  play({ stderr: 'Failed to create session: required MCP servers failed to initialize: kit' })
  await assert.rejects(go(), fails('failed', /drawing tools didn't start/))
})

test('stopping it stops everything it has started', async () => {
  play({ slow: true })
  const stop = new AbortController()
  setTimeout(() => stop.abort(), 400)
  const t = Date.now()
  await assert.rejects(askBrain('astra', 'low', { ...task, signal: stop.signal }), fails('cancelled', /Cancelled/))
  await assert.rejects(askBrain('opus', 'low', { ...task, timeoutMs: 400 }), fails('failed', /too long/))
  assert.ok(Date.now() - t < 6000)
  assert.throws(() => execFileSync('/usr/bin/pgrep', ['-f', join(work, 'c')]), 'nothing is left')
})

test('who has Astra is said by the list of models, and why not in one sentence', async () => {
  const a = await codexAccount()
  assert.deepEqual([a.program, a.version, a.signedIn, a.plan, a.detail], ['Codex', '0.181.0', true, 'Plus', '12% of it used'])
  play({ plan: 'free', models: ['gpt-6-luna'] })
  const t = await testBrain('astra')
  assert.equal(t.problem, 'Your ChatGPT plan is Free, and GPT-6.3 Astra needs Plus or higher.')
  assert.deepEqual([brainState().brains[3]!.can, brainState().brains[3]!.why], ['no', t.problem])
  play({ plan: null })
  assert.equal((await codexAccount()).signedIn, false)
  play({ version: '0.121.0' })
  assert.match((await codexAccount()).old!, /0\.121\.0 on this Mac is too old/)
})

test('signed in once more, or a key put in: what was said before doesn’t stand in the way', async () => {
  chooseBrain('opus', 'auto')
  // It didn't answer, and that goes by itself.
  play({ kit: 'kit', error: 'Claude AI usage limit reached', code: 'rate_limit' })
  assert.equal((await testBrain('opus')).stays, undefined)
  play({ kit: 'kit', error: 'Please run /login', code: 'authentication_failed' })
  const t = await testBrain('opus')
  assert.deepEqual([t.ok, t.stays], [false, true], JSON.stringify(t))
  assert.equal(brainState().brains[0]!.tested?.ok, false)
  play({})
  await accountChanged('claude')
  assert.equal(brainState().brains[0]!.tested, null)
  // The chosen one works: nothing is swapped.
  useInstead('astra')
  assert.equal(chosenBrain().id, 'opus')
  play({ status: { loggedIn: false } })
  await accountChanged('claude')
  assert.equal(brainState().brains[0]!.can, 'no')
  useInstead('astra')
  assert.equal(chosenBrain().id, 'astra')
  chooseBrain('opus', 'auto')
  play({})
  await accountChanged('claude')
})

test('a form becomes the kind OpenAI takes, and comes back as it was', () => {
  const form = { type: 'object', required: ['a', 'list'], properties: { a: { type: 'string' }, mood: { type: 'string', enum: ['x', 'y'] }, pick: { anyOf: [{ type: 'object', properties: { n: { type: 'integer' } }, required: [] }, { type: 'null' }] }, list: { type: 'array', items: { type: 'object', required: ['k'], properties: { k: { type: ['string', 'null'] }, note: { type: 'number' } } } } } }
  const s = strict(form) as { required: string[]; properties: Record<string, { type?: unknown; enum?: unknown; items?: { required: string[] } }> }
  assert.deepEqual(s.required, ['a', 'mood', 'pick', 'list'])
  assert.deepEqual([s.properties.mood!.type, s.properties.mood!.enum], [['string', 'null'], ['x', 'y', null]])
  assert.deepEqual(s.properties.list!.items!.required, ['k', 'note'])
  assert.deepEqual(loose(form, { a: 'x', mood: null, pick: null, list: [{ k: null, note: null }] }), { a: 'x', pick: null, list: [{ k: null }] })
  // The real ones have nothing that may be missing, so they stay what they are.
  assert.deepEqual(strict(wantSchema), wantSchema)
  assert.ok(form.properties.mood.type === 'string', 'the original is left alone')
})

// ---------------------------------------------------------------------------------------------- Claude with a key instead of a plan

test('a key from Anthropic or OpenRouter pays for Claude’s own models, and stays behind the door', async () => {
  const got: { url: string; key: string; body: { model?: string; provider?: unknown } }[] = []
  let status = 200
  const there = createServer(async (req, res) => {
    let text = ''
    for await (const d of req) text += d
    got.push({ url: req.url!, key: String(req.headers['x-api-key'] ?? req.headers.authorization), body: text ? JSON.parse(text) : {} })
    res.writeHead(req.url === '/v1/models?limit=1' ? status : 200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: { total_credits: 10, total_usage: 3.5 }, model: 'x' }))
  })
  await new Promise<void>(r => there.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${(there.address() as AddressInfo).port}`
  const old = { ...deepseekAt }
  Object.assign(deepseekAt, { router: url, claude: url })
  const through = async (pass?: string) => {
    const door = await openDoor('high', true)
    assert.ok(!JSON.stringify(door.env).includes('secret'), 'Claude Code never sees the key')
    const r = await fetch(`${door.env.ANTHROPIC_BASE_URL}/v1/messages?beta=true`, { method: 'POST', headers: { authorization: `Bearer ${pass ?? door.env.ANTHROPIC_AUTH_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'claude-opus-5-6', messages: [] }) })
    door.close()
    return r.status
  }
  try {
    keepClaudeKey('sk-ant-secret-1')
    assert.deepEqual([await through(), await through('wrong')], [200, 403])
    assert.deepEqual(got.map(g => [g.url, g.key, g.body.model]), [['/v1/messages', 'sk-ant-secret-1', 'claude-opus-5-6']])
    assert.deepEqual([(await claudeBalance()).available, ((status = 401), (await claudeBalance()).refused)], [true, true])
    got.length = 0
    keepClaudeKey('sk-or-secret-2')
    await through()
    assert.deepEqual(got.map(g => [g.url, g.key, g.body.model, g.body.provider]), [['/api/v1/messages', 'Bearer sk-or-secret-2', 'anthropic/claude-opus-5.6', { data_collection: 'deny' }]])
    assert.equal((await claudeBalance()).detail, '$6.50 left at OpenRouter')
    assert.deepEqual(['claude-sonnet-5-6', 'claude-haiku-5-5-20261001', 'claude-fable-5-2[1m]'].map(atRouter), ['anthropic/claude-sonnet-5.6', 'anthropic/claude-haiku-5.5', 'anthropic/claude-fable-5.2'])
  } finally {
    keepClaudeKey(null)
    Object.assign(deepseekAt, old)
    there.closeAllConnections()
    there.close()
  }
})

// ---------------------------------------------------------------------------------------------- DeepSeek, with the real Claude Code

let deepseek: StandIn
const OLD_URL = deepseekAt.url
before(async () => {
  deepseek = await standIn()
  deepseekAt.url = deepseek.url
})
after(() => (deepseek.close(), (deepseekAt.url = OLD_URL)))
const real = { skip: realClaude ? false : 'Claude Code isn’t on this computer' }
const FINE = { left: '4.20', status: 200, model: 'deepseek-flash', blind: false, form: 'tool', think: 0 } as const
const tryIt = async (how: Partial<StandIn['how']>, key = deepseek.key) => {
  process.env.YAPPERBOARD_CLAUDE = realClaude!
  Object.assign(deepseek.how, FINE, how)
  deepseek.asked.length = 0
  setKey(key)
  return testBrain('deepseek')
}

test('DeepSeek is tried for real through Claude Code, and the key is nowhere but on the way to DeepSeek', real, async () => {
  let seen = ''
  const look = setTimeout(() => (seen = execFileSync('/bin/ps', ['axeww', '-o', 'command='], { encoding: 'utf8', maxBuffer: 1e8 })), 1200)
  const t = await tryIt({ think: 900 })
  clearTimeout(look)
  assert.equal(t.problem, null, JSON.stringify(t))
  assert.equal(t.model, 'deepseek-flash')
  assert.ok(t.usd! > 0 && t.usd! < 0.01)
  assert.ok(seen.includes('deepseek-flash[1m]') && !seen.includes(deepseek.key), 'not in the list of running programs')
  for (const { body, headers } of deepseek.asked) {
    assert.equal(headers.authorization, `Bearer ${deepseek.key}`)
    assert.equal(headers['x-api-key'], undefined)
    assert.deepEqual([body.model, body.output_config?.effort, body.metadata], ['deepseek-flash', 'max', undefined])
  }
  const files = readdirSync(home, { recursive: true, encoding: 'utf8' }).map(f => join(home, f)).filter(f => statSync(f).isFile())
  assert.ok(files.length > 1 && files.every(f => !readFileSync(f).includes(deepseek.key)), 'not in a file')
  const s = brainState()
  assert.ok(!JSON.stringify(s).includes(deepseek.key))
  assert.equal(s.brains[4]!.tested?.ok, true)
  assert.deepEqual([s.accounts.deepseek.signedIn, s.accounts.deepseek.detail], [true, '$4.20 left'])
})

test('another key, or none, and the old test doesn’t count any more', real, async () => {
  setKey('sk-another-0123456789')
  assert.equal(brainState().brains[4]!.tested, null)
  setKey(null)
  assert.deepEqual([brainState().brains[4]!.can, brainState().brains[4]!.why], ['no', 'Needs a key from DeepSeek or OpenRouter. Put it in under Accounts.'])
  await assert.rejects(askBrain('deepseek', 'max', task), fails('login', /no key for DeepSeek/))
})

test('DeepSeek’s own ways to go wrong', real, async () => {
  assert.match((await tryIt({}, 'sk-wrong-0123456789')).problem!, /doesn’t accept this key/)
  assert.match((await tryIt({ left: '0.00' })).problem!, /no money left/)
  // It ran out in the middle.
  const empty = await tryIt({ status: 402 })
  assert.match(empty.problem!, /no money left/)
  assert.equal(empty.stays, true, 'that stays until somebody does something')
  const swapped = await tryIt({ model: 'claude-sonnet-5-6' })
  assert.deepEqual(swapped.checks.map(c => c.ok), [true, true, false, null, null, null])
  const blind = await tryIt({ blind: true })
  assert.deepEqual(blind.checks.map(c => c.ok), [true, true, true, true, true, false])
  assert.match(blind.problem!, /can’t see pictures/)
})

test('a form that comes as text or wrong the first time is still a form, and none is none', real, async () => {
  assert.equal((await tryIt({ form: 'text' })).problem, null)
  assert.equal((await tryIt({ form: 'wrong first' })).problem, null)
  const never = await tryIt({ form: 'never' })
  assert.deepEqual(never.checks.map(c => c.ok), [true, true, true, false, null, null])
  const form = { type: 'object', required: ['a'], properties: { a: { type: 'integer' } } }
  assert.deepEqual(formIn('Here: ```json\n{"a": 3}\n``` Bye.', form), { a: 3 })
  assert.equal(formIn('{"a": "3"}', form), undefined)
  assert.equal(formIn('nothing', form), undefined)
})

test('what DeepSeek refuses is put its way', () => {
  assert.deepEqual(fit({ thinking: { type: 'adaptive' }, tool_choice: { type: 'tool' }, metadata: { user_id: 'x' } }), { thinking: { type: 'adaptive' }, tool_choice: { type: 'auto' } })
  assert.deepEqual(fit({ thinking: { type: 'disabled' }, tool_choice: { type: 'tool' } }), { thinking: { type: 'disabled' }, tool_choice: { type: 'tool' } })
})

test('the picture of the test is a real one, another number every time', () => {
  const png = Buffer.from(numberPicture('23457').base64, 'base64')
  assert.deepEqual([...png.subarray(1, 4)], [...Buffer.from('PNG')])
  assert.match(newNumber(), /^[234579]{5}$/)
  assert.ok(new Set(Array.from({ length: 50 }, newNumber)).size > 40)
})

// ---------------------------------------------------------------------------------------------- the page, and who made it

test('the buttons of the settings window, and a key that never comes back', async t => {
  const store = new Store()
  const server = makeServer({ store, runner: new Runner(store, { parallel: 1, forget: false }), token: 'a'.repeat(32), local: makePage({ port: 1, store, status: () => ({ tunnel: null, claude: true, model: true, missing: [] }) }) })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  t.after(() => (server.closeAllConnections(), server.close()))
  const at = (path: string, k = loadPageKey()) => `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}${path.includes('?') ? '&' : '?'}k=${k}`
  const press = async (what: string, body?: string, k?: string) => {
    const r = await fetch(at(`/do?what=${what}`, k), { method: 'POST', body })
    return { status: r.status, text: await r.text() }
  }
  assert.equal((await press('brain-choose&id=sonnet&effort=high')).status, 200)
  assert.deepEqual(chosenBrain(), { id: 'sonnet', effort: 'high' })
  for (const bad of ['brain-choose&id=__proto__', 'brain-choose&id=opus&effort=lots', 'brain-test&id=gpt', 'brain-choose']) assert.equal((await press(bad)).status, 400, bad)
  assert.equal((await fetch(at('/do?what=brain-choose&id=opus'))).status, 400, 'pressed, not looked at')
  assert.equal((await press('brain-key', deepseek.key, 'x'.repeat(32))).status, 403)
  Object.assign(deepseek.how, FINE)
  const given = await press('brain-key', `${deepseek.key}\n`)
  assert.deepEqual(given, { status: 200, text: '{"ok":true,"problem":null}' })
  for (const bad of ['k'.repeat(201), 'k'.repeat(100_000), 'two\r\nlines-of-it', 'short', 'größe-0123456789']) {
    const r = await press('brain-key', bad)
    assert.equal(r.status, 400)
    assert.ok(!r.text.includes(bad))
  }
  const took = performance.now()
  const text = await (await fetch(at('/status'))).text()
  assert.ok(performance.now() - took < 300)
  assert.ok(!text.includes(deepseek.key))
  const s = JSON.parse(text) as { brain: ReturnType<typeof brainState>; details: { tools: { id: string }[]; videos: { made: number } } }
  assert.deepEqual([s.brain.chosen, s.brain.effort, s.brain.brains.length, s.brain.accounts.deepseek.signedIn], ['sonnet', 'high', 5, true])
  assert.ok(s.details.tools.some(x => x.id === 'hear'))
  assert.equal((await press('brain-key', '')).status, 200)
  assert.equal(brainState().accounts.deepseek.signedIn, false)
  chooseBrain('opus', 'auto')
})

test('a finished video knows who made it, and who chooses another model meanwhile gets it with the next one', async () => {
  const store = new Store()
  const runner = new Runner(store, {
    parallel: 1, forget: false,
    make: async o => {
      await askClaude({ ...task, signal: o.signal })
      chooseBrain('sonnet')
      await askClaude({ ...task, signal: o.signal })
      play({ model: 'claude-sonnet-5-6' })
      await askClaude({ ...task, signal: o.signal, quick: true })
      for (const f of ['final.mp4', 'poster.jpg']) writeFileSync(join(o.dir, f), 'x')
      return { file: join(o.dir, 'final.mp4'), poster: join(o.dir, 'poster.jpg'), costUsd: 0, took: 1, result: { seconds: 1, bytes: 1, width: 1080, height: 1920, credits: [] } }
    },
  })
  store.create({ id: 'who-made-it-1', state: 'uploading', step: 'sending', percent: 0, message: '', styleChoice: 'auto', seconds: 5, files: [] })
  runner.add('who-made-it-1')
  while (!['done', 'failed'].includes(store.get('who-made-it-1')!.state)) await new Promise(r => setTimeout(r, 50))
  const v = JSON.parse(readFileSync(join(home, 'videos', 'who-made-it-1', 'video.json'), 'utf8')) as { state: string; madeBy: unknown }
  assert.equal(v.state, 'done')
  assert.deepEqual(v.madeBy, [{ name: 'Claude Opus 5.6', model: 'claude-opus-5-6', steps: 6 }, { name: 'Claude Sonnet 5.6', model: 'claude-sonnet-5-6', steps: 3 }])
  chooseBrain('opus')
})

test('nothing of ours is handed to the programs that ask a model', () => {
  Object.assign(process.env, { APPLE_KEY: 'x', REVENUECAT_KEY: 'x', CLAUDE_CODE_ACCOUNT_UUID: 'x', CLAUDE_CONFIG_DIR: '/somewhere' })
  const env = cleanEnv()
  assert.deepEqual([env.APPLE_KEY, env.REVENUECAT_KEY, env.CLAUDE_CODE_ACCOUNT_UUID, env.CLAUDE_CONFIG_DIR], [undefined, undefined, undefined, '/somewhere'])
  for (const k of ['APPLE_KEY', 'REVENUECAT_KEY', 'CLAUDE_CODE_ACCOUNT_UUID', 'CLAUDE_CONFIG_DIR']) delete process.env[k]
  assert.equal(misfit({ type: 'object', required: ['x'], properties: {} }, {}), 'input.x is missing')
  assert.equal(Object.keys(BRAINS).length, 5)
})
