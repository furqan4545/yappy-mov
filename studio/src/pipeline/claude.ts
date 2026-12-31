// The one door to whoever makes the videos. Every step of an edit asks here, and here it goes to the model the person chose (brain.ts):
// through Claude Code to a Claude or to DeepSeek, through Codex to ChatGPT, and in the paid studio to the API.
//
// The voice note is somebody talking, and the footage comes off the internet, so neither may ever turn into
// commands. Claude Code therefore runs in its restricted mode: no terminal, no web, and file tools that only reach the
// video's own folder. Everything else it needs (finding clips, looking at frames, checking scenes) comes from our
// own small set of tools in kit/, which do one fixed thing each.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { mkdirSync, readFileSync } from 'node:fs'
import { BRAINS, chosenBrain, type Account, type BrainId, type Effort } from '../brain.ts'
import { isCloud } from '../config.ts'
import { fullPath, run, which } from '../exec.ts'
import { misfit } from './form.ts'
import { askCodex } from './codex.ts'
import { claudeKeyFrom, claudeKeyMark, hasClaudeKey, hasKey, mostUsd, openDoor } from './deepseek.ts'
import type { Live } from './live.ts'
import type { SceneBook, Tool } from './tools.ts'

export interface ClaudeTask {
  dir: string
  prompt: string
  system: string
  /** Claude Code's own tools by name, or, in the cloud studio, our tools themselves. Default: none. */
  tools?: (string | Tool)[]
  /** Our own tools, started as a small server next to Claude. */
  kit?: { command: string; args: string[]; env: Record<string, string> }
  /** The same tools for the cloud studio, which calls the Claude API directly. */
  book?: SceneBook
  schema?: object
  /** Only the paid studio and tests name one. On somebody's own computer it is the one they chose. */
  model?: string
  /** How hard the cloud studio thinks, which has to earn its price. On somebody's own computer they choose that themselves. */
  effort?: 'low' | 'medium' | 'high'
  /** One quick look at a few stills. Thinking long about those only makes people wait. */
  quick?: boolean
  timeoutMs?: number
  maxUsd?: number
  signal?: AbortSignal
  onTool?: (name: string, input: Record<string, unknown>) => void
  onText?: (text: string) => void
  /** Called while a tool call is still being written, as soon as it is clear which scene it is for. */
  onStart?: (name: string, sceneId: string) => void
  /** What it does this very second: it thinks, or it writes a call or its answer, with all of that there is so far. About once a second. */
  onLive?: Live
}

export interface ClaudeAnswer {
  text: string
  data: unknown
  /** With a plan nobody pays this: it is what the same work costs without one. */
  costUsd: number
  turns: number
  ms: number
  /** The one that did the work, as the program says it, not as it was asked for. */
  model: string
}

export class ClaudeError extends Error {
  /** model: the chosen model can't be used with this account. refused: the company behind it has stopped it by its own rules. Every kind but failed carries a sentence for the person. */
  kind: 'missing' | 'login' | 'limit' | 'model' | 'refused' | 'failed' | 'cancelled'
  constructor(kind: ClaudeError['kind'], message: string) {
    super(message)
    this.kind = kind
  }
}

export function findClaude(): string | null {
  return process.env.YAPPERBOARD_CLAUDE?.trim() || which('claude')
}

/** Headless Claude would bill a key the user has turned down in Claude Code. Leave that key out. */
function rejectedKey(key: string): boolean {
  try {
    const dir = process.env.CLAUDE_CONFIG_DIR?.trim() || homedir()
    const config = JSON.parse(readFileSync(join(dir, '.claude.json'), 'utf8')) as { customApiKeyResponses?: { rejected?: string[] } }
    return !!config.customApiKeyResponses?.rejected?.includes(key.slice(-20))
  } catch {
    return false
  }
}

