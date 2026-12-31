// DeepSeek speaks the same language as Claude, so Claude Code works with it like with Claude. Only the key never gets to Claude Code: what
// a program is started with can be read by every other program of the same person, and Claude Code hands it on to all it starts itself. So
// Claude Code talks to a small door on this computer that is open for one task only. Here the key is put in, and the rest goes to DeepSeek.
import { createHash, randomBytes } from 'node:crypto'
import { createServer, request as plainRequest, type IncomingMessage, type ServerResponse } from 'node:http'
import { request as safeRequest } from 'node:https'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { sameText } from '../auth.ts'
import { homeDir } from '../config.ts'

/** Tests have their own. */
export const deepseekAt = { url: 'https://api.deepseek.com', router: 'https://openrouter.ai', claude: 'https://api.anthropic.com' }
/** The same model at OpenRouter, for people who have a key from there. */
const AT_ROUTER = 'deepseek/deepseek-v4.1-flash-1214'
const fromRouter = (k: string | null): boolean => !!k?.startsWith('sk-or-')
/** Who the key is from, for sentences. */
export const keyFrom = (): 'DeepSeek' | 'OpenRouter' => (fromRouter(key) ? 'OpenRouter' : 'DeepSeek')
/** Dollars per million tokens at the dearer time of the day, from its price list on 28 Dec 2026. At night it is half. */
const PRICE = { in: 0.3, out: 1.2 }
export const mostUsd = (input: number, output: number): number => (input * PRICE.in + output * PRICE.out) / 1e6

/** Only ever here. It comes from the Keychain by way of the Mac app, and is gone when this program ends. */
let key: string | null = null
/** True when it is another one than before. */
export function keepKey(next: string | null): boolean {
  const was = key
  key = next?.trim() || null
  return key !== was
}
export const hasKey = (): boolean => key !== null
/** Tells one key from another, and says nothing about it. */
export const keyMark = (): string => (key ? createHash('sha256').update(`yappy ${key}`).digest('hex').slice(0, 8) : '')

// The same door lets somebody use Claude's own models without a Claude plan: with a key from Anthropic, or from OpenRouter.
let claudeKey: string | null = null
export function keepClaudeKey(next: string | null): boolean {
  const was = claudeKey
  claudeKey = next?.trim() || null
  return claudeKey !== was
}
export const hasClaudeKey = (): boolean => claudeKey !== null
export const claudeKeyFrom = (): 'Anthropic' | 'OpenRouter' => (fromRouter(claudeKey) ? 'OpenRouter' : 'Anthropic')
export const claudeKeyMark = (): string => (claudeKey ? createHash('sha256').update(`yappy ${claudeKey}`).digest('hex').slice(0, 8) : '')
/** claude-opus-5-6 is called anthropic/claude-opus-5.6 there. */
export const atRouter = (model: string): string => model.replace(/\[1m\]$/, '').replace(/^claude-([a-z]+)-(\d+)-(\d+).*$/, 'anthropic/claude-$1-$2.$3')
/** Whether the key is let in, without paying for anything. Only OpenRouter says how much money is left. */
export async function claudeBalance(): Promise<Balance> {
  if (fromRouter(claudeKey)) return routerBalance(claudeKey!)
  const r = await fetch(`${deepseekAt.claude}/v1/models?limit=1`, { headers: { 'x-api-key': claudeKey ?? '', 'anthropic-version': '2023-06-01' }, redirect: 'error', signal: AbortSignal.timeout(10_000) })
  if (r.status === 401 || r.status === 403) return { available: false, refused: true, detail: null }
  if (!r.ok) throw new Error(`Anthropic said ${r.status}.`)
  return { available: true, refused: false, detail: 'Paid with your Anthropic key' }
}

