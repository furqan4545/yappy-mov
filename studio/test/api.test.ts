// The Claude API backend, against a small stand-in for api.anthropic.com. No key and no internet needed.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { PRICES, askClaudeApi, askThrough, costOf, misfit, pace, pickModel, plainSchema } from '../src/pipeline/api.ts'
import { ClaudeError, type ClaudeTask } from '../src/pipeline/claude.ts'
import type { Clip } from '../src/pipeline/footage-find.ts'
import { footageTools, saveList } from '../src/pipeline/footage-tools.ts'
import type { SceneBook, Tool } from '../src/pipeline/tools.ts'

type Json = Record<string, any>
interface Seen {
  body: Json
  headers: IncomingMessage['headers']
  at: number
  path: string
}
type Reply = (res: ServerResponse, seen: Seen) => void | Promise<void>

let script: Reply[] = []
let seen: Seen[] = []
const server = createServer(async (req, res) => {
  let text = ''
  for await (const c of req) text += c
  // Through the Worker it comes in two lines: what is asked, and the conversation.
  const [first, messages] = text.split('\n')
  const body = messages ? { ...(JSON.parse(first!) as Json), messages: JSON.parse(messages) as Json[] } : (JSON.parse(text) as Json)
  const s = { body, headers: req.headers, at: Date.now(), path: req.url! }
  seen.push(s)
  const next = script.shift()
  if (!next) return void res.writeHead(500).end('the test has no more answers')
  await next(res, s)
})
const quiet = console.error
before(async () => {
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test'
  Object.assign(pace, { firstWait: 5, longestWait: 20, tries: 4 })
  console.error = () => {}
})
after(() => {
  console.error = quiet
  server.closeAllConnections()
  server.close()
})
beforeEach(() => {
  script = []
  seen = []
})

const event = (res: ServerResponse, e: Json) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
const pause = (ms: number) => new Promise(r => setTimeout(r, ms))
/** Streams a message the way the API does: every block opened, sent in small pieces, and closed. */
function says(content: Json[], o: { stop?: string; usage?: Json; model?: string; slow?: number } = {}): Reply {
  return async res => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const usage = { input_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 1, ...o.usage }
    event(res, { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: o.model ?? 'claude-sonnet-5-6', content: [], stop_reason: null, usage: { ...usage, output_tokens: 1 } } })
    event(res, { type: 'ping' })
    for (const [index, b] of content.entries()) {
      if (b.type === 'tool_use') {
        event(res, { type: 'content_block_start', index, content_block: { ...b, input: {} } })
        const json = typeof b.input === 'string' ? b.input : JSON.stringify(b.input)
        for (let k = 0; k < json.length; k += 7) event(res, { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: json.slice(k, k + 7) } })
      } else if (b.type === 'text') {
        event(res, { type: 'content_block_start', index, content_block: { type: 'text', text: '' } })
        for (let k = 0; k < b.text.length; k += 5) event(res, { type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text.slice(k, k + 5) } })
      } else if (b.type === 'thinking') {
        event(res, { type: 'content_block_start', index, content_block: { type: 'thinking', thinking: '', signature: '' } })
        event(res, { type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking: b.thinking } })
        event(res, { type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: b.signature } })
      } else event(res, { type: 'content_block_start', index, content_block: b })
      event(res, { type: 'content_block_stop', index })
    }
    if (o.slow) await pause(o.slow)
    event(res, { type: 'message_delta', delta: { stop_reason: o.stop ?? (content.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn'), stop_sequence: null }, usage: { output_tokens: 20, ...o.usage } })
    event(res, { type: 'message_stop' })
    res.end()
  }
}
const error = (status: number, type: string, more: Json = {}, headers: Json = {}): Reply => res => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers })
  res.end(JSON.stringify({ type: 'error', error: { type, message: 'made up', ...more } }))
}
const text = (t: string) => ({ type: 'text', text: t })
const call = (name: string, input: unknown, id = `toolu_${name}`) => ({ type: 'tool_use', id, name, input })
const task = (more: Partial<ClaudeTask> = {}): ClaudeTask => ({ dir: '.', system: 'You draw.', prompt: 'Draw it.', effort: 'low', ...more })
const failsWith = (kind: string, words?: RegExp) => (e: unknown) => e instanceof ClaudeError && e.kind === kind && (!words || words.test(e.message))