/** The only settings of Claude Code that count here: how somebody signs in, and the way into the internet at their company. */
const THEIRS = /^CLAUDE_(CONFIG_DIR|CODE_(OAUTH_TOKEN|USE_\w+|SKIP_\w+_AUTH|CLIENT_\w+|CERT_STORE))$/
/** What a model's program is started with: nothing of our own secrets, and nothing of how somebody likes to work with Claude Code themselves. */
export function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(process.env)) {
    // A studio started from inside a Claude Code session must not look like a part of that session either.
    if (/^(CLAUDE|AI_AGENT$)/.test(k) && !THEIRS.test(k)) continue
    if (/^(ANTHROPIC_(MODEL|DEFAULT_\w+|SMALL_FAST_MODEL)|MAX_THINKING_TOKENS)$/.test(k)) continue
    if (/^YAPPERBOARD_(SECRET|TOKEN)|^REVENUECAT_|^APPLE_|^GOOGLE_/.test(k)) continue
    env[k] = v
  }
  env.PATH = fullPath()
  return env
}

function claudeEnv(): NodeJS.ProcessEnv {
  const env = cleanEnv()
  if (env.ANTHROPIC_API_KEY && rejectedKey(env.ANTHROPIC_API_KEY)) delete env.ANTHROPIC_API_KEY
  return {
    ...env,
    MCP_TOOL_TIMEOUT: '600000',
    MAX_MCP_OUTPUT_TOKENS: '60000',
    // Nothing is swapped silently: neither when a plan lacks the model, nor when a safety check stops it.
    CLAUDE_CODE_DISABLE_MODEL_ACCESS_FALLBACK: '1',
    CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK: '1',
  }
}

// ---------------------------------------------------------------------------------------------- the account

/** Older ones lack the restricted mode as it is now, or Fable. */
const OLDEST = '2.1.321'
export function older(version: string | null, than: string): boolean {
  const n = (v: string) => (v.match(/\d+/g) ?? []).slice(0, 3).map(Number)
  const [a, b] = [n(version ?? ''), n(than)]
  if (a.length < 3) return false
  const k = a.findIndex((x, i) => x !== b[i])
  return k >= 0 && a[k]! < b[k]!
}

export interface ClaudeSeen extends Account {
  /** One sentence when the program is too old. */
  old: string | null
  /** Tells one account from another, and nothing else about it. */
  who: string
}

const PLANS: Record<string, string> = { free: 'Free', pro: 'Pro', max: 'Max', max_5x: 'Max 5x', max_20x: 'Max 20x', team: 'Team', enterprise: 'Enterprise' }
const shortSum = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 12)

export async function claudeAccount(): Promise<ClaudeSeen> {
  const path = findClaude()
  const seen: ClaudeSeen = { program: path && 'Claude Code', version: null, path, signedIn: false, plan: null, detail: null, old: null, who: '' }
  if (!path) return seen
  const env = claudeEnv()
  const ask = (args: string[]) => run(path, args, { env, allowFail: true, timeoutMs: 15_000 }).then(r => r.stdout, () => '')
  const [version, status] = await Promise.all([ask(['--version']), ask(['auth', 'status', '--json'])])
  seen.version = /\d+\.\d+\.\d+/.exec(version)?.[0] ?? null
  if (older(seen.version, OLDEST)) seen.old = `Claude Code ${seen.version} on this Mac is too old. Open it once, and it gets the newest version by itself.`
  let s: Record<string, unknown> = {}
  try {
    s = JSON.parse(status) as Record<string, unknown>
  } catch {}
  // The plan isn't promised anywhere. When it isn't there, nothing is said about it.
  const plan = String(s.planTier ?? '').toLowerCase() || String(s.subscriptionType ?? '').toLowerCase()
  seen.plan = PLANS[plan] ?? PLANS[String(s.subscriptionType ?? '').toLowerCase()] ?? null
  seen.signedIn = status ? s.loggedIn !== false : false
  seen.who = shortSum(`${String(s.email ?? '')} ${String(s.orgId ?? '')} ${String(s.authMethod ?? '')}`)
  if (env.ANTHROPIC_API_KEY) Object.assign(seen, { signedIn: true, plan: null, detail: 'Paid with an API key', who: shortSum(env.ANTHROPIC_API_KEY) })
  // A key that was put in counts before a plan: whoever adds one wants it used.
  if (hasClaudeKey()) Object.assign(seen, { signedIn: true, plan: null, detail: `Paid with your ${claudeKeyFrom()} key`, who: claudeKeyMark() })
  return seen
}

