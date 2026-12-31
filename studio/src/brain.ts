// Who makes the videos on somebody's own computer: which model is chosen, what is known about the accounts it needs, and whether it was
// tried and works. The agreement with the Mac app is docs/brain.md. The paid cloud studio has nothing to do with this file.
import { createHash } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { homeDir } from './config.ts'
import { fullPath } from './exec.ts'
import { runTest } from './pipeline/brain-test.ts'
import { claudeAccount, type ClaudeSeen } from './pipeline/claude.ts'
import { codexAccount, findCodex, type CodexSeen } from './pipeline/codex.ts'
import { balance, claudeBalance, claudeKeyFrom, hasClaudeKey, hasKey, keepClaudeKey, keepKey, keyFrom, keyMark, type Balance } from './pipeline/deepseek.ts'

export type BrainId = 'opus' | 'sonnet' | 'fable' | 'astra' | 'deepseek'
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export interface Check { id: 'program' | 'account' | 'answer' | 'shape' | 'tools' | 'sees'; ok: boolean | null; text: string }
export interface Tested { at: number; ok: boolean; seconds: number; usd: number | null; model: string | null; checks: Check[]; problem: string | null; /** It didn't answer for a reason that doesn't go by itself: signed out, a plan without it, no money. */ stays?: true }
export interface BrainInfo {
  id: BrainId
  name: string
  maker: 'Anthropic' | 'OpenAI' | 'DeepSeek'
  model: string
  about: string
  efforts: Effort[]
  can: 'yes' | 'no' | 'unknown'
  why: string | null
  tested: Tested | null
  testing: boolean
}
export interface Account { program: string | null; version: string | null; path: string | null; signedIn: boolean; plan: string | null; detail: string | null }
export interface BrainState { chosen: BrainId; effort: Effort | 'auto'; auto: Effort; brains: BrainInfo[]; claudeKey: boolean; accounts: { claude: Account; codex: Account; deepseek: Account } }

const ALL: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']
type Fixed = Pick<BrainInfo, 'name' | 'maker' | 'model' | 'about' | 'efforts'>
export const BRAINS: Record<BrainId, Fixed> = {
  opus: { name: 'Claude Opus 5.6', maker: 'Anthropic', model: 'claude-opus-5-6', efforts: ALL, about: 'The usual one. Makes the best videos, and uses a lot of your Claude plan.' },
  sonnet: { name: 'Claude Sonnet 5.6', maker: 'Anthropic', model: 'claude-sonnet-5-6', efforts: ALL, about: 'Quicker, and uses less of your Claude plan.' },
  // Claude Code asks before it takes paid credits for Fable only when somebody sits in front of it. For a program it just takes them.
  fable: { name: 'Claude Fable 5.2', maker: 'Anthropic', model: 'claude-fable-5-2', efforts: ALL, about: 'Claude’s largest model, and it uses your plan up fastest. When its part of your plan is used up, Claude takes paid usage credits without asking, if you have turned those on.' },
  astra: { name: 'GPT-6.3 Astra', maker: 'OpenAI', model: 'gpt-6.3-astra', efforts: ALL, about: 'OpenAI’s best model, through your ChatGPT plan: Plus or higher.' },
  deepseek: { name: 'DeepSeek V4.1 Flash', maker: 'DeepSeek', model: 'deepseek-flash', efforts: ['low', 'high', 'max'], about: 'The cheapest. You pay for what is used, with a key of your own from DeepSeek or OpenRouter.' },
}
const IDS = Object.keys(BRAINS) as BrainId[]
export const isBrain = (x: string): x is BrainId => IDS.includes(x as BrainId)
/** What people call it. A date behind the name of a model says nothing to them. */
export const modelName = (model: string): string => (/deepseek.*flash/i.test(model) ? BRAINS.deepseek.name : Object.values(BRAINS).find(b => model.startsWith(b.model))?.name) ?? model
export const isEffort =(x: string): x is Effort | 'auto' => x === 'auto' || ALL.includes(x as Effort)

// ---------------------------------------------------------------------------------------------- what is chosen, kept in brain.json