const SCENE = (id: string) => `<template><div id="root" data-composition-id="${id}" data-width="1080" data-height="1920"></div><script>window.__timelines["${id}"] = 1</script></template>`
function book(mine: string[], makesSet = false): SceneBook {
  const root = mkdtempSync(join(tmpdir(), 'yap-api-'))
  mkdirSync(join(root, 'compositions'))
  mkdirSync(join(root, 'lib'))
  return { root, scenes: ['scene1', 'scene2', 'scene3'].map((id, k) => ({ id, start: k * 3, end: k * 3 + 3 })), mine, makesSet }
}
const look: Tool = {
  name: 'peek',
  description: 'Shows a picture.',
  input: { type: 'object', additionalProperties: false, required: ['ids'], properties: { ids: { type: 'array', items: { type: 'string' }, minItems: 1 } } },
  run: async () => ({ text: 'scene2: 4 frames', images: [{ mime: 'image/jpeg', base64: 'QUJD' }] }),
}

test('draws with tools: files, pictures, thoughts and progress', async () => {
  const b = book(['scene2'])
  const thought = { type: 'thinking', thinking: '', signature: 'sig-1' }
  script = [
    says([thought, call('write_scene', { id: 'scene2', html: SCENE('scene2') }), call('write_scene', { id: 'scene3', html: 'x' }, 'toolu_2')], { usage: { cache_creation_input_tokens: 1000, output_tokens: 500 } }),
    says([call('peek', { ids: ['scene2'] })], { usage: { cache_read_input_tokens: 1000, cache_creation_input_tokens: 200, output_tokens: 100 } }),
    says([text('Done, it rains.')], { usage: { cache_read_input_tokens: 1200, output_tokens: 10 } }),
  ]
  const heard: string[] = []
  const a = await askClaudeApi(task({
    book: b,
    tools: [look] as unknown as string[],
    onStart: (n, id) => heard.push(`start ${n} ${id}`),
    onTool: (n, i) => heard.push(`tool ${n} ${String(i.id ?? i.ids)}`),
    onText: t => heard.push(t),
  }))
  assert.equal(readFileSync(join(b.root, 'compositions', 'scene2.html'), 'utf8'), SCENE('scene2'))
  assert.deepEqual(heard, ['start write_scene scene2', 'start write_scene scene3', 'tool write_scene scene2', 'tool write_scene scene3', 'start peek scene2', 'tool peek scene2', 'Done, it rains.'])
  assert.equal(a.text, 'Done, it rains.')
  assert.equal(a.turns, 3)

  const [first, second, third] = seen.map(s => s.body) as [Json, Json, Json]
  assert.equal(seen[0]!.headers.authorization, 'Bearer sk-ant-test')
  assert.equal(seen[0]!.headers['anthropic-version'], '2026-10-21')
  assert.equal(first.model, 'claude-sonnet-5-6')
  assert.equal(first.stream, true)
  assert.deepEqual(first.output_config, { effort: 'low' })
  assert.ok(first.tools.every((t: Json) => t.eager_input_streaming))
  for (const k of ['temperature', 'top_p', 'top_k', 'thinking', 'tool_choice']) assert.ok(!(k in first), k)
  // The thought goes back exactly as it came, and each call gets its answer in one message.
  assert.deepEqual(second.messages[1].content[0], thought)
  const results = second.messages[2].content
  assert.deepEqual(results.map((r: Json) => [r.tool_use_id, !!r.is_error]), [['toolu_write_scene', false], ['toolu_2', true]])
  assert.match(results[1].content[0].text, /somebody else/)
  assert.deepEqual(third.messages[4].content[0].content[1], { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } })
  // Everything already said stays the same to the letter, or the cache would be lost.
  assert.deepEqual(third.messages.slice(0, 3), second.messages)
  // 30 fresh, 1200 written, 2200 read, 610 answered.
  assert.ok(Math.abs(a.costUsd - (30 * 2 + 1200 * 2.5 + 2200 * 0.1 + 610 * 10) / 1e6) < 1e-9, String(a.costUsd))
})

