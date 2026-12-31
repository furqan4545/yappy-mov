// The same job as claude.ts, for the paid cloud studio: it asks the models itself and runs the tool loop. A paid service may not run on a
// personal Claude plan, or start Claude Code for its customers.
//
// There are two ways to ask. Straight to Claude with our own key, for a studio on one computer. Or through our Worker at Cloudflare, with
// nothing but the ticket of one video: the Worker has the key, counts the money and asks OpenRouter (docs/paid-studio.md).
//
// Plain fetch instead of an SDK keeps the studio small. The shapes and rules below come from platform.claude.com/docs (Messages API,
// streaming, tool use, prompt caching), read on 26 Dec 2026, and openrouter.ai/docs, read on 28 Dec 2026.
import { createHash } from 'node:crypto'
import { fromChat, toChat } from '../cloud/chat.ts'
import { misfit } from './form.ts'
import { DEFAULT_MAX_USD, DEFAULT_MODEL, PRICES, costOf, knownModel, throughWorker, type Price, type Usage } from '../cloud/models.ts'
import { ClaudeError, type ClaudeAnswer, type ClaudeTask } from './claude.ts'
import { sceneTools, type Tool, type ToolResult } from './tools.ts'

export { DEFAULT_MAX_USD, DEFAULT_MODEL, PRICES, costOf } from '../cloud/models.ts'

export { misfit }

// Money