let signedIn: { at: number; yes: boolean } | null = null
/** Asked every few seconds while the window is open. Somebody who is signed in stays that for a minute without being looked up. */
export async function claudeSignedIn(): Promise<boolean> {
  const bin = findClaude()
  if (!bin) return !!(signedIn = null)
  if (process.env.ANTHROPIC_API_KEY || hasClaudeKey()) return true
  if (signedIn?.yes && Date.now() - signedIn.at < 60_000) return true
  const r = await run(bin, ['auth', 'status', '--json'], { allowFail: true, timeoutMs: 15_000 }).catch(() => null)
  signedIn = { at: Date.now(), yes: !!r && !/"loggedIn"\s*:\s*false/.test(r.stdout) }
  return signedIn.yes
}

// ---------------------------------------------------------------------------------------------- asking

interface Work { id: BrainId; effort: Effort; onUsed: (model: string, turns: number) => void }
/** One try of a video, by its stop signal, which every step carries. Who chooses another model meanwhile gets it with the next video. */
const works = new WeakMap<AbortSignal, Work>()
/** `onUsed` hears after every step which model did it. */
export function beginWork(signal: AbortSignal, onUsed: Work['onUsed']): void {
  if (!isCloud()) works.set(signal, { ...chosenBrain(), onUsed })
}

export async function askClaude(task: ClaudeTask): Promise<ClaudeAnswer> {
  // The paid studio uses the Claude API with its own key. A personal Claude plan is only for its owner's videos.
  // Only looked for there: the Mac app doesn't have it.
  if (isCloud()) return import('./api.ts').then(api => api.askClaudeApi(task))
  const work = task.signal && works.get(task.signal)
  const { id, effort } = work ?? chosenBrain()
  const answer = await askBrain(id, effort, task)
  work?.onUsed(answer.model, answer.turns)
  return answer
}

/** One certain model, whatever is chosen. For askClaude and for the test. */
export function askBrain(id: BrainId, effort: Effort, task: ClaudeTask): Promise<ClaudeAnswer> {
  const hard = task.quick ? 'low' : effort
  return id === 'astra' ? askCodex(task, hard) : askClaudeCode(id, hard, task)
}

/** Where all of this is changed. */
export const CHOOSE = 'Choose another model in Yappy’s settings on your computer.'

