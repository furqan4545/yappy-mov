// Plays DeepSeek for the tests: Anthropic's Messages API over a stream, with the rules DeepSeek's own pages name (28 Dec 2026), and somebody
// behind it who does what the test in brain-test.ts asks for. There is no key of DeepSeek here, so this is as near as it gets.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { inflateSync } from 'node:zlib'
import { newNumber, numberPicture } from '../src/pipeline/brain-test-tools.ts'

export interface Asked {
  model: string
  stream?: boolean
  system?: unknown
  messages: { role: string; content: string | Part[] }[]
  tools?: { name: string; input_schema?: { properties?: Record<string, unknown> } }[]
  tool_choice?: { type: string; name?: string }
  thinking?: { type: string }
  output_config?: { effort?: string; format?: unknown }
  metadata?: unknown
}
interface Part { type: string; id?: string; name?: string; input?: unknown; text?: string; tool_use_id?: string; content?: string | Part[]; source?: { data: string } }
type Answer = { type: 'text'; text: string } | { type: 'tool_use'; name: string; input: unknown }

export interface StandIn {
  url: string
  key: string
  /** Everything that was asked, with the headers it came with. */
  asked: { body: Asked; headers: IncomingMessage['headers'] }[]
  /** Change these to make it behave in another way. */
  how: { left: string; status: number; model: string; blind: boolean; form: 'tool' | 'text' | 'wrong first' | 'never'; think: number }
  close: () => void
}

/** Reads the number out of the very pixels: draws every number it could be so far and compares. */
function read(base64: string): string {
  const known = '234579'.split('')
  let number = ''
  for (let k = 0; k < 5; k++) {
    // Only this place counts, so the others can be anything as long as they are the same in both.
    number += known.find(d => near(base64, number + d)) ?? '?'
  }
  return number
  function near(whole: string, begin: string): boolean {
    return pixels(whole, begin.length).equals(pixels(numberPicture(begin.padEnd(5, '2')).base64, begin.length))
  }
}
/** The part of the picture up to the n-th digit. */
function pixels(base64: string, n: number): Buffer {
  const png = Buffer.from(base64, 'base64')
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20)
  const at = png.indexOf('IDAT')
  const raw = inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)))
  const upTo = (1 + n * 6) * 30 * 3
  return Buffer.concat(Array.from({ length: h }, (_, y) => raw.subarray(y * (w * 3 + 1) + 1, y * (w * 3 + 1) + 1 + upTo)))
}

/** What somebody would say next who has read all of it. */
function next(b: Asked, how: StandIn['how'], tries: { form: number }): Answer[] {
  const parts = b.messages.flatMap(m => (typeof m.content === 'string' ? [{ type: 'text', text: m.content } as Part] : m.content))
  const results = parts.filter(p => p.type === 'tool_result')
  const has = (name: string) => b.tools?.find(t => t.name === name || t.name === `mcp__kit__${name}`)?.name
  const inside = (r: Part): Part[] => (typeof r.content === 'string' ? [{ type: 'text', text: r.content }] : (r.content ?? []))
  const see = has('see_picture'), word = has('get_word')
  if (see && word && !results.length) return [{ type: 'tool_use', name: see, input: {} }, { type: 'tool_use', name: word, input: { n: 1 } }, { type: 'tool_use', name: word, input: { n: 2 } }]
  const said = results.flatMap(inside)
  const picture = said.find(p => p.type === 'image')?.source?.data
  const words = said.flatMap(p => /"(\w+)"/.exec(p.text ?? '')?.[1] ?? [])
  const form = { number: how.blind ? '[Unsupported Image]' : picture ? read(picture) : newNumber(), words: words.slice(0, 2).map((w, k) => ({ n: k + 1, word: w, feel: { energy: 0.5, note: null } })), look: 'dark' }
  const tool = has('StructuredOutput')
  const first = tries.form++ === 0
  if (how.form === 'never') return [{ type: 'text', text: 'I would rather tell you about it.' }]
  const given = how.form === 'wrong first' && first ? { ...form, number: 5, look: 'green' } : form
  return tool && how.form !== 'text' ? [{ type: 'tool_use', name: tool, input: given }] : [{ type: 'text', text: `Here it is:\n\`\`\`json\n${JSON.stringify(given)}\n\`\`\`` }]
}

export async function standIn(): Promise<StandIn> {
  const s: StandIn = { url: '', key: 'sk-stand-in-0123456789', asked: [], how: { left: '4.20', status: 200, model: 'deepseek-flash', blind: false, form: 'tool', think: 0 }, close: () => (server.closeAllConnections(), server.close()) }
  const tries = { form: 0 }
  const no = (res: ServerResponse, status: number, type: string, message: string) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type, message } }))
  const server = createServer(async (req, res) => {
    const parts: Buffer[] = []
    for await (const part of req) parts.push(part as Buffer)
    const text = Buffer.concat(parts).toString('utf8')
    if (req.headers.authorization !== `Bearer ${s.key}`) return no(res, 401, 'authentication_error', 'Authentication Fails, Your api key is invalid')
    const path = (req.url ?? '').split('?')[0]
    if (path === '/user/balance') return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ is_available: Number(s.how.left) > 0, balance_infos: [{ currency: 'USD', total_balance: s.how.left, granted_balance: '0.00', topped_up_balance: s.how.left }] }))
    if (path !== '/anthropic/v1/messages') return no(res, 404, 'not_found_error', 'Not Found')
    const b = JSON.parse(text) as Asked
    if (b.messages.length === 1) tries.form = 0
    s.asked.push({ body: b, headers: req.headers })
    if (s.how.status !== 200) return no(res, s.how.status, s.how.status === 402 ? 'insufficient_balance_error' : 'api_error', s.how.status === 402 ? 'Insufficient Balance' : 'Service Unavailable')
    if (b.model !== 'deepseek-flash') return no(res, 400, 'invalid_request_error', `The supported API model names are deepseek-flash or deepseek-v4-pro, but you passed ${b.model}.`)
    // Thinking is on unless it is switched off, and then it can't be told which tool to take.
    if (b.thinking?.type !== 'disabled' && b.tool_choice?.type === 'tool') return no(res, 400, 'invalid_request_error', 'deepseek-flash does not support this tool_choice while thinking')
    if (s.how.think) await new Promise(r => setTimeout(r, s.how.think))
    if (res.destroyed) return
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    const send = (type: string, more: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`)
    send('message_start', { message: { id: `msg_${s.asked.length}`, type: 'message', role: 'assistant', model: s.how.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } })
    const answers = next(b, s.how, tries)
    const blocks = [{ type: 'thinking' as const, text: 'Let me see.' }, ...answers]
    blocks.forEach((a, index) => {
      const start = a.type === 'thinking' ? { type: 'thinking', thinking: '', signature: '' } : a.type === 'text' ? { type: 'text', text: '' } : { type: 'tool_use', id: `toolu_${s.asked.length}_${index}`, name: a.name, input: {} }
      send('content_block_start', { index, content_block: start })
      const delta = a.type === 'thinking' ? { type: 'thinking_delta', thinking: a.text } : a.type === 'text' ? { type: 'text_delta', text: a.text } : { type: 'input_json_delta', partial_json: JSON.stringify(a.input) }
      send('content_block_delta', { index, delta })
      if (a.type === 'thinking') send('content_block_delta', { index, delta: { type: 'signature_delta', signature: 'x' } })
      send('content_block_stop', { index })
    })
    send('message_delta', { delta: { stop_reason: answers.some(a => a.type === 'tool_use') ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 200 } })
    send('message_stop', {})
    res.end()
  })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  s.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return s
}