/** When a safety check stops one of these by mistake, the API lets the next best model answer in the same request. */
const STEPS_IN = new Set(['claude-opus-5-6', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-6', 'claude-sonnet-5-5'])

/** The exact model, or an error: a model without a known price could spend without limit. */
export const pickModel = (name?: string): string => knownModel(name?.trim() || process.env.YAPPERBOARD_MODEL?.trim() || DEFAULT_MODEL)

/**
 * What one video may still spend. Every call for the same video shares it, and every request first puts aside the most
 * it could possibly cost. So the limit holds even with four scenes being drawn at once.
 */
class Budget {
  readonly cap: number
  spent = 0
  /** What the requests that are still running could cost at most. */
  private held = new Set<{ usd: number }>()
  private waiting = new Set<() => void>()

  constructor(cap: number) {
    this.cap = cap
  }

  /** Puts money aside and says how many tokens the answer may have. Waits for the others when it is getting tight. */
  async take(price: Price, inputUsd: number, want: number, signal: AbortSignal): Promise<{ maxTokens: number; giveBack: (spent: number) => void }> {
    for (;;) {
      signal.throwIfAborted()
      const held = [...this.held].reduce((t, h) => t + h.usd, 0)
      const afford = Math.floor(((this.cap - this.spent - held - inputUsd) / price.out) * 1e6)
      if (afford >= want || (!this.held.size && afford >= LEAST_TOKENS)) {
        const maxTokens = Math.min(want, afford)
        const hold = { usd: inputUsd + (maxTokens * price.out) / 1e6 }
        this.held.add(hold)
        return {
          maxTokens,
          giveBack: spent => {
            this.held.delete(hold)
            this.spent += spent
            for (const go of this.waiting) go()
          },
        }
      }
      if (!this.held.size) throw tooMuch()
      await new Promise<void>(resolve => {
        const go = () => {
          this.waiting.delete(go)
          signal.removeEventListener('abort', go)
          resolve()
        }
        this.waiting.add(go)
        signal.addEventListener('abort', go, { once: true })
      })
    }
  }
}

/** One budget per try: the runner makes one stop signal for each time it works on a video, and every call carries it. */
const budgets = new WeakMap<AbortSignal, Budget>()
function budgetFor(task: ClaudeTask): Budget {
  const known = task.signal && budgets.get(task.signal)
  if (known) return known
  const budget = new Budget(task.maxUsd ?? (Number(process.env.YAPPERBOARD_MAX_USD) || DEFAULT_MAX_USD))
  if (task.signal) budgets.set(task.signal, budget)
  return budget
}

// The conversation

type Block = { type: string; [key: string]: unknown }
interface Message {
  role: 'user' | 'assistant'
  content: Block[]
}
interface Answer {
  model: string
  content: Block[]
  stop: string
  usage: Usage
}

/** Times and sizes, in one place so the tests can make them small. */
export const pace = { firstWait: 1000, longestWait: 30_000, tries: 8, quietMs: 120_000 }
const LEAST_TOKENS = 4000
const MOST_TURNS = 60
/** Rough on purpose, and on the high side: real numbers replace it as soon as the answer starts. */
const CHARS_PER_TOKEN = 2
const IMAGE_TOKENS = 2500

const tooMuch = () => new ClaudeError('limit', 'This video needed more drawing than one video pays for. A shorter recording works better.')
const busy = () => new ClaudeError('limit', 'Claude is very busy right now. Try again in a few minutes.')
/** Our own problem (key, bill, settings). The person gets a plain sentence, the log gets the reason. */
const closed = () => new ClaudeError('login', 'Our studio can’t make videos right now. We’re on it. Try again later.')

/** Our Worker, and the ticket for the one video this program makes. Without them Claude is asked directly. */
let worker: { url: string; ticket: string } | null = null
export function askThrough(url: string, ticket: string): void {
  worker = { url: url.replace(/\/+$/, ''), ticket }
}

let key = ''
/** Takes the key out of the settings, so it can be hidden from the programs we start. True when there is one. */
export function takeApiKey(env: NodeJS.ProcessEnv = process.env): boolean {
  key = env.ANTHROPIC_API_KEY?.trim() || key
  return !!key
}

/** The API could not answer. `again` says whether asking again can help. */
class Trouble extends Error {
  again: boolean
  status: number
  /** The kind of trouble, as the API or our Worker calls it. */
  type: string
  waitMs?: number
  /** What the half answer cost anyway. */
  spent: number
  constructor(message: string, o: { again: boolean; status?: number; type?: string; waitMs?: number; spent?: number }) {
    super(message)
    this.again = o.again
    this.status = o.status ?? 0
    this.type = o.type ?? ''
    this.waitMs = o.waitMs
    this.spent = o.spent ?? 0
  }
}

interface ApiError {
  error?: { type?: string; message?: string; details?: { error_code?: string } }
}
const AGAIN = new Set(['overloaded_error', 'api_error', 'rate_limit_error', 'timeout_error'])

async function refused(res: Response): Promise<Trouble> {
  const text = await res.text().catch(() => '')
  let e: ApiError = {}
  try {
    e = JSON.parse(text) as ApiError
  } catch {}
  const told = res.headers.get('x-should-retry')
  const after = Number(res.headers.get('retry-after'))
  const outOfMoney = e.error?.details?.error_code === 'enforced_spend_limit_reached'
  const again = !outOfMoney && (told ? told === 'true' : res.status === 408 || res.status === 409 || res.status === 429 || res.status >= 500)
  return new Trouble(`Claude API ${res.status} ${e.error?.type ?? ''} ${e.error?.message ?? text.slice(0, 200)} (${res.headers.get('request-id') ?? 'no request id'})`, { again, status: outOfMoney ? 402 : res.status, type: e.error?.type, ...(after > 0 ? { waitMs: after * 1000 } : {}) })
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>(resolve => {
    const done = () => {
      clearTimeout(t)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const t = setTimeout(done, signal.aborted ? 0 : ms)
    signal.addEventListener('abort', done, { once: true })
  })

interface Listener {
  started?: () => void
  toolStarted?: (name: string, partial: string) => boolean
}

type Question = Record<string, unknown> & { model: string; messages: Message[] }

/** The same question on one of the two ways. */
function post(q: Question, betas: string[], tokens: { seen: number; fresh: number }): { url: string; headers: Record<string, string>; body: string } {
  if (worker) {
    const chat = !!PRICES[q.model]?.chat
    const { messages, ...rest } = chat ? toChat(q) : q
    // In two lines: the Worker reads and checks the first one, and lets the long one with all the pictures run through without holding it.
    return {
      url: `${worker.url}/inner/ai/v1/${chat ? 'chat/completions' : 'messages'}`,
      headers: { authorization: `Bearer ${worker.ticket}`, 'content-type': 'application/x-ndjson' },
      body: `${JSON.stringify({ ...tokens, ask: rest })}\n${JSON.stringify(messages)}`,
    }
  }
  return {
    url: `${process.env.ANTHROPIC_BASE_URL?.trim().replace(/\/+$/, '') || 'https://api.anthropic.com'}/v1/messages`,
    headers: {
      authorization: `Bearer ${key || (process.env.ANTHROPIC_API_KEY ?? '')}`,
      'anthropic-version': '2026-10-21',
      'content-type': 'application/json',
      ...(betas.length ? { 'anthropic-beta': betas.join(',') } : {}),
      ...(process.env.ANTHROPIC_WORKSPACE_ID ? { 'anthropic-workspace-id': process.env.ANTHROPIC_WORKSPACE_ID } : {}),
    },
    body: JSON.stringify(q),
  }
}

/** Sends one request and puts the streamed pieces back together. */
async function send(q: Question, betas: string[], tokens: { seen: number; fresh: number }, signal: AbortSignal, on: Listener): Promise<Answer> {
  const { model } = q
  const quiet = new AbortController()
  let timer = setTimeout(() => quiet.abort(), pace.quietMs)
  const heard = () => {
    clearTimeout(timer)
    timer = setTimeout(() => quiet.abort(), pace.quietMs)
  }
  const answer: Answer = { model, content: [], stop: '', usage: {} }
  /** The tool calls as text, and which of them were already announced. */
  const texts = new Map<number, string>()
  const told = new Set<number>()
  let written = 0
  let finished = false
  // A half answer is paid for too. What was thought isn't shown, so this is the least it cost.
  const spent = () => costOf(answer.model, { ...answer.usage, output_tokens: Math.max(answer.usage.output_tokens ?? 0, Math.ceil(written / 3)) })
  try {
    const { url, ...sent } = post(q, betas, tokens)
    const res = await fetch(url, { method: 'POST', ...sent, signal: AbortSignal.any([signal, quiet.signal]) })
    if (!res.ok || !res.body) throw await refused(res)

    const take = (e: Record<string, unknown>): void => {
      switch (e.type) {
        case 'message_start': {
          const m = e.message as { model?: string; usage?: Usage }
          // At OpenRouter a model may answer under a longer name, with a date in it. It costs what the one we asked for costs.
          answer.model = m.model && PRICES[m.model] ? m.model : model
          answer.usage = { ...m.usage, iterations: null }
          on.started?.()
          return
        }
        case 'content_block_start':
          answer.content[e.index as number] = { ...(e.content_block as Block) }
          texts.set(e.index as number, '')
          return
        case 'content_block_delta': {
          const b = answer.content[e.index as number]
          const d = e.delta as { type?: string; text?: string; thinking?: string; signature?: string; partial_json?: string }
          if (!b) return
          written += (d.text ?? d.partial_json ?? d.thinking ?? '').length
          if (d.type === 'text_delta') b.text = String(b.text ?? '') + (d.text ?? '')
          else if (d.type === 'thinking_delta') b.thinking = String(b.thinking ?? '') + (d.thinking ?? '')
          else if (d.type === 'signature_delta') b.signature = d.signature
          else if (d.type === 'input_json_delta') {
            const json = (texts.get(e.index as number) ?? '') + (d.partial_json ?? '')
            texts.set(e.index as number, json)
            if (!told.has(e.index as number) && on.toolStarted?.(String(b.name), json)) told.add(e.index as number)
          }
          return
        }
        case 'content_block_stop': {
          const b = answer.content[e.index as number]
          const json = texts.get(e.index as number)
          if (b?.type !== 'tool_use' || !json) return
          try {
            b.input = JSON.parse(json) as unknown
          } catch {
            throw new Trouble('Claude wrote a tool call that can’t be read', { again: true })
          }
          return
        }
        case 'message_delta': {
          answer.stop = String((e.delta as { stop_reason?: string }).stop_reason ?? answer.stop)
          // These counts are totals so far, not additions.
          for (const [k, v] of Object.entries((e.usage as object) ?? {})) if (v !== null && v !== undefined) (answer.usage as Record<string, unknown>)[k] = v
          return
        }
        case 'message_stop':
          finished = true
          return
        case 'error': {
          const err = (e as ApiError).error
          throw new Trouble(`Claude API stopped in the middle: ${err?.type} ${err?.message ?? ''}`, { again: AGAIN.has(err?.type ?? '') })
        }
      }
    }

    const read = worker && PRICES[model]?.chat ? fromChat(take) : (e: Record<string, unknown> | null) => void (e && take(e))
    let buffer = ''
    const decoder = new TextDecoder()
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      heard()
      buffer += decoder.decode(chunk, { stream: true })
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl)
        buffer = buffer.slice(nl + 1)
        if (line.startsWith('data:')) read(line.slice(5).trim() === '[DONE]' ? null : (JSON.parse(line.slice(5)) as Record<string, unknown>))
      }
      if (finished) break
    }
    if (!finished) throw new Trouble('The connection to Claude broke off', { again: true })
    answer.content = answer.content.filter(Boolean)
    return answer
  } catch (err) {
    if (signal.aborted) throw signal.reason
    const t = err instanceof Trouble ? err : new Trouble(quiet.signal.aborted ? 'Claude went quiet' : `The connection to Claude failed: ${(err as Error).message}`, { again: true })
    t.spent = spent()
    throw t
  } finally {
    clearTimeout(timer)
  }
}

// The tools

/**
 * The cache only works when the start of a request is the same to the letter, and the tools come first of all. Four
 * Claudes draw at once, and their tools differ only in which scenes are theirs. So all of them are shown the same
 * list, without the scene names, and the tool itself says no to a scene that isn't theirs.
 */
function toolsFor(task: ClaudeTask): { shown: Block[]; run: Map<string, Tool> } {
  const given = (task.tools as unknown[] | undefined)?.filter((t): t is Tool => !!t && typeof t === 'object' && 'run' in t) ?? []
  if (task.tools?.some(t => typeof t === 'string')) throw new ClaudeError('failed', 'The cloud studio has none of Claude Code’s own tools.')
  const mine = [...(task.book ? sceneTools(task.book) : []), ...given]
  const all = [...(task.book ? sceneTools({ ...task.book, makesSet: true }) : []), ...given]
  const names = task.book?.scenes.map(s => s.id) ?? []
  return {
    run: new Map(mine.map(t => [t.name, t])),
    shown: all.map(t => ({ type: 'custom', name: t.name, description: t.description, input_schema: withoutNames(t.input, names), ...(worker ? {} : { eager_input_streaming: true }) })),
  }
}

function withoutNames(schema: unknown, names: string[]): unknown {
  if (Array.isArray(schema)) return schema.map(s => withoutNames(s, names))
  if (!schema || typeof schema !== 'object') return schema
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(schema)) if (!(k === 'enum' && Array.isArray(v) && v.length && v.every(x => names.includes(String(x))))) out[k] = withoutNames(v, names)
  return out
}

