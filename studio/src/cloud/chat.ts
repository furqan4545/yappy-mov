// Models that aren't Claude are asked with OpenAI's kind of messages (/v1/chat/completions), because nobody promises that pictures from
// a tool reach them any other way. api.ts keeps talking in Anthropic's shapes; this file turns a question into the other kind, and the
// answer back while it is still streaming in. Shapes from openrouter.ai/docs/openapi, read on 28 Dec 2026.
import type { Usage } from './models.ts'

type Json = Record<string, any>

/** A strict answer has to name every field and allow no others. Schemas that don't are sent as a wish. */
export function isStrict(schema: unknown): boolean {
  if (Array.isArray(schema)) return schema.every(isStrict)
  if (!schema || typeof schema !== 'object') return true
  const s = schema as Json
  if (s.properties && (s.additionalProperties !== false || Object.keys(s.properties).some(k => !(s.required ?? []).includes(k)))) return false
  if (s.type === 'object' && !s.properties) return false
  return Object.values(s).every(isStrict)
}

const pictureOf = (b: Json): Json => ({ type: 'image_url', image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } })

function messagesOf(m: Json): Json[] {
  if (m.role === 'assistant') {
    const text = m.content.filter((b: Json) => b.type === 'text').map((b: Json) => b.text).join('')
    const calls = m.content.filter((b: Json) => b.type === 'tool_use')
    const thought = m.content.find((b: Json) => b.type === 'reasoning_details')
    return [{
      role: 'assistant',
      content: text || null,
      ...(thought?.details.length ? { reasoning_details: thought.details } : {}),
      ...(calls.length ? { tool_calls: calls.map((b: Json) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } })) } : {}),
    }]
  }
  const answers = m.content.filter((b: Json) => b.type === 'tool_result')
  if (!answers.length) return [{ role: 'user', content: m.content.map((b: Json) => (b.type === 'image' ? pictureOf(b) : { type: 'text', text: b.text })) }]
  // Every call gets its words first, one right after the other. What the tools showed follows as if the person had sent it.
  const shown = answers.flatMap((b: Json) => {
    const pictures = b.content.filter((c: Json) => c.type === 'image')
    return pictures.length ? [{ type: 'text', text: `The ${pictures.length > 1 ? `${pictures.length} pictures` : 'picture'} from the tool call ${b.tool_use_id}:` }, ...pictures.map(pictureOf)] : []
  })
  return [
    ...answers.map((b: Json) => ({ role: 'tool', tool_call_id: b.tool_use_id, content: `${b.is_error ? 'Error: ' : ''}${b.content.filter((c: Json) => c.type === 'text').map((c: Json) => c.text).join('\n')}` })),
    ...(shown.length ? [{ role: 'user', content: shown }] : []),
  ]
}

/** The same question in the other kind of words. */
export function toChat(body: Json): Json {
  const { effort, format } = body.output_config ?? {}
  return {
    model: body.model,
    stream: true,
    max_tokens: body.max_tokens,
    ...(effort ? { reasoning: { effort } } : {}),
    ...(format ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: isStrict(format.schema), schema: format.schema } } } : {}),
    ...(body.tools?.length ? { tools: body.tools.map((t: Json) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } })) } : {}),
    messages: [{ role: 'system', content: body.system.map((b: Json) => b.text).join('\n\n') }, ...body.messages.flatMap(messagesOf)],
  }
}

/** The tokens and the bill, in Anthropic's names. */
export function usageOfChat(u: Json): Usage {
  const read = u.prompt_tokens_details?.cached_tokens ?? 0
  const written = u.prompt_tokens_details?.cache_write_tokens ?? 0
  return { input_tokens: Math.max(0, (u.prompt_tokens ?? 0) - read - written), cache_read_input_tokens: read, cache_creation_input_tokens: written, output_tokens: u.completion_tokens ?? 0, ...(typeof u.cost === 'number' ? { cost: u.cost } : {}) }
}

const STOPS: Record<string, string> = { stop: 'end_turn', tool_calls: 'tool_use', length: 'max_tokens', content_filter: 'refusal' }
// Where each kind of piece stands in the answer: thoughts, words, tool calls.
const THOUGHT = 0
const WORDS = 1
const CALLS = 2

/** Takes the pieces of a streamed answer and passes them on as the events Anthropic would have sent. `null` is the end of the stream. */
export function fromChat(take: (event: Json) => void): (piece: Json | null) => void {
  let started = false
  let stop = ''
  let usage: Usage | null = null
  const open = new Set<number>()
  const details: Json[] = []
  const begin = (index: number, content_block: Json) => {
    if (open.has(index)) return
    open.add(index)
    take({ type: 'content_block_start', index, content_block })
  }
  return piece => {
    if (piece === null) {
      // Without a reason to stop the line was cut, and whoever listens notices that the end is missing.
      if (!stop) return
      for (const index of open) take({ type: 'content_block_stop', index })
      const called = [...open].some(k => k >= CALLS)
      take({ type: 'message_delta', delta: { stop_reason: called && stop === 'stop' ? 'tool_use' : (STOPS[stop] ?? stop) }, usage: usage ?? {} })
      take({ type: 'message_stop' })
      return
    }
    if (piece.error) return take({ type: 'error', error: { type: Number(piece.error.code) >= 500 || Number(piece.error.code) === 429 ? 'api_error' : 'invalid_request_error', message: String(piece.error.message ?? '') } })
    if (!started) {
      started = true
      take({ type: 'message_start', message: { model: piece.model, usage: {} } })
    }
    if (piece.usage) usage = usageOfChat(piece.usage)
    const choice = piece.choices?.[0]
    if (!choice) return
    const d = choice.delta ?? {}
    for (const r of d.reasoning_details ?? []) {
      begin(THOUGHT, { type: 'reasoning_details', details })
      const last = details[details.length - 1]
      // One thought comes in many pieces, and has to go back as one.
      if (last && last.type === r.type && last.index === r.index && (typeof r.text === 'string' || typeof r.summary === 'string')) {
        if (typeof r.text === 'string') last.text = (last.text ?? '') + r.text
        if (typeof r.summary === 'string') last.summary = (last.summary ?? '') + r.summary
        if (r.signature) last.signature = r.signature
      } else details.push({ ...r })
    }
    if (d.content) {
      begin(WORDS, { type: 'text', text: '' })
      take({ type: 'content_block_delta', index: WORDS, delta: { type: 'text_delta', text: d.content } })
    }
    for (const c of d.tool_calls ?? []) {
      const index = CALLS + (c.index ?? 0)
      if (c.id || c.function?.name) begin(index, { type: 'tool_use', id: c.id ?? `call_${index}`, name: c.function?.name ?? '', input: {} })
      if (c.function?.arguments) take({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: c.function.arguments } })
    }
    if (choice.finish_reason) stop = choice.finish_reason
  }
}