export interface Balance { available: boolean; refused: boolean; detail: string | null }
async function routerBalance(k: string): Promise<Balance> {
  const r = await fetch(`${deepseekAt.router}/api/v1/credits`, { headers: { authorization: `Bearer ${k}`, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(10_000) })
  if (r.status === 401) return { available: false, refused: true, detail: null }
  if (!r.ok) throw new Error(`OpenRouter said ${r.status}.`)
  const { data } = (await r.json()) as { data?: { total_credits?: number; total_usage?: number } }
  const left = (data?.total_credits ?? 0) - (data?.total_usage ?? 0)
  return { available: left > 0, refused: false, detail: left > 0 ? `$${left.toFixed(2)} left at OpenRouter` : 'No money left at OpenRouter' }
}
export async function balance(): Promise<Balance> {
  if (fromRouter(key)) return routerBalance(key!)
  const r = await fetch(`${deepseekAt.url}/user/balance`, { headers: { authorization: `Bearer ${key}`, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(10_000) })
  if (r.status === 401) return { available: false, refused: true, detail: null }
  if (!r.ok) throw new Error(`DeepSeek said ${r.status}.`)
  const b = (await r.json()) as { is_available?: boolean; balance_infos?: { currency?: string; total_balance?: string }[] }
  const money = (b.balance_infos ?? []).filter(x => Number(x.total_balance) > 0).map(x => `${x.currency === 'CNY' ? '¥' : x.currency === 'USD' ? '$' : `${x.currency} `}${Number(x.total_balance).toFixed(2)}`)
  return { available: b.is_available !== false, refused: false, detail: money.length ? `${money.join(' and ')} left` : 'No money left' }
}

export interface Door {
  /** What Claude Code is started with instead of a sign-in. */
  env: Record<string, string>
  /** What DeepSeek refused the last question with, or 0. */
  refused: () => number
  close: () => void
}

const MOST = 64 * 1024 * 1024
const KEEP = ['content-type', 'accept', 'anthropic-version', 'anthropic-beta']

/** `claude`: for one of Claude's own models, with the key for those. */
export async function openDoor(effort: string, claude = false): Promise<Door> {
  const mine = claude ? claudeKey : key
  if (!mine) throw new Error(claude ? 'There is no key for Claude.' : 'There is no key for DeepSeek.')
  // Whoever finds the door still needs this, and after the task it opens nothing any more.
  const pass = randomBytes(24).toString('hex')
  let refused = 0
  const server = createServer((req, res) => {
    const say = (status: number, message: string) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } }))
    const path = (req.url ?? '').split('?')[0]
    if (req.method === 'HEAD') return void res.writeHead(200).end()
    if (!sameText(req.headers.authorization ?? '', `Bearer ${pass}`)) return say(403, 'This is not for you.')
    if (req.method !== 'POST' || path !== '/v1/messages') return say(404, 'Not here.')
    hand(req, res, mine, claude, status => (refused = status >= 400 ? status : 0)).catch(() => {
      refused = 502
      if (res.headersSent) res.destroy()
      else say(502, `${claude ? claudeKeyFrom() : 'DeepSeek'} can’t be reached.`)
    })
  })
  await new Promise<void>((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok))
  // A program that is on its way out doesn't have to wait for this.
  server.unref()
  return {
    env: claude ? {
      ANTHROPIC_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      ANTHROPIC_AUTH_TOKEN: pass,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      ENABLE_TOOL_SEARCH: 'false',
      // Not the folder of somebody's own sign-in: that would be used instead of the key.
      CLAUDE_CONFIG_DIR: join(homeDir(), 'claude-key'),
    } : {
      ANTHROPIC_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      ANTHROPIC_AUTH_TOKEN: pass,
      ANTHROPIC_MODEL: 'deepseek-flash[1m]',
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'deepseek-flash[1m]',
      ANTHROPIC_DEFAULT_SONNET_MODEL: 'deepseek-flash[1m]',
      ANTHROPIC_DEFAULT_HAIKU_MODEL: 'deepseek-flash',
      CLAUDE_CODE_SUBAGENT_MODEL: 'deepseek-flash',
      CLAUDE_CODE_EFFORT_LEVEL: effort,
      CLAUDE_CODE_AUTO_COMPACT_WINDOW: '786432',
      // Otherwise 32,000 for a model it doesn't know, and a hard thought together with a whole act of a film can be longer.
      CLAUDE_CODE_MAX_OUTPUT_TOKENS: '64000',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      ENABLE_TOOL_SEARCH: 'false',
      // A folder of its own, where nobody is signed in: the person's own Claude is neither needed nor touched.
      CLAUDE_CONFIG_DIR: join(homeDir(), 'deepseek'),
    },
    refused: () => refused,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

async function hand(req: IncomingMessage, res: ServerResponse, mine: string, claude: boolean, onStatus: (status: number) => void): Promise<void> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of req) {
    size += (part as Buffer).length
    if (size > MOST) throw new Error('too big')
    parts.push(part as Buffer)
  }
  const said = JSON.parse(Buffer.concat(parts).toString('utf8')) as Asked & { model?: string }
  const asked = claude ? said : fit(said)
  // OpenRouter hands it on to whoever runs the model. Only to those who don't keep what they are sent to train on it.
  const body = Buffer.from(JSON.stringify(fromRouter(mine) ? { ...asked, model: claude ? atRouter(said.model ?? '') : AT_ROUTER, provider: { data_collection: 'deny' } } : asked))
  const to = fromRouter(mine) ? new URL('/api/v1/messages', deepseekAt.router) : claude ? new URL('/v1/messages', deepseekAt.claude) : new URL('/anthropic/v1/messages', deepseekAt.url)
  const headers = Object.fromEntries(KEEP.flatMap(k => (req.headers[k] ? [[k, String(req.headers[k])]] : [])))
  await new Promise<void>((ok, no) => {
    // Node's own request: fetch gives up when nothing comes for five minutes, and a hard thought can take longer.
    const out = (to.protocol === 'https:' ? safeRequest : plainRequest)(to, { method: 'POST', headers: { ...headers, ...(claude && !fromRouter(mine) ? { 'x-api-key': mine } : { authorization: `Bearer ${mine}` }), 'content-length': body.length } }, answer => {
      onStatus(answer.statusCode ?? 500)
      // Not let in: Claude Code tries that for minutes, because its own sign-in may come back. A key doesn't, so it is told in another way.
      res.writeHead(answer.statusCode === 401 || answer.statusCode === 403 ? 400 : (answer.statusCode ?? 502), Object.fromEntries(['content-type', 'retry-after', 'request-id'].flatMap(k => (answer.headers[k] ? [[k, String(answer.headers[k])]] : []))))
      answer.pipe(res)
      answer.on('error', no)
      answer.on('end', ok)
    })
    out.on('error', no)
    // Stopped here means stopped there: nobody pays for an answer that is not read.
    res.on('close', () => out.destroy())
    out.end(body)
  })
}

interface Asked { thinking?: { type?: string }; tool_choice?: { type?: string }; metadata?: unknown }
/** What DeepSeek doesn't take, put the way it does. */
export function fit(body: Asked): Asked {
  // Numbers that say which computer this is. DeepSeek has no use for them.
  const { metadata: _, ...rest } = body
  // While it thinks it can't be made to use one certain tool. Asked in words it does it as well.
  if (rest.thinking?.type !== 'disabled' && /^(tool|any)$/.test(rest.tool_choice?.type ?? '')) rest.tool_choice = { type: 'auto' }
  return rest
}