test('all drawing Claudes start with the same words, and the first one goes ahead', async () => {
  const prompt = (who: string) => `The story\n</scenes>\n\nThe set\n</set>\n\nYou draw ${who}.`
  const answer = (at: string): Reply => async (res, s) => {
    await pause(at === 'first' ? 80 : 0)
    return says([text('ok')])(res, s)
  }
  script = [answer('first'), answer('second'), answer('third')]
  await Promise.all(['scene1', 'scene2', 'scene3'].map(id => askClaudeApi(task({ book: book([id], id === 'scene1'), prompt: prompt(id) }))))
  const [a, b, c] = seen as [Seen, Seen, Seen]
  assert.ok(b.at - a.at >= 60 && c.at - a.at >= 60, `they waited ${b.at - a.at} and ${c.at - a.at} ms`)
  for (const x of [b, c]) {
    assert.deepEqual(x.body.tools, a.body.tools)
    assert.deepEqual(x.body.system, a.body.system)
    assert.deepEqual(x.body.messages[0].content.slice(0, 2), a.body.messages[0].content.slice(0, 2))
  }
  assert.ok(a.body.tools.some((t: Json) => t.name === 'write_set'))
  assert.doesNotMatch(JSON.stringify(a.body.tools), /"enum":\["scene/)
  const blocks = a.body.messages[0].content
  assert.deepEqual(blocks.map((x: Json) => !!x.cache_control), [false, true, false])
  assert.equal(blocks.map((x: Json) => x.text).join(''), prompt(seen[0]!.body.messages[0].content[2].text.match(/scene\d/)[0]))
  assert.equal(JSON.stringify(a.body).split('"cache_control"').length - 1, 3)
})

test('somebody who may not touch the set is told so', async () => {
  script = [says([call('write_set', { js: 'window.Set_ = {}' })]), says([text('ok')])]
  await askClaudeApi(task({ book: book(['scene2']) }))
  const r = seen[1]!.body.messages[2].content[0]
  assert.equal(r.is_error, true)
  assert.match(r.content[0].text, /set is finished/)
})

test('a tool call that doesn’t fit is sent back instead of run', async () => {
  script = [says([call('write_scene', { id: 'scene2' })]), says([text('ok')])]
  await askClaudeApi(task({ book: book(['scene2']) }))
  assert.match(seen[1]!.body.messages[2].content[0].content[0].text, /input\.html is missing/)
})

test('answers in the asked shape', async () => {
  const schema = { type: 'object', additionalProperties: false, required: ['scenes'], properties: { scenes: { type: 'array', minItems: 2, items: { type: 'integer', minimum: 1 } } } }
  script = [says([text('{"sc')], { stop: 'schema_enforcement_failed' }), says([{ type: 'thinking', thinking: '', signature: 's' }, text('{"scenes":[1,2]}')])]
  const a = await askClaudeApi(task({ schema }))
  assert.deepEqual(a.data, { scenes: [1, 2] })
  const sent = seen[0]!.body.output_config.format
  assert.equal(sent.type, 'json_schema')
  assert.deepEqual(sent.schema.properties.scenes, { type: 'array', items: { type: 'integer', description: '(not below 1)' }, description: '(at least 2)' })
  assert.ok(!('cache_control' in seen[0]!.body), 'one question alone has nothing to gain from the cache')
})

test('busy, cut off or broken in the middle: it asks again', async () => {
  const halfway: Reply = res => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    event(res, { type: 'message_start', message: { model: 'claude-sonnet-5-6', usage: { input_tokens: 1000, output_tokens: 1 } } })
    event(res, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
    event(res, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'x'.repeat(300) } })
    event(res, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })
    res.end()
  }
  const dropped: Reply = res => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    event(res, { type: 'message_start', message: { model: 'claude-sonnet-5-6', usage: { input_tokens: 0, output_tokens: 1 } } })
    setTimeout(() => res.destroy(), 10)
  }
  script = [error(529, 'overloaded_error'), halfway, dropped, says([text('made it')])]
  const a = await askClaudeApi(task())
  assert.equal(a.text, 'made it')
  assert.equal(seen.length, 4)
  for (const s of seen) assert.deepEqual(s.body.messages, seen[0]!.body.messages)
  assert.ok(a.costUsd > (1000 * 2 + 100 * 10) / 1e6 - 1e-9, 'half an answer is paid for too')
})