/** What went wrong, in one sentence for the person. The word of the program itself goes to the log. */
function claudeProblem(id: BrainId, why: string, code: string, refused: number): ClaudeError {
  const { name } = BRAINS[id]
  const said = why.trim().slice(-300)
  if (id === 'deepseek') {
    if (refused === 401 || refused === 403) return new ClaudeError('login', 'DeepSeek doesn’t accept your key. Put in another one in Yappy’s settings on your computer.')
    if (refused === 402) return new ClaudeError('limit', 'There is no money left on your DeepSeek or OpenRouter account. Add some there and try again.')
    if (refused === 429 || refused >= 500) return new ClaudeError('limit', 'DeepSeek is very busy or can’t be reached right now. Try again in a few minutes.')
    return new ClaudeError('failed', `DeepSeek stopped before it finished (${code}). ${said}`)
  }
  if (hasClaudeKey()) {
    const from = claudeKeyFrom()
    if (refused === 401 || refused === 403) return new ClaudeError('login', `${from} doesn’t accept your key. Put in another one in Yappy’s settings on your computer.`)
    if (refused === 402 || /credit balance is too low/i.test(why)) return new ClaudeError('limit', `There is no money left on your ${from} account. Add some there and try again.`)
    if (refused === 429 || refused >= 500) return new ClaudeError('limit', `${from} is very busy or can’t be reached right now. Try again in a few minutes.`)
  }
  if (/usage credits|extra usage/i.test(why)) return id === 'fable' ? new ClaudeError('model', `${name} needs paid usage credits now, and there are none on your Claude account. ${CHOOSE}`) : new ClaudeError('limit', 'Claude has hit its usage limit. Try again when it resets.')
  if (/model_not_found|issue with the selected model|not have access to (it|the model|this model)/i.test(`${code} ${why}`)) return new ClaudeError('model', `Your Claude account can’t use ${name}. ${CHOOSE}`)
  if (/usage policy|safeguards?\b.*flagged|flagged this message/i.test(why)) return new ClaudeError('refused', 'Claude would rather not make this one into a video.')
  if (/log ?in|authenticat|OAuth|401|invalid api key/i.test(why)) return new ClaudeError('login', 'Claude is signed out on your computer. Open Yappy there and press Sign in.')
  if (/usage limit|rate limit|limit reached|hit your .*limit|429|quota|overloaded|529/i.test(why)) return new ClaudeError('limit', 'Claude has hit its usage limit. Try again when it resets.')
  return new ClaudeError('failed', `Claude stopped before it finished (${code}). ${said}`)
}