interface Kept { chosen: BrainId; effort: Effort | 'auto'; tested: Partial<Record<BrainId, Tested & { with: string }>> }
let kept_: Kept | null = null
let of = ''
const file = () => join(homeDir(), 'brain.json')
function kept(): Kept {
  if (kept_ && of === homeDir()) return kept_
  of = homeDir()
  let k: Partial<Kept> = {}
  try {
    k = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Kept>
  } catch {}
  return (kept_ = { chosen: isBrain(k.chosen ?? '') ? k.chosen! : 'opus', effort: isEffort(k.effort ?? '') ? k.effort! : 'auto', tested: k.tested ?? {} })
}
function keep(): void {
  writeFileSync(`${file()}.part`, JSON.stringify(kept(), null, 1), { mode: 0o600 })
  renameSync(`${file()}.part`, file())
}

/** How hard it really thinks. A model that doesn't know the wish takes the next harder one it knows. */
export function effortFor(id: BrainId, wish: Effort | 'auto'): Effort {
  const knows = BRAINS[id].efforts
  const hard = ALL.indexOf(wish === 'auto' ? 'xhigh' : wish)
  return knows.find(e => ALL.indexOf(e) >= hard) ?? knows[knows.length - 1]!
}

/** For whoever starts to make a video. */
export const chosenBrain = (): { id: BrainId; effort: Effort } => ({ id: kept().chosen, effort: effortFor(kept().chosen, kept().effort) })

export function chooseBrain(id: BrainId, effort?: Effort | 'auto'): void {
  Object.assign(kept(), { chosen: id, ...(effort ? { effort } : {}) })
  keep()
}

/** A key from Anthropic or OpenRouter, for Claude's own models. */
export function setClaudeKey(key: string | null): void {
  if (!keepClaudeKey(key)) return
  seen.claudeKey = notSeen()
  seen.claude = notSeen()
  void look()
}

/** Somebody has just put in a key or signed in somewhere. When the model that is chosen can't be used, that was meant to be the one. */
export function useInstead(id: BrainId): void {
  const now = kept().chosen
  if (now !== id && BRAINS[now].maker !== BRAINS[id].maker && judge(now).can === 'no') chooseBrain(id)
}
/** They signed in once more: what a test said about the account before that isn't true any more. */
export async function accountChanged(which: 'claude' | 'codex'): Promise<void> {
  for (const [id, t] of Object.entries(kept().tested) as [BrainId, Tested][]) if ((id === 'astra') === (which === 'codex') && id !== 'deepseek' && accountFailed(t)) delete kept().tested[id]
  keep()
  // One that is under way was asked before.
  await seen[which].busy
  forget(which)
  await look()
}
const accountFailed = (t: Tested | null | undefined): boolean => !!t?.checks.some(c => c.id === 'account' && c.ok === false)

export function setKey(key: string | null): void {
  if (!keepKey(key)) return
  // A new one, not the old one emptied: an answer about the key from before may still be on its way.
  seen.deepseek = notSeen()
  void look()
}

// ---------------------------------------------------------------------------------------------- the accounts

/** Something that takes a moment to find out. It is shown as it was last seen, and looked at again when that is too long ago. */
export interface Seen<T> { at: number; now: T | null; busy: Promise<void> | null }
export const notSeen = <T>(): Seen<T> => ({ at: 0, now: null, busy: null })
const seen = { claude: notSeen<ClaudeSeen>(), codex: notSeen<CodexSeen>(), deepseek: notSeen<Balance>(), claudeKey: notSeen<Balance>() }
const NOBODY: Account = { program: null, version: null, path: null, signedIn: false, plan: null, detail: null }

function forget(which: keyof typeof seen): void {
  seen[which].at = 0
}
export function lookAgain<T>(s: Seen<T>, age: number, get: () => Promise<T>): Promise<void> {
  if (s.busy || Date.now() - s.at < age) return s.busy ?? Promise.resolve()
  return (s.busy = get()
    .then(x => void (s.now = x), () => {})
    .finally(() => ((s.at = Date.now()), (s.busy = null))))
}
/** Somebody who is signed in stays that for a while. Where something is missing it is looked at more often, because it may be on its way. */
function look(): Promise<unknown> {
  // Whoever adds money or a better plan looks at the window to see it work.
  const money = (b: Balance | null) => (b && !b.available ? 15_000 : 300_000)
  const codex = seen.codex.now
  return Promise.all([
    lookAgain(seen.claude, seen.claude.now?.signedIn ? 60_000 : 5000, claudeAccount),
    lookAgain(seen.codex, !codex?.signedIn ? 10_000 : kept().chosen === 'astra' && codex.models && !codex.models.includes(BRAINS.astra.model) ? 20_000 : 300_000, codexAccount),
    hasKey() ? lookAgain(seen.deepseek, money(seen.deepseek.now), balance) : (seen.deepseek.now = null),
    hasClaudeKey() ? lookAgain(seen.claudeKey, money(seen.claudeKey.now), claudeBalance) : (seen.claudeKey.now = null),
  ])
}