test('waits as long as it is told to', async () => {
  script = [error(429, 'rate_limit_error', {}, { 'retry-after': '1' }), says([text('ok')])]
  await askClaudeApi(task())
  assert.ok(seen[1]!.at - seen[0]!.at >= 950, `${seen[1]!.at - seen[0]!.at} ms`)
})

test('gives up in words a person can read', async () => {
  script = Array.from({ length: 4 }, () => error(529, 'overloaded_error'))
  await assert.rejects(askClaudeApi(task()), failsWith('limit', /busy/))
  assert.equal(seen.length, 4)

  seen = []
  script = [error(401, 'authentication_error')]
  await assert.rejects(askClaudeApi(task()), failsWith('login', /can’t make videos right now/))
  script = [error(429, 'rate_limit_error', { details: { error_code: 'enforced_spend_limit_reached' } })]
  await assert.rejects(askClaudeApi(task()), failsWith('login'))
  script = [error(400, 'invalid_request_error')]
  await assert.rejects(askClaudeApi(task()), failsWith('failed'))
  script = [error(500, 'api_error', {}, { 'x-should-retry': 'false' })]
  await assert.rejects(askClaudeApi(task()), failsWith('failed'))
  assert.equal(seen.length, 4, 'none of these is asked twice')
  script = [says([], { stop: 'refusal' })]
  await assert.rejects(askClaudeApi(task()), failsWith('limit', /rather not/))
})

test('an answer that was too long gets more room, once it is clear it needs it', async () => {
  script = [says([call('write_scene', { id: 'scene2', html: 'cut' })], { stop: 'max_tokens' }), says([text('ok')])]
  const b = book(['scene2'])
  await askClaudeApi(task({ book: b }))
  assert.deepEqual(seen.map(s => s.body.max_tokens), [16_000, 32_000])
  assert.equal(seen[1]!.body.messages.length, 1, 'the cut answer is forgotten')
  assert.throws(() => readFileSync(join(b.root, 'compositions', 'scene2.html')))
})

test('the spending limit holds for all calls of one video together', async () => {
  const video = new AbortController()
  // Each answer costs 0.10 dollars.
  const costly = says([text('ok')], { usage: { input_tokens: 0, output_tokens: 10_000 }, slow: 15 })
  script = Array.from({ length: 12 }, () => costly)
  const all = await Promise.allSettled(Array.from({ length: 12 }, () => askClaudeApi(task({ maxUsd: 0.5, signal: video.signal }))))
  const done = all.filter(r => r.status === 'fulfilled').length
  const stopped = all.filter(r => r.status === 'rejected' && failsWith('limit', /more drawing/)(r.reason)).length
  assert.ok(done >= 4 && done <= 5, `${done} answers`)
  assert.equal(done + stopped, 12)
  // Even the worst case of everything that was sent fits under the limit.
  assert.ok(seen.every(s => (s.body.max_tokens * 10) / 1e6 <= 0.5))
  // The next try starts fresh.
  script = [costly]
  await askClaudeApi(task({ maxUsd: 0.5, signal: new AbortController().signal }))
})

test('the limit shortens the last answer instead of going over', async () => {
  script = [says([call('peek', { ids: ['a'] })], { usage: { input_tokens: 0, output_tokens: 14_000 } }), says([text('x')], { usage: { input_tokens: 0, output_tokens: 5000 }, stop: 'max_tokens' })]
  await assert.rejects(askClaudeApi(task({ tools: [look] as unknown as string[], maxUsd: 0.2, signal: new AbortController().signal })), failsWith('limit', /more drawing/))
  assert.ok(seen[1]!.body.max_tokens < 6000 && seen[1]!.body.max_tokens >= 4000, String(seen[1]!.body.max_tokens))
})