/** An answer in the asked form, or what is wrong with it. Some models wrap theirs in a code block. */
function readForm(text: string, schema: Record<string, unknown>): { data: unknown } | { bad: string } {
  try {
    const data = JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/, '$1')) as unknown
    const bad = worker && misfit(schema, data, 'the answer')
    return bad ? { bad } : { data }
  } catch {
    return { bad: 'it is no JSON' }
  }
}

async function useTool(tool: Tool | undefined, name: string, input: unknown, signal: AbortSignal): Promise<ToolResult> {
  if (!tool) return { text: name === 'write_set' ? 'The set is finished and belongs to somebody else. Use it as it is.' : `There is no tool called ${name}.`, failed: true }
  const bad = misfit(tool.input, input)
  // A wrong scene name gets the tool's own, more helpful answer.
  if (bad && !/must be one of/.test(bad)) return { text: `Not done: ${bad}.`, failed: true }
  try {
    return await tool.run(input as Record<string, unknown>, signal)
  } catch (err) {
    signal.throwIfAborted()
    return { text: (err as Error).message.slice(0, 1500), failed: true }
  }
}

/** The API takes a plain kind of JSON schema. What it can't enforce goes into the description instead. */
export function plainSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(plainSchema)
  if (!schema || typeof schema !== 'object') return schema
  const s = { ...(schema as Record<string, unknown>) }
  const notes: string[] = []
  const move = (k: string, words: string) => {
    if (typeof s[k] === 'number') notes.push(`${words} ${String(s[k])}`)
    delete s[k]
  }
  if (Number(s.minItems ?? 0) > 1) move('minItems', 'at least')
  move('maxItems', 'at most')
  move('minimum', 'not below')
  move('maximum', 'not above')
  move('minLength', 'characters, at least')
  move('maxLength', 'characters, at most')
  if (notes.length) s.description = `${typeof s.description === 'string' ? `${s.description} ` : ''}(${notes.join(', ')})`
  if (s.properties && typeof s.properties === 'object') s.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, plainSchema(v)]))
  for (const k of ['items', 'anyOf', 'allOf']) if (k in s) s[k] = plainSchema(s[k])
  return s
}

