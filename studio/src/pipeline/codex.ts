// The same job as claude.ts for people who want OpenAI's model to make their videos: it runs OpenAI's own Codex, signed in with their
// ChatGPT, for one step of an edit. Codex is made for writing programs on somebody's computer, so nearly all it can do is switched off here:
// no terminal, no web, no apps, no memory, no helpers. What is left are our own tools.
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { BRAINS, type Account, type Effort } from '../brain.ts'
import { VERSION, homeDir } from '../config.ts'
import { run, which } from '../exec.ts'
import { CHOOSE, ClaudeError, cleanEnv, older, talk, type ClaudeAnswer, type ClaudeTask } from './claude.ts'

/** The one this was made with. Older ones don't know some of the switches below, and Codex stops at a switch it doesn't know. */
const OLDEST = '0.180.0'

/** Its own installer puts it into ~/.local/bin, Homebrew into its folder, and the ChatGPT app brings one along. */
const places = (): string[] => {
  const own = process.env.YAPPERBOARD_CODEX?.trim()
  if (own) return [own]
  const inApp = 'ChatGPT.app/Contents/Resources/codex-cli/bin/codex'
  return [which('codex'), join('/Applications', inApp), join(homedir(), 'Applications', inApp)].filter((p): p is string => !!p && existsSync(p))
}
let best: string | null = null
export const findCodex = (): string | null => (best && existsSync(best) ? best : (places()[0] ?? null))

// ---------------------------------------------------------------------------------------------- what it may do