test('no price, no start', async () => {
  await assert.rejects(askClaudeApi(task({ model: 'claude-mystery-9' })), /price of the model/)
  assert.equal(seen.length, 0)
  assert.equal(pickModel('haiku'), 'claude-haiku-5-5')
  assert.equal(pickModel(), 'claude-sonnet-5-6')
})

test('a cheaper model can draw the scenes after the first', async () => {
  process.env.YAPPERBOARD_SCENE_MODEL = 'claude-haiku-5-5'
  try {
    for (const b of [book(['scene1'], true), book(['scene2']), book(['scene1', 'scene2', 'scene3'])]) {
      script = [says([text('ok')])]
      await askClaudeApi(task({ book: b }))
    }
    assert.deepEqual(seen.map(s => s.body.model), ['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-sonnet-5-6'])
  } finally {
    delete process.env.YAPPERBOARD_SCENE_MODEL
  }
})

test('stops at once when the person cancels, and when it takes too long', async () => {
  const never: Reply = res => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    event(res, { type: 'message_start', message: { model: 'claude-sonnet-5-6', usage: {} } })
  }
  const stop = new AbortController()
  script = [never]
  setTimeout(() => stop.abort(), 40)
  await assert.rejects(askClaudeApi(task({ signal: stop.signal })), failsWith('cancelled'))
  script = [never]
  await assert.rejects(askClaudeApi(task({ timeoutMs: 60 })), failsWith('failed', /too long/))
  await assert.rejects(askClaudeApi(task({ signal: stop.signal })), failsWith('cancelled'))
})

test('a second model may step in, and is paid at its own price', async () => {
  const handover = { type: 'fallback', from: { model: 'claude-sonnet-5-6' }, to: { model: 'claude-sonnet-5-5' }, trigger: { type: 'refusal', category: 'bio' } }
  const usage = { output_tokens: 50, iterations: [{ type: 'message', model: 'claude-sonnet-5-6', input_tokens: 100, output_tokens: 10 }, { type: 'fallback_message', model: 'claude-opus-5-5', input_tokens: 100, output_tokens: 50 }] }
  script = [says([{ type: 'thinking', thinking: '', signature: 'old' }, text('It '), handover, { type: 'thinking', thinking: '', signature: 'new' }, call('peek', { ids: ['a'] })], { usage }), says([text('rains.')], { usage: { input_tokens: 0, output_tokens: 0 } })]
  const a = await askClaudeApi(task({ tools: [look] as unknown as string[] }))
  assert.equal(seen[0]!.body.fallbacks, 'default')
  assert.equal(seen[0]!.headers['anthropic-beta'], 'server-side-fallback-2026-07-01')
  assert.deepEqual(seen[1]!.body.messages[1].content.map((b: Json) => b.signature ?? b.type), ['text', 'fallback', 'new', 'tool_use'])
  assert.ok(Math.abs(a.costUsd - (100 * 2 + 10 * 10 + 100 * 4 + 50 * 20) / 1e6) < 1e-9)
  // Haiku has nobody to step in, and the API refuses the question.
  script = [says([text('ok')])]
  await askClaudeApi(task({ model: 'haiku' }))
  assert.ok(!('fallbacks' in seen[2]!.body) && !seen[2]!.headers['anthropic-beta'])
})

test('prices', () => {
  assert.equal(costOf('claude-opus-5-6', { input_tokens: 1e6, output_tokens: 1e6 }), 24)
  assert.equal(costOf('claude-sonnet-5-6', { cache_creation_input_tokens: 1e6 }), 2.5)
  assert.equal(costOf('claude-sonnet-5-6', { cache_creation_input_tokens: 1e6, cache_creation: { ephemeral_1h_input_tokens: 1e6 } }), 4)
  assert.ok(Math.abs(costOf('claude-haiku-5-5', { input_tokens: 50_000 }) - 0.005) < 1e-12)
  assert.ok(Math.abs(costOf('claude-haiku-5-5', { input_tokens: 50_000, cache_read_input_tokens: 60_000 }) - 0.028) < 1e-12)
  for (const p of Object.values(PRICES)) assert.ok(p.read < p.in && p.in < p.out)
  assert.equal(misfit({ type: ['string', 'null'] }, null), null)
  assert.match(misfit({ type: 'integer' }, 1.5)!, /integer/)
  assert.deepEqual(plainSchema({ type: 'array', minItems: 1, maxItems: 3 }), { type: 'array', minItems: 1, description: '(at most 3)' })
})