// Sharing the cache

/**
 * Several Claudes start at the same moment with the same long beginning. Only what somebody already sent can be read
 * from the cache, so the first one goes ahead and the others wait until its answer starts (a second or two).
 */
const ahead = new Map<string, Promise<void>>()
async function afterTheFirst(start: string, signal: AbortSignal): Promise<() => void> {
  const id = createHash('sha256').update(start).digest('hex')
  const first = ahead.get(id)
  if (first) {
    const enough = new AbortController()
    await Promise.race([first, wait(45_000, AbortSignal.any([signal, enough.signal]))])
    enough.abort()
    return () => {}
  }
  let go = () => {}
  ahead.set(id, new Promise<void>(resolve => (go = resolve)))
  return () => {
    go()
    // The cache keeps it five minutes. After that somebody has to go first again.
    setTimeout(() => ahead.delete(id), 4 * 60_000).unref()
  }
}

/** The material comes first and is the same for everybody; it ends with a closing tag on its own line. */
function pieces(prompt: string): string[] {
  const out: string[] = []
  let from = 0
  for (const m of prompt.matchAll(/^<\/[\w-]+>$/gm)) {
    out.push(prompt.slice(from, m.index + m[0].length))
    from = m.index + m[0].length
  }
  const rest = prompt.slice(from)
  if (rest.trim()) out.push(rest)
  return out
}