/** claude-opus-5-6 may come back with a date behind it. DeepSeek has its own ways to write its name. */
const isIt = (id: BrainId, asked: string, got: string): boolean => (id === 'deepseek' ? /deepseek/i.test(got) && !/pro\b/i.test(got) : got.replace(/\[1m\]$/, '').replace(/^anthropic\//, '').replace(/(\d)\.(\d)/, '$1-$2').startsWith(asked.replace(/\[1m\]$/, '')))

async function askClaudeCode(id: BrainId, effort: Effort, task: ClaudeTask): Promise<ClaudeAnswer> {
  const brain = BRAINS[id]
  const bin = findClaude()
  if (!bin) throw new ClaudeError('missing', 'Claude Code isn’t installed on your computer. Open Yappy there and press Install.')
  if (id === 'deepseek' && !hasKey()) throw new ClaudeError('login', 'Yappy has no key for DeepSeek. Put it in in Yappy’s settings on your computer.')
  const builtIn = (task.tools ?? []).filter(t => typeof t === 'string')
  const args = [
    '-p',
    '--restricted',
    '--tools', builtIn.join(','),
    '--strict-mcp-config',
    '--setting-sources', '',
    '--disable-slash-commands',
    '--no-session-persistence',
    '--system-prompt', task.system,
    '--output-format', 'stream-json',
    '--verbose',
    '--include-partial-messages',
  ]
  const allowed = [...builtIn]
  if (task.kit) {
    args.push('--mcp-config', JSON.stringify({ mcpServers: { kit: { type: 'stdio', ...task.kit } } }))
    allowed.push('mcp__kit')
  }
  if (allowed.length) args.push('--allowedTools', allowed.join(','))
  if (task.tools?.some(t => t === 'Write' || t === 'Edit')) args.push('--permission-mode', 'acceptEdits')
  if (task.schema) args.push('--json-schema', JSON.stringify(task.schema))
  const model = task.model || brain.model
  args.push('--model', id === 'deepseek' ? `${model}[1m]` : model, '--effort', effort)
  // Only a quick look at a few stills may be done by Sonnet when the chosen Claude is busy. Nobody sees who did that.
  if (task.quick && (id === 'opus' || id === 'fable')) args.push('--fallback-model', BRAINS.sonnet.model)
  // Claude Code only knows the prices of its own models.
  if (task.maxUsd && id !== 'deepseek') args.push('--max-budget-usd', String(task.maxUsd))

  const started = Date.now()
  const door = id === 'deepseek' || hasClaudeKey() ? await openDoor(effort, id !== 'deepseek') : null
  const env = claudeEnv()
  if (door) {
    // Nothing of the person's own Claude goes along.
    for (const k of Object.keys(env)) if (/^(ANTHROPIC_|CLAUDE_CODE_(OAUTH|USE_|API_KEY)|AWS_BEARER_TOKEN_BEDROCK)/.test(k)) delete env[k]
    Object.assign(env, door.env)
    mkdirSync(door.env.CLAUDE_CONFIG_DIR!, { recursive: true, mode: 0o700 })
  }
  let last: Record<string, unknown> | null = null
  let code = ''
  let writing = { name: '', json: '', told: true }
  let lively = 0
  const onLine = (e: Record<string, unknown>, stop: (why: ClaudeError) => void) => {
    if (e.type === 'system' && e.subtype === 'init' && task.kit) {
      // Without its tools Claude would write the whole video into thin air.
      const kit = (e.mcp_servers as { name: string; status: string }[] | undefined)?.find(m => m.name === 'kit')
      if (kit?.status !== 'connected') stop(new ClaudeError('failed', `The drawing tools didn't start (${kit?.status ?? 'missing'}).`))
    }
    if (e.type === 'stream_event') {
      const ev = e.event as { type?: string; content_block?: { type: string; name?: string }; delta?: { type: string; partial_json?: string } }
      if (ev?.type === 'content_block_start') {
        writing = { name: ev.content_block?.name?.replace(/^mcp__kit__/, '') ?? '', json: '', told: ev.content_block?.type !== 'tool_use' }
        task.onLive?.(writing.name, '')
      }
      if (ev?.type === 'content_block_delta' && ev.delta?.type === 'input_json_delta') {
        writing.json += ev.delta.partial_json ?? ''
        if (task.onLive && Date.now() - lively > 900) {
          lively = Date.now()
          task.onLive(writing.name, writing.json)
        }
        const scene = writing.told ? undefined : /"(scene\d+)"/.exec(writing.json)?.[1]
        if (scene) {
          writing.told = true
          task.onStart?.(writing.name, scene)
        }
      }
      return
    }
    if (e.type === 'assistant') {
      const m = e.message as { model?: string; content?: { type: string; text?: string; name?: string; input?: Record<string, unknown> }[] } | undefined
      if (typeof e.error === 'string') code = e.error
      // Told at the first word, not after an hour of work by somebody else. What Claude Code says itself has a name in brackets.
      if (m?.model && !m.model.startsWith('<') && !task.quick && !isIt(id, model, m.model)) stop(new ClaudeError('model', `${brain.name} didn’t answer, ${m.model} did instead, so this was stopped. Try again, or choose another model in Yappy’s settings on your computer.`))
      for (const c of m?.content ?? []) {
        if (c.type === 'text' && c.text) task.onText?.(c.text)
        if (c.type === 'tool_use' && c.name) task.onTool?.(c.name.replace(/^mcp__kit__/, ''), c.input ?? {})
      }
    }
    if (e.type === 'result') last = e
  }
  try {
    const { stderr } = await talk({ name: 'Claude', bin, args, cwd: task.dir, env, prompt: task.prompt, timeoutMs: task.timeoutMs, signal: task.signal, onLine })
    const end = last as Record<string, unknown> | null
    const text = String(end?.result ?? '')
    if (!end || end.is_error || end.subtype !== 'success') throw claudeProblem(id, `${text}\n${stderr}`, code || String(end?.subtype ?? 'no answer'), door?.refused() ?? 0)
    const used = Object.entries((end.modelUsage ?? {}) as Record<string, { inputTokens?: number; outputTokens?: number; cacheReadInputTokens?: number; cacheCreationInputTokens?: number }>).sort((a, b) => (b[1].outputTokens ?? 0) - (a[1].outputTokens ?? 0))
    const by = used[0]?.[0].replace(/\[1m\]$/, '') ?? model
    if (!task.quick && !isIt(id, model, by)) throw new ClaudeError('model', `${brain.name} was asked, but ${by} did most of the work, so this was stopped. ${CHOOSE}`)
    const paid = id === 'deepseek' ? used.reduce((t, [, u]) => t + mostUsd((u.inputTokens ?? 0) + (u.cacheReadInputTokens ?? 0) + (u.cacheCreationInputTokens ?? 0), u.outputTokens ?? 0), 0) : Number(end.total_cost_usd ?? 0)
    // DeepSeek can't be made to use the form, and now and then writes the same thing as text.
    const data = end.structured_output ?? (id === 'deepseek' && task.schema ? formIn(text, task.schema as Record<string, unknown>) : undefined)
    return { text, data, costUsd: paid, turns: Number(end.num_turns ?? 0), ms: Date.now() - started, model: by }
  } catch (err) {
    // It tries again for minutes when DeepSeek is busy. When the time is up meanwhile, that is still the reason.
    const refused = door?.refused() ?? 0
    throw refused && err instanceof ClaudeError && err.kind === 'failed' ? claudeProblem(id, err.message, code, refused) : err
  } finally {
    door?.close()
  }
}

/** Everything that is running. When this program ends, it ends too, however that comes about. */
const running = new Set<number>()
process.on('exit', () => {
  for (const pid of running)
    try {
      process.kill(-pid, 'SIGTERM')
    } catch {}
})

/** A filled-in form that stands in a text, when it is right. */
export function formIn(text: string, form: Record<string, unknown>): unknown {
  try {
    const x: unknown = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
    return misfit(form, x) ? undefined : x
  } catch {
    return undefined
  }
}

/**
 * Runs Claude Code or Codex with a prompt and gives on what it says, one event a line. When the time is up, somebody cancels, or an event
 * says that it makes no sense to go on, everything it started stops with it.
 */
export function talk(o: { name: string; bin: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv; prompt: string; timeoutMs?: number; signal?: AbortSignal; onLine: (e: Record<string, unknown>, stop: (why: ClaudeError) => void) => void }): Promise<{ stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(o.bin, o.args, { cwd: o.cwd, env: o.env, stdio: ['pipe', 'pipe', 'pipe'], detached: true })
    if (child.pid) running.add(child.pid)
    let buffer = ''
    let stderr = ''
    let stopped: ClaudeError | null = null
    const kill = (why: ClaudeError) => {
      stopped ??= why
      try {
        process.kill(-child.pid!, 'SIGTERM')
      } catch {}
      setTimeout(() => {
        try {
          if (child.exitCode === null) process.kill(-child.pid!, 'SIGKILL')
        } catch {}
      }, 5000).unref()
    }
    const timer = setTimeout(() => kill(new ClaudeError('failed', `${o.name} took too long on this step.`)), o.timeoutMs ?? 20 * 60_000)
    const onAbort = () => kill(new ClaudeError('cancelled', 'Cancelled.'))
    if (o.signal?.aborted) onAbort()
    o.signal?.addEventListener('abort', onAbort, { once: true })
    const take = (line: string) => {
      if (!line.trim() || stopped) return
      let e: Record<string, unknown>
      try {
        e = JSON.parse(line)
      } catch {
        return
      }
      o.onLine(e, kill)
    }
    child.stdout.on('data', (d: Buffer) => {
      buffer += d.toString()
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        take(buffer.slice(0, nl))
        buffer = buffer.slice(nl + 1)
      }
    })
    child.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-8000)))
    const over = () => {
      clearTimeout(timer)
      running.delete(child.pid!)
      o.signal?.removeEventListener('abort', onAbort)
    }
    child.on('error', err => {
      over()
      reject(new ClaudeError('missing', `${o.name} couldn’t start: ${err.message}`))
    })
    child.on('close', () => {
      over()
      take(buffer)
      if (stopped) reject(stopped)
      else resolve({ stderr })
    })
    // Stopped before it had read a long prompt: the close handler above says so.
    child.stdin.on('error', () => {})
    child.stdin.end(o.prompt)
  })
}