test('choosing real clips works in the cloud studio too: Claude sees the numbered stills and answers with numbers', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yap-clips-'))
  const sheet = join(dir, 'sheet-1.jpg')
  writeFileSync(sheet, Buffer.from('ffd8ffd9', 'hex'))
  const book = { dir, own: dir, sheets: [sheet] }
  const clip = (id: string) => ({ id, title: `clip ${id}`, seen: `what ${id} shows`, kind: 'video', dur: 9, w: 1920, h: 1080, url: 'https://example.org/a.mp4', tags: [] }) as unknown as Clip
  saveList(book, [{ n: 1, clip: clip('a'), scene: 'scene1' }, { n: 2, clip: clip('b'), scene: 'scene2' }])
  const answer = { scenes: [{ id: 'scene1', pick: { number: 2, subject: 40 }, backup: null }] }
  script = [says([call('see_clips', {})]), says([text(JSON.stringify(answer))])]
  const a = await askClaudeApi(task({ book: undefined, tools: footageTools(book), schema: { type: 'object', additionalProperties: false, required: ['scenes'], properties: { scenes: { type: 'array', items: { type: 'object' } } } } }))
  assert.deepEqual(a.data, answer)
  assert.deepEqual(seen[0]!.body.tools.map((t: Json) => t.name), ['see_clips', 'find_more'])
  const shown = JSON.stringify(seen[1]!.body.messages)
  assert.match(shown, /what b shows/)
  assert.match(shown, /"media_type":"image\/jpeg"/)
})

// Last, because from here on this program asks through the Worker, as in a container.
test('through our Worker: the ticket instead of a key, and a form that doesn’t fit is asked for again', async () => {
  const DEEPSEEK = 'deepseek/deepseek-v4.1-flash-1214'
  askThrough(process.env.ANTHROPIC_BASE_URL!, 'the-ticket')
  const form = { type: 'object', additionalProperties: false, required: ['title', 'scenes'], properties: { title: { type: 'string' }, scenes: { type: 'array', items: { type: 'integer' } } } }
  const good = '```json\n{"title":"Rain","scenes":[1,2]}\n```'
  // It answers under a longer name than the one that was asked for.
  script = ['Sure! Here it is.', '{"title":"Rain","scenes":"two"}', good].map(t => says([text(t)], { model: `${DEEPSEEK}-x`, usage: { cost: 0.01 } }))
  const a = await askClaudeApi(task({ model: DEEPSEEK, schema: form }))
  assert.deepEqual([a.data, a.model, a.costUsd.toFixed(2)], [{ title: 'Rain', scenes: [1, 2] }, DEEPSEEK, '0.03'])
  assert.deepEqual([seen[0]!.path, seen[0]!.headers.authorization], ['/inner/ai/v1/messages', 'Bearer the-ticket'])
  assert.ok(!JSON.stringify(seen).includes('sk-ant'), 'no key goes along')
  assert.deepEqual(Object.keys(seen[0]!.body).sort(), ['ask', 'fresh', 'messages', 'seen'])
  assert.match(seen[1]!.body.messages.at(-1).content[0].text, /it is no JSON/)
  assert.match(seen[2]!.body.messages.at(-1).content[0].text, /scenes must be array/)

  script = Array.from({ length: 3 }, () => says([text('no')]))
  await assert.rejects(askClaudeApi(task({ model: DEEPSEEK, schema: form })), failsWith('failed', /couldn’t be read/))
  // The Worker has the last word about the money, and Claude's own names aren't known there.
  script = [error(402, 'video_limit', {}, { 'x-should-retry': 'false' })]
  await assert.rejects(askClaudeApi(task({ model: DEEPSEEK })), failsWith('limit', /more drawing than one video pays for/))
  await assert.rejects(askClaudeApi(task({ model: 'claude-sonnet-5-6' })), failsWith('login'))
})