// ---------------------------------------------------------------------------------------------- what is known about each

/** Free and Go have the small models only. */
const SMALL = /^(Free|Go)$/

function judge(id: BrainId): Pick<BrainInfo, 'can' | 'why'> {
  const no = (why: string) => ({ can: 'no' as const, why })
  const { name } = BRAINS[id]
  if (id === 'astra') {
    const a = seen.codex.now
    if (!a) return { can: 'unknown', why: null }
    if (!a.program) return no('Needs OpenAI’s Codex on this Mac.')
    if (a.old) return no(a.old)
    if (!a.signedIn) return no('ChatGPT is signed out. Sign in under Accounts.')
    if (!a.models) return { can: 'unknown', why: null }
    if (a.models.includes(BRAINS.astra.model)) return { can: 'yes', why: null }
    return no(a.plan && SMALL.test(a.plan) ? `Your ChatGPT plan is ${a.plan}, and ${name} needs Plus or higher.` : `Your ChatGPT ${a.plan ? `plan (${a.plan})` : 'account'} doesn’t have ${name}.`)
  }
  const c = seen.claude.now
  if (!c) return { can: 'unknown', why: null }
  if (!c.program) return no(id === 'deepseek' ? 'Needs Claude Code on this Mac, which works with DeepSeek too. You don’t have to sign in to Claude.' : 'Needs Claude Code on this Mac.')
  if (c.old) return no(c.old)
  if (id === 'deepseek') {
    const b = seen.deepseek.now
    if (!hasKey()) return no('Needs a key from DeepSeek or OpenRouter. Put it in under Accounts.')
    if (b?.refused) return no(`${keyFrom()} doesn’t accept this key. Put in another one.`)
    if (b && !b.available) return no(`There is no money left on your ${keyFrom()} account. Add some on ${keyFrom() === 'OpenRouter' ? 'openrouter.ai' : 'platform.deepseek.com'}.`)
    return b ? { can: 'yes', why: null } : { can: 'unknown', why: null }
  }
  if (hasClaudeKey()) {
    const b = seen.claudeKey.now
    if (b?.refused) return no(`${claudeKeyFrom()} doesn’t accept this key. Put in another one.`)
    if (b && !b.available) return no(`There is no money left on your ${claudeKeyFrom()} account.`)
    return b ? { can: 'yes', why: null } : { can: 'unknown', why: null }
  }
  if (!c.signedIn) return no('Claude is signed out. Sign in under Accounts, or use a key.')
  if (c.plan === 'Free') return no('Your Claude plan is Free, and Claude Code needs Pro or higher.')
  // Whether a plan has Fable left, and what a company allows, is only known by asking it: that is the test.
  return { can: id !== 'fable' && c.plan && !/Enterprise/.test(c.plan) ? 'yes' : 'unknown', why: null }
}

/** The account behind it has been looked at since we were started. */
export const accountSeen = (id: BrainId): boolean => !!(id === 'astra' ? seen.codex.now : seen.claude.now)

/** Changes with everything a test depends on. The key and the name of the account are only in it as a short sum. */
function mark(id: BrainId): string | null {
  const a = id === 'astra' ? seen.codex.now : seen.claude.now
  if (!a) return null
  const parts = id === 'deepseek' ? [a.version, a.path, keyMark()] : [a.version, a.path, a.signedIn, a.plan, a.who]
  return createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 12)
}

const testing = new Map<BrainId, Promise<Tested>>()