// The loop

export async function askClaudeApi(task: ClaudeTask): Promise<ClaudeAnswer> {
  const started = Date.now()
  // One Claude draws the set and the first scene, others draw the rest with it. Those can be a cheaper model.
  const helps = !!task.book && !task.book.makesSet && task.book.mine.length < task.book.scenes.length
  const model = pickModel(task.model || (task.quick ? process.env.YAPPERBOARD_QUICK_MODEL : helps ? process.env.YAPPERBOARD_SCENE_MODEL : undefined))
  const price = PRICES[model]!
  const budget = budgetFor(task)
  if (worker ? !throughWorker(model) : throughWorker(model) || !takeApiKey()) {
    console.error(worker || throughWorker(model) ? `${model} can’t be asked this way.` : 'ANTHROPIC_API_KEY is missing.')
    throw closed()
  }
  const { shown, run } = toolsFor(task)
  const late = AbortSignal.timeout(task.timeoutMs ?? 20 * 60_000)
  const signal = task.signal ? AbortSignal.any([task.signal, late]) : late
  const stepsIn = !worker && STEPS_IN.has(model)
  const cache = { type: 'ephemeral' }

  const parts = pieces(task.prompt)
  const shared = shown.length && parts.length > 1 ? parts.length - 2 : -1
  const messages: Message[] = [{ role: 'user', content: parts.map((text, k) => ({ type: 'text', text, ...(k === shared ? { cache_control: cache } : {}) })) }]
  const fixed = {
    model,
    stream: true,
    system: [{ type: 'text', text: task.system, ...(shown.length ? { cache_control: cache } : {}) }],
    ...(shown.length ? { tools: shown, cache_control: cache } : {}),
    ...(task.effort || task.schema ? { output_config: { ...(task.effort ? { effort: task.effort } : {}), ...(task.schema ? { format: { type: 'json_schema', schema: plainSchema(task.schema) } } : {}) } } : {}),
    ...(stepsIn ? { fallbacks: 'default' } : {}),
  }
  const betas = stepsIn ? ['server-side-fallback-2026-07-01'] : []

  let spent = 0
  let turns = 0
  let unreadable = 0
  let want = task.book?.makesSet || !shown.length ? 32_000 : 16_000
  /** Tokens that are in the conversation already, and what was added since. */
  let before = 0
  let added = task.system.length / CHARS_PER_TOKEN + JSON.stringify(shown).length / CHARS_PER_TOKEN + task.prompt.length / CHARS_PER_TOKEN
  let release: (() => void) | null = shared >= 0 ? await afterTheFirst(JSON.stringify([fixed, parts.slice(0, shared + 1)]), signal) : null

  /** One turn of the conversation, asked again as often as it makes sense. */
  const turn = async (): Promise<Answer> => {
    for (let k = 1; ; k++) {
      const { maxTokens, giveBack } = await budget.take(price, (before * price.read + added * price.in * 1.25) / 1e6, want, signal)
      let cost = 0
      let pause = 0
      try {
        const a = await send({ ...fixed, max_tokens: maxTokens, messages }, betas, { seen: Math.ceil(before), fresh: Math.ceil(added) }, signal, {
          started: () => release?.(),
          toolStarted: (name, partial) => {
            const id = /"(scene\d+)"/.exec(partial)?.[1]
            if (id) task.onStart?.(name, id)
            return !!id
          },
        })
        cost = costOf(a.model, a.usage)
        turns++
        if (a.stop === 'max_tokens') {
          // Cut off in the middle: nothing in it can be used. Ask again with more room, if there is any.
          if (maxTokens < want) throw tooMuch()
          if (want >= 64_000) throw new ClaudeError('failed', 'Claude’s answer was too long.')
          want *= 2
          continue
        }
        if (a.stop === 'schema_enforcement_failed' && k < 3) continue
        return a
      } catch (err) {
        if (!(err instanceof Trouble)) throw err
        cost = err.spent
        console.error(new Date().toISOString(), err.message)
        if (!err.again) {
          // Our Worker counts too, and it has the last word.
          if (err.type === 'video_limit') throw tooMuch()
          if (err.type === 'studio_closed' || err.status === 401 || err.status === 402 || err.status === 403 || err.status === 404) throw closed()
          throw new ClaudeError('failed', err.message)
        }
        if (k >= pace.tries) throw busy()
        const grow = Math.min(pace.longestWait, pace.firstWait * 2 ** (k - 1))
        pause = err.waitMs ? Math.min(err.waitMs, 120_000) : grow / 2 + Math.random() * (grow / 2)
      } finally {
        giveBack(cost)
        spent += cost
      }
      release?.()
      await wait(pause, signal)
    }
  }

  try {
    while (turns < MOST_TURNS) {
      const a = await turn()
      release?.()
      release = null
      const u = a.usage
      before = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0)
      added = 0
      const content = keep(a.content)
      for (const b of content) if (b.type === 'text' && b.text) task.onText?.(String(b.text))

      if (a.stop === 'end_turn' || a.stop === 'stop_sequence') {
        const said = content.filter(b => b.type === 'text').map(b => String(b.text ?? ''))
        let data: unknown
        if (task.schema) {
          const read = readForm(said[said.length - 1] ?? '', task.schema as Record<string, unknown>)
          if ('bad' in read) {
            // Claude keeps to the form by itself. Others may not, and are told once or twice what was wrong with it.
            if (++unreadable > 2) throw new ClaudeError('failed', 'Claude’s plan couldn’t be read.')
            const again = `That answer can’t be used: ${read.bad}. Answer again with nothing but the JSON, in the form that was asked for.`
            messages.push({ role: 'assistant', content }, { role: 'user', content: [{ type: 'text', text: again }] })
            added = again.length / CHARS_PER_TOKEN
            continue
          }
          data = read.data
        }
        return { text: said.join('\n').trim(), data, costUsd: spent, turns, ms: Date.now() - started, model: a.model }
      }
      // The last model said no as well.
      if (a.stop === 'refusal') throw new ClaudeError('refused', 'Claude would rather not make this one into a video.')
      messages.push({ role: 'assistant', content })
      if (a.stop === 'pause_turn') continue
      if (a.stop !== 'tool_use') throw new ClaudeError('failed', `Claude stopped before it finished (${a.stop || 'no reason given'}).`)

      const results: Block[] = []
      for (const b of content.filter(x => x.type === 'tool_use')) {
        const name = String(b.name)
        task.onTool?.(name, (b.input ?? {}) as Record<string, unknown>)
        const r = await useTool(run.get(name), name, b.input ?? {}, signal)
        added += r.text.length / CHARS_PER_TOKEN + (r.images?.length ?? 0) * IMAGE_TOKENS
        results.push({
          type: 'tool_result',
          tool_use_id: b.id,
          content: [{ type: 'text', text: r.text || 'Done.' }, ...(r.images ?? []).map(i => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.base64 } }))],
          ...(r.failed ? { is_error: true } : {}),
        })
      }
      if (!results.length) throw new ClaudeError('failed', 'Claude asked for a tool and named none.')
      messages.push({ role: 'user', content: results })
    }
    throw new ClaudeError('failed', 'Claude went on for too long on this step.')
  } catch (err) {
    if (task.signal?.aborted) throw new ClaudeError('cancelled', 'Cancelled.')
    if (late.aborted) throw new ClaudeError('failed', 'Claude took too long on this step.')
    throw err
  } finally {
    release?.()
  }
}

/**
 * What goes back into the conversation: everything, unchanged, empty thinking included. Only when a second model took
 * over in the middle, the first one's half-done thoughts and tool calls are left out.
 */
function keep(content: Block[]): Block[] {
  const last = content.findLastIndex(b => b.type === 'fallback')
  return content.filter((b, k) => k > last || !['tool_use', 'thinking', 'redacted_thinking', 'connector_text'].includes(b.type))
}