const OFF = [
  'shell_tool', 'unified_exec', 'shell_snapshot', 'view_image', 'image_generation', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use',
  'apps', 'plugins', 'remote_plugin', 'tool_suggest', 'skill_mcp_dependency_install', 'hooks', 'memories', 'goals', 'multi_agent', 'sleep_tool',
]
/** Written the way Codex reads its settings, which for texts, lists and numbers is the same as JSON. */
const toml = (v: unknown): string =>
  v && typeof v === 'object' && !Array.isArray(v) ? `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}=${toml(x)}`).join(',')}}` : Array.isArray(v) ? `[${v.map(toml).join(',')}]` : JSON.stringify(v).replace(/\x7f/g, '\\u007f')
const set = (settings: Record<string, unknown>): string[] => Object.entries(settings).flatMap(([k, v]) => ['-c', `${k}=${toml(v)}`])

/** Its books about what it did lie with ours, not between those of the person's own Codex. */
const books = (): string => {
  const dir = join(homeDir(), 'codex')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

function settings(task: ClaudeTask, env: NodeJS.ProcessEnv): Record<string, unknown> {
  return {
    developer_instructions: task.system,
    // Nobody is there to say yes. What it can't do without asking, it can't do.
    approval_policy: 'never',
    'skills.include_instructions': false,
    'skills.bundled.enabled': false,
    project_doc_max_bytes: 0,
    include_permissions_instructions: false,
    include_environment_context: false,
    'analytics.enabled': false,
    'history.persistence': 'none',
    check_for_update_on_startup: false,
    sqlite_home: books(),
    // A whole act of a film, or all that is written on three pages.
    tool_output_token_limit: 60_000,
    ...(task.kit
      ? {
          'mcp_servers.kit': {
            ...task.kit,
            // Codex hands on next to nothing by itself. By name only: what is in them stays out of the list of running programs.
            env_vars: Object.keys(env).filter(k => /^\w+$/.test(k) && !/^(OPENAI|CODEX|ANTHROPIC|CLAUDE)_/.test(k)),
            // Without its tools it would write the whole video into thin air.
            required: true,
            startup_timeout_sec: 30,
            tool_timeout_sec: 600,
            default_tools_approval_mode: 'approve',
            // Our tools say in their form what everything is for. Shortened, it would have to guess.
            tool_input_schema_max_bytes: 200_000,
          },
          // Called one by one like everywhere else, not from a little program it writes first: then pictures reach it as pictures.
          'features.code_mode.direct_only_tool_namespaces': ['mcp__kit'],
        }
      : {}),
  }
}

// ---------------------------------------------------------------------------------------------- forms

type Form = Record<string, unknown>
const isForm = (x: unknown): x is Form => !!x && typeof x === 'object' && !Array.isArray(x)

/** OpenAI fills in every field of a form or refuses the form. A field that may be missing becomes one that may be empty. */
export function strict(form: Form): Form {
  const f: Form = { ...form }
  if (isForm(f.properties)) {
    const must = new Set((f.required as string[] | undefined) ?? [])
    f.properties = Object.fromEntries(Object.entries(f.properties).map(([k, v]) => [k, must.has(k) ? strict(v as Form) : orNull(strict(v as Form))]))
    f.required = Object.keys(f.properties as Form)
    f.additionalProperties = false
  }
  if (isForm(f.items)) f.items = strict(f.items)
  if (Array.isArray(f.anyOf)) f.anyOf = f.anyOf.map(x => strict(x as Form))
  return f
}
function orNull(f: Form): Form {
  if (Array.isArray(f.anyOf)) return f.anyOf.some(x => (x as Form).type === 'null') ? f : { ...f, anyOf: [...f.anyOf, { type: 'null' }] }
  const types = [f.type].flat()
  return types.includes('null') ? f : { ...f, type: [...types, 'null'], ...(Array.isArray(f.enum) ? { enum: [...f.enum, null] } : {}) }
}
/** And back: what is empty only because it had to be there is left out again. */
export function loose(form: Form, value: unknown): unknown {
  if (Array.isArray(value)) return isForm(form.items) ? value.map(x => loose(form.items as Form, x)) : value
  if (!isForm(value)) return value
  const kind = isForm(form.properties) ? form : (form.anyOf as Form[] | undefined)?.find(x => isForm(x.properties))
  if (!kind) return value
  const fields = kind.properties as Record<string, Form>
  const must = new Set((kind.required as string[] | undefined) ?? [])
  const mayBeNull = (f: Form) => [f.type].flat().includes('null') || !!(f.anyOf as Form[] | undefined)?.some(x => x.type === 'null')
  return Object.fromEntries(Object.entries(value).flatMap(([k, v]) => (v === null && fields[k] && !must.has(k) && !mayBeNull(fields[k]) ? [] : [[k, fields[k] ? loose(fields[k], v) : v]])))
}

// ---------------------------------------------------------------------------------------------- asking

function codexProblem(why: string, model: string): ClaudeError {
  const name = model === BRAINS.astra.model ? BRAINS.astra.name : model
  if (/model.{0,80}(not supported|does not exist|not available|not have access)|requires a newer version/i.test(why)) return new ClaudeError('model', `Your ChatGPT plan can’t use ${name}, it needs Plus or higher. ${CHOOSE}`)
  if (/not logged in|codex login|log in again|sign in again|refresh token|401|unauthorized/i.test(why)) return new ClaudeError('login', 'ChatGPT is signed out on your computer. Open Yappy’s settings there and press Sign In.')
  if (/usage limit|rate limit|429|quota|out of credits|too many requests|at capacity|overloaded/i.test(why)) return new ClaudeError('limit', 'ChatGPT has hit its usage limit. Try again when it resets.')
  if (/flagged|content policy|usage policies/i.test(why)) return new ClaudeError('refused', 'ChatGPT would rather not make this one into a video.')
  return new ClaudeError('failed', `ChatGPT stopped before it finished. ${why.trim().slice(-300)}`)
}

interface Item { type?: string; text?: string; phase?: string; server?: string; tool?: string; arguments?: unknown; message?: string }

export async function askCodex(task: ClaudeTask, effort: Effort): Promise<ClaudeAnswer> {
  const bin = findCodex()
  if (!bin) throw new ClaudeError('missing', 'Codex isn’t installed on your computer. Open Yappy’s settings there and press Install Codex.')
  if (task.tools?.some(t => typeof t === 'string')) throw new ClaudeError('failed', 'Codex has none of Claude Code’s own tools.')
  const model = task.model || BRAINS.astra.model
  const env = cleanEnv()
  const started = Date.now()
  const own = mkdtempSync(join(tmpdir(), 'yap-codex-'))
  try {
    const args = ['exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--sandbox', 'read-only', '--model', model, '--effort', effort, '--web-search', 'disabled', '--no-subagents', '-C', task.dir]
    if (task.schema) {
      const form = join(own, 'form.json')
      writeFileSync(form, JSON.stringify(strict(task.schema as Form)))
      args.push('--output-schema', form)
    }
    args.push(...OFF.flatMap(f => ['--disable', f]), ...set(settings(task, env)), '-')

    let text = ''
    let problem = ''
    let done = false
    let turns = 1
    const onLine = (e: Record<string, unknown>, stop: (why: ClaudeError) => void) => {
      const item = (e.item ?? {}) as Item
      // It says so when somebody else answers. Then this isn't what the person chose.
      const other = /model rerouted: *\S+ *(?:->|→) *([\w.-]+)/i.exec(String(item.message ?? e.message ?? ''))?.[1]
      if (other) return stop(new ClaudeError('model', `${BRAINS.astra.name} didn’t answer, ${other} did instead, so this was stopped. Try again, or choose another model in Yappy’s settings on your computer.`))
      if (e.type === 'item.started' && item.type === 'mcp_tool_call' && item.tool) {
        turns++
        const input = isForm(item.arguments) ? item.arguments : {}
        const scene = /"(scene\d+)"/.exec(JSON.stringify(input))?.[1]
        if (scene) task.onStart?.(item.tool, scene)
        task.onTool?.(item.tool, input)
      }
      if (e.type === 'item.completed' && item.type === 'agent_message' && item.text) {
        text = item.text
        task.onText?.(item.text)
      }
      // A line that breaks for a moment is told as an error too, and then it goes on. Only this one is the end.
      if (e.type === 'turn.failed') problem = String((e.error as { message?: string } | undefined)?.message ?? 'failed')
      if (e.type === 'turn.completed') done = true
    }
    const { stderr } = await talk({ name: 'ChatGPT', bin, args, cwd: task.dir, env, prompt: task.prompt, timeoutMs: task.timeoutMs, signal: task.signal, onLine })
    if (!done || problem) throw /MCP servers failed/i.test(stderr) ? new ClaudeError('failed', `The drawing tools didn't start. ${stderr.trim().slice(-200)}`) : codexProblem(problem || stderr, model)
    let data: unknown
    if (task.schema) {
      try {
        data = loose(task.schema as Form, JSON.parse(text))
      } catch {}
    }
    // Paid with a plan, and Codex names no price.
    return { text, data, costUsd: 0, turns, ms: Date.now() - started, model }
  } finally {
    rmSync(own, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------------------------------------- the account

export interface CodexSeen extends Account {
  /** One sentence when the program is too old. */
  old: string | null
  /** The models this account has. null: that couldn't be found out. */
  models: string[] | null
  /** Tells one account from another, and nothing else about it. */
  who: string
}

const PLANS: Record<string, string> = { free: 'Free', go: 'Go', plus: 'Plus', pro: 'Pro', prolite: 'Pro', promax: 'Pro', team: 'Business', business: 'Business', edu: 'Edu', edu_plus: 'Edu', edu_pro: 'Edu', enterprise: 'Enterprise' }

export async function codexAccount(): Promise<CodexSeen> {
  const seen: CodexSeen = { program: null, version: null, path: null, signedIn: false, plan: null, detail: null, old: null, models: null, who: '' }
  // The first one that is new enough: an old one that was forgotten somewhere doesn't stand in the way of the one in the ChatGPT app.
  best = null
  for (const path of places()) {
    const version = /\d+\.\d+\.\d+/.exec(await run(path, ['--version'], { env: cleanEnv(), allowFail: true, timeoutMs: 15_000 }).then(r => r.stdout, () => ''))?.[0] ?? null
    if (seen.path && older(version, OLDEST)) continue
    Object.assign(seen, { program: 'Codex', path, version })
    if (!older(version, OLDEST)) break
  }
  if (!seen.path) return seen
  best = seen.path
  if (older(seen.version, OLDEST)) return { ...seen, old: `Codex ${seen.version} on this Mac is too old. Update it, or the ChatGPT app it came with.` }
  const [account, models, limits] = await askServer(seen.path, [['account/read', {}], ['model/list', { includeHidden: true, limit: 200 }], ['account/rateLimits/read', undefined]])
  const a = (account as { account?: { type?: string; planType?: string; email?: string } | null } | null)?.account
  if (!a) return seen
  seen.signedIn = true
  seen.who = createHash('sha256').update(`${a.type} ${a.email ?? ''}`).digest('hex').slice(0, 12)
  seen.models = (models as { data?: { model: string }[] } | null)?.data?.map(m => m.model) ?? null
  if (a.type === 'apiKey') return { ...seen, detail: 'Paid with an API key' }
  seen.plan = PLANS[a.planType ?? ''] ?? (/enterprise|ent\d/.test(a.planType ?? '') ? 'Enterprise' : /business/.test(a.planType ?? '') ? 'Business' : null)
  const used = (limits as { rateLimits?: { primary?: { usedPercent?: number } | null } } | null)?.rateLimits?.primary?.usedPercent
  if (typeof used === 'number') seen.detail = `${Math.round(used)}% of it used`
  return seen
}

/** Asks Codex about itself, the way the ChatGPT app does. An answer that doesn't come is null. */
function askServer(bin: string, asks: [string, object | undefined][]): Promise<unknown[]> {
  return new Promise(resolve => {
    const answers: unknown[] = asks.map(() => null)
    let open = asks.length
    const p = spawn(bin, ['app-server', ...OFF.flatMap(f => ['--disable', f]), ...set({ 'analytics.enabled': false, sqlite_home: books() })], { cwd: tmpdir(), env: cleanEnv(), stdio: ['pipe', 'pipe', 'ignore'] })
    const say = (m: object) => p.stdin.write(`${JSON.stringify(m)}\n`)
    const late = setTimeout(() => p.kill(), 15_000)
    p.stdin.on('error', () => {})
    p.on('error', () => (clearTimeout(late), resolve(answers)))
    p.on('close', () => (clearTimeout(late), resolve(answers)))
    createInterface({ input: p.stdout }).on('line', line => {
      let m: { id?: number; method?: string; result?: unknown }
      try {
        m = JSON.parse(line)
      } catch {
        return
      }
      if (m.method || typeof m.id !== 'number') return
      if (m.id === 0) {
        say({ method: 'initialized' })
        asks.forEach(([method, params], k) => say({ id: k + 1, method, ...(params ? { params } : {}) }))
        return
      }
      answers[m.id - 1] = m.result ?? null
      if (--open === 0) p.stdin.end()
    })
    say({ id: 0, method: 'initialize', params: { clientInfo: { name: 'yappy', title: 'Yappy.mov', version: VERSION }, capabilities: null } })
  })
}