export function brainState(): BrainState {
  void look()
  const k = kept()
  const brains = IDS.map((id): BrainInfo => {
    const { with: under, ...last } = k.tested[id] ?? { with: '' }
    // Right after the start nothing is known about the accounts yet, and the last test is shown as it is.
    const paid = id === 'deepseek' ? seen.deepseek : hasClaudeKey() && id !== 'astra' ? seen.claudeKey : null
    // There was no money left then, and there is now.
    const filled = 'at' in last && !last.ok && /no money left/i.test(last.problem ?? '') && !!paid?.now?.available && paid.at > last.at
    const counts = 'at' in last && !filled && [null, under].includes(mark(id)) && (id !== 'deepseek' || hasKey())
    return { id, ...BRAINS[id], ...judge(id), tested: counts ? (last as Tested) : null, testing: testing.has(id) }
  })
  const plain = (a: Account | null): Account => (a ? { program: a.program, version: a.version, path: a.path, signedIn: a.signedIn, plan: a.plan, detail: a.detail } : NOBODY)
  const claude = plain(seen.claude.now), b = seen.deepseek.now
  return {
    chosen: k.chosen,
    effort: k.effort,
    auto: effortFor(k.chosen, 'auto'),
    brains,
    claudeKey: hasClaudeKey(),
    accounts: {
      claude: hasClaudeKey() && seen.claudeKey.now?.detail ? { ...claude, detail: seen.claudeKey.now.detail } : claude,
      codex: { ...plain(seen.codex.now), ...((working ?? sorry) ? { detail: working ?? sorry } : {}) },
      deepseek: { ...claude, plan: null, signedIn: hasKey() && !b?.refused, detail: hasKey() ? (b?.detail ?? null) : null },
    },
  }
}

/** The real thing in small, see brain-test.ts. Pressed twice, it is still one test. */
export function testBrain(id: BrainId): Promise<Tested> {
  const now = testing.get(id)
  if (now) return now
  const p = (async () => {
    forget(id === 'astra' ? 'codex' : 'claude')
    if (id === 'deepseek') forget('deepseek')
    await look()
    const account = id === 'astra' ? seen.codex.now : seen.claude.now
    const t = await runTest({ id, effort: id === kept().chosen ? chosenBrain().effort : effortFor(id, 'auto'), account: account ?? { ...NOBODY, old: null }, why: judge(id).why, detail: seen.deepseek.now?.detail ?? null })
    kept().tested[id] = { ...t, with: mark(id) ?? '' }
    keep()
    // What is left on the account has changed.
    if (id === 'deepseek') forget('deepseek')
    return t
  })().finally(() => testing.delete(id))
  testing.set(id, p)
  return p
}

// ---------------------------------------------------------------------------------------------- installing and signing in

/** What is being done for Codex right now, for its line in the window. */
let working: string | null = null
/** Why it didn't work the last time, until it is tried again. */
let sorry: string | null = null
let codexBusy: ChildProcess | null = null

function start(cmd: string, args: string[], says: string, minutes: number, env: NodeJS.ProcessEnv = {}): void {
  const p = (codexBusy = spawn(cmd, args, { cwd: homedir(), env: { ...process.env, ...env, PATH: fullPath() }, stdio: ['ignore', 'pipe', 'pipe'] }))
  working = says
  sorry = null
  let said = ''
  for (const s of [p.stdout, p.stderr]) s?.on('data', (d: Buffer) => (said = (said + d.toString()).slice(-2000)))
  const late = setTimeout(() => p.kill(), minutes * 60_000)
  const over = (code: number | null) => {
    clearTimeout(late)
    if (codexBusy !== p) return
    codexBusy = null
    // The address of the sign-in page stands in what it says, so only that it failed is written down.
    if (code !== 0) console.error(`Codex: ${args.includes('login') ? 'signing in' : 'installing'} ended with ${code}.${args.includes('login') ? '' : ` ${said.trim().split('\n').at(-1) ?? ''}`}`)
    const login = args.includes('login')
    if (code !== 0) sorry = login ? 'Signing in didn’t work. Try again.' : 'Codex couldn’t be installed. Check the internet connection and try again.'
    void accountChanged('codex').then(() => {
      if (!codexBusy) working = null
      if (login && code === 0 && judge('astra').can !== 'no') useInstead('astra')
    })
  }
  p.on('error', () => over(-1))
  p.on('exit', over)
}

/** The buttons for Codex. Those for Claude are in setup.ts, because the first start needs them too. */
export function codexAct(what: string): boolean {
  if (what === 'codex-install') {
    if (codexBusy || findCodex()) return !!codexBusy
    start('/bin/sh', ['-c', 'set -e; f="$(mktemp)"; trap \'rm -f "$f"\' EXIT; curl --proto "=https" -fsSL -o "$f" https://chatgpt.com/codex/install.sh; sh "$f"'], 'Installing', 15, { CODEX_NON_INTERACTIVE: '1' })
  } else if (what === 'codex-login') {
    const codex = findCodex()
    if (!codex) return false
    // Pressed again because the browser window was closed: begin anew.
    const old = codexBusy
    codexBusy = null
    old?.kill()
    start(codex, ['login'], 'Waiting for you in the browser', 10)
  } else return false
  return true
}

export const stopBrain = (): void => void codexBusy?.kill()
