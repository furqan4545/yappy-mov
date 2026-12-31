// What the Mac app shows while everything is made ready: Claude, what is downloaded once, and the phone.
// The app has no Terminal, so installing Claude Code and signing in are done from here, at the press of a button. The app itself is small:
// what it needs is downloaded when somebody has pressed Download, and from then on by itself, as often as it takes.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { homeDir, isCloud } from './config.ts'
import { accountChanged } from './brain.ts'
import { sizeOf } from './download.ts'
import { earParts, ensureEar, stopEar, type Part as EarPart } from './ear.ts'
import { fullPath, run } from './exec.ts'
import { claudeSignedIn, findClaude } from './pipeline/claude.ts'
import { speechModel, speechModelReady } from './pipeline/listen.ts'

export type ClaudeState = 'none' | 'installing' | 'signedOut' | 'signingIn' | 'ready'
/** One of the things that are downloaded once: hear is the speech model, draw the small Chrome that draws the pictures, the others see ear.ts. */
export interface Part extends Omit<EarPart, 'id'> { id: 'hear' | 'draw' | EarPart['id'] }
/** A phone that talks to this computer. `model`: "iPhone18,2" or "Google Pixel 9". */
export interface Phone { id: string; model: string; seen: number; /** It talked to us a moment ago. Only being known is no connection. */ here?: boolean; /** Its app said that it was being closed, and nothing since. */ asleep?: boolean }
export interface Setup {
  claude: ClaudeState
  /** The speech model: done, or how much of it is here (0 to 1). */
  model: boolean
  modelShare: number
  /** The small Chrome that draws the pictures. */
  browser: boolean
  /** One plain sentence when something didn't work. The app shows it next to a button that tries again. */
  problem: string | null
  /** When a phone last talked to this computer, in milliseconds. */
  phone: number | null
  /** ... and that was a moment ago. */
  phoneHere: boolean
  /** The phones by name, the last one first. Empty while only an older app has talked to us, which doesn't say what it runs on. */
  phones: Phone[]
  /** Everything that is downloaded once, in the order in which it is fetched. */
  parts: Part[]
  /** Somebody pressed Download, now or on another day. */
  asked: boolean
}

const PHONE = () => join(homeDir(), '.phone')
const PHONES = () => join(homeDir(), '.phones.json')
const ASKED = () => join(homeDir(), '.setup')
const state: Pick<Setup, 'claude' | 'problem' | 'phone' | 'phones' | 'asked'> = { claude: 'none', problem: null, phone: null, phones: [], asked: false }
let busy: ChildProcess | null = null

const SPEECH = 574_041_195
/** The Chrome that HyperFrames 0.10.7 wants, and what its packed file weighs. */
const CHROME = { version: '158.0.8127.88', bytes: 105_060_087 }
const chromeFolder = () => process.env.HYPERFRAMES_CACHE_DIR?.trim() || join(homedir(), '.cache', 'hyperframes')
const chromeReady = () => existsSync(join(chromeFolder(), 'chrome', 'chrome-headless-shell', `mac_arm-${CHROME.version}`, 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'))
/** HyperFrames doesn't say how far it is, but the file it is getting can be seen growing. */
function chromeShare(): number {
  try {
    const files = readdirSync(chromeFolder()).filter(f => f.startsWith('.chrome-staging-')).flatMap(f => readdirSync(join(chromeFolder(), f, 'chrome-headless-shell')).filter(x => x.endsWith('.zip')).map(x => join(chromeFolder(), f, 'chrome-headless-shell', x)))
    return Math.max(0, ...files.map(sizeOf)) / CHROME.bytes
  } catch {
    return 0
  }
}
const hear = { done: false, share: 0, problem: null as string | null }
/** `sure`: HyperFrames itself has said so since we were started. */
const draw = { done: false, sure: false, problem: null as string | null }

export function setup(): Setup {
  hear.done ||= speechModelReady()
  draw.done ||= chromeReady()
  const part = (id: 'hear' | 'draw', bytes: number, p: { done: boolean; problem: string | null }, share: number): Part => ({ id, bytes, share: p.done ? 1 : Math.min(0.99, share), done: p.done, problem: p.done ? null : p.problem })
  const parts = [part('hear', SPEECH, hear, hear.share), part('draw', CHROME.bytes, draw, chromeShare()), ...earParts()]
  const now = Date.now()
  return { ...state, phones: state.phones.map(p => ({ ...p, here: !p.asleep && now - p.seen < HERE })), phoneHere: !!state.phone && now - state.phone < HERE, model: hear.done, modelShare: parts[0]!.share, browser: draw.done, problem: state.problem ?? parts[0]!.problem ?? parts[1]!.problem, parts }
}

/** What a phone says about itself: "<its number>;<its model>". Only a name to show, so anything odd is left out. */
function aboutPhone(about: string): Pick<Phone, 'id' | 'model'> | null {
  const m = /^([A-Za-z0-9]{8,32});([A-Za-z0-9%.,()_+' -]{1,120})$/.exec(about)
  if (!m) return null
  try {
    const model = decodeURIComponent(m[2]!).replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 40)
    return model ? { id: m[1]!, model } : null
  } catch {
    return null
  }
}

/** While its app is open, a phone asks something every 8 seconds, or has a question open for 25. */
const HERE = 35_000
const written = { phones: 0, phone: 0 }
/** Every signed request of the phone comes by here. Written down at most once a minute. */
export function phoneSeen(about = ''): void {
  const now = Date.now()
  const who = aboutPhone(about)
  const known = who && state.phones.find(p => p.id === who.id)
  // Two phones that are both here keep their places. Whoever comes back after a while goes to the top.
  if (who && known && known.model === who.model && now - known.seen < 60_000) state.phones = state.phones.map(p => (p === known ? { ...p, seen: now, asleep: false } : p))
  else if (who) state.phones = [{ ...who, seen: now }, ...state.phones.filter(p => p.id !== who.id)].slice(0, 8)
  if (who && (!known || known.model !== who.model || now - written.phones >= 60_000)) {
    written.phones = now
    try {
      writeFileSync(PHONES(), JSON.stringify(state.phones), { mode: 0o600 })
    } catch {}
  }
  state.phone = now
  if (now - written.phone < 60_000) return
  written.phone = now
  try {
    writeFileSync(PHONE(), String(now), { mode: 0o600 })
  } catch {}
}

/** The app was closed on it, or it was locked. It isn't lost: it comes back when somebody opens the app, and its videos wait for it. */
export function phoneAsleep(about: string): void {
  const who = aboutPhone(about)
  state.phones = state.phones.map(p => (p.id === who?.id ? { ...p, asleep: true } : p))
}

/** A phone was disconnected: it isn't shown as connected any more. */
export function phoneLeft(about: string): void {
  const who = aboutPhone(about)
  state.phones = who ? state.phones.filter(p => p.id !== who.id) : []
  if (!state.phones.length) state.phone = null
  written.phones = written.phone = 0
  try {
    writeFileSync(PHONES(), JSON.stringify(state.phones), { mode: 0o600 })
    if (!state.phone) rmSync(PHONE(), { force: true })
  } catch {}
}

/** The setup is at the page "Your first video", so the phone opens the story when it says hello. */
let waitsForFirst = 0
export const firstVideoWanted = (): boolean => Date.now() - waitsForFirst < 15_000

/** Looks again whether Claude is there and signed in, unless it is being installed or signed in right now. */
export async function lookForClaude(): Promise<boolean> {
  if (busy) return false
  const was = state.claude
  const next: ClaudeState = !findClaude() ? 'none' : (await claudeSignedIn()) ? 'ready' : 'signedOut'
  if (!busy) state.claude = next
  if (next === 'ready' && was !== 'ready') state.problem = null
  return next === 'ready'
}

const quit = new AbortController()

const noRoom = (e: unknown): string | null => (/ENOSPC|no space left|not enough room/i.test(String((e as Error)?.message ?? e)) ? 'There is not enough free space on this Mac.' : null)

async function getSpeech(): Promise<void> {
  hear.problem = null
  await speechModel(share => (hear.share = share)).then(
    () => (hear.done = true),
    (e: unknown) => (hear.problem = noRoom(e) ?? 'The speech model couldn’t be downloaded. Check the internet connection and try again.'),
  )
}
let drawing: Promise<void> | null = null
async function getChrome(): Promise<void> {
  // Also when it seems to be there: HyperFrames knows best whether it is the right one.
  if (draw.sure) return
  draw.problem = null
  await run('hyperframes', ['browser', 'ensure'], { timeoutMs: 1_200_000, signal: quit.signal }).then(
    () => (draw.done = draw.sure = true),
    (e: unknown) => (draw.problem = noRoom(e) ?? 'The drawing tool couldn’t be downloaded. Check the internet connection and try again.'),
  )
}

/** What didn't work is tried again after half a minute. When nothing at all has come since the last time, after one minute, two, four …, and at
 *  last every half hour. */
const SOON = 30_000
const LATEST = 30 * 60_000
let wait = SOON / 2
let last = 0
let again: NodeJS.Timeout | undefined
function tryAgainLater(): void {
  const { parts } = setup()
  if (again || quit.signal.aborted || !parts.some(p => p.problem)) return
  const here = parts.reduce((sum, p) => sum + p.share * p.bytes, 0)
  wait = here > last ? SOON : Math.min(wait * 2, LATEST)
  last = here
  again = setTimeout(getReady, wait)
  again.unref()
}

/** Downloads what is missing: first the two things without which there is no video, then the rest. Only when somebody has asked for it once, or
 *  when the speech model is here already: then the app was set up before anybody was asked. What was cut short goes on where it stopped, and
 *  what is here is only looked at, so this may be called as often as somebody likes. */
export function getReady(): void {
  state.asked ||= existsSync(ASKED()) || speechModelReady()
  if (!state.asked || isCloud()) return
  clearTimeout(again)
  again = undefined
  drawing ??= getChrome().finally(() => (drawing = null))
  void Promise.all([getSpeech(), drawing])
    .then(() => {
      // These two don't wait until the rest is through, which can take long.
      if (hear.problem || draw.problem) tryAgainLater()
      return ensureEar()
    })
    .then(tryAgainLater)
}

function start(cmd: string, args: string[], as: ClaudeState, minutes: number, failed: string): void {
  if (busy) return
  state.problem = null
  state.claude = as
  const p = (busy = spawn(cmd, args, { cwd: homedir(), env: { ...process.env, PATH: fullPath() }, stdio: ['ignore', 'pipe', 'pipe'] }))
  let said = ''
  for (const s of [p.stdout, p.stderr]) s?.on('data', (d: Buffer) => (said = (said + d.toString()).slice(-2000)))
  const late = setTimeout(() => p.kill(), minutes * 60_000)
  const over = (code: number | null) => {
    if (busy !== p) return
    clearTimeout(late)
    busy = null
    if (code !== 0) console.error(`${cmd} ended with ${code}: ${said.trim().split('\n').at(-1) ?? ''}`)
    // Looked up anew for the model first, or the window says "signed out" for a moment right after somebody signed in.
    void accountChanged('claude').then(lookForClaude).then(ok => {
      if (!ok && code !== 0 && !(as === 'installing' && state.claude !== 'none')) state.problem = failed
    })
  }
  p.on('error', () => over(-1))
  p.on('exit', over)
}

/** What the buttons of the app do. */
export function act(what: string): boolean {
  if (what === 'claude-install') start('/bin/bash', ['-c', 'set -o pipefail; curl --proto "=https" -fsSL https://claude.ai/install.sh | bash'], 'installing', 15, 'Claude couldn’t be installed. Check the internet connection and try again.')
  else if (what === 'claude-login') {
    const claude = findClaude()
    if (!claude) return false
    // Pressed again because the browser window was closed: begin anew.
    const old = busy
    busy = null
    old?.kill()
    start(claude, ['auth', 'login'], 'signingIn', 10, 'Signing in didn’t work. Try again.')
  } else if (what === 'cancel') {
    const old = busy
    busy = null
    old?.kill()
    void lookForClaude()
  } else if (what === 'download') {
    state.asked = true
    try {
      writeFileSync(ASKED(), new Date().toISOString(), { mode: 0o600 })
    } catch {}
    getReady()
  } else if (what === 'first-video') {
    // Said again every few seconds while the page is open, so that it ends by itself with the window.
    waitsForFirst = Date.now()
  } else if (what === 'retry') {
    state.problem = null
    getReady()
    void lookForClaude()
  } else return false
  return true
}

export function begin(): void {
  if (existsSync(PHONE())) state.phone = Number(readFileSync(PHONE(), 'utf8')) || null
  try {
    state.phones = (JSON.parse(readFileSync(PHONES(), 'utf8')) as Phone[]).filter(p => p.id && p.model && p.seen)
  } catch {}
  getReady()
  void lookForClaude()
  setInterval(() => void lookForClaude(), 5000).unref()
}
export const stopSetup = (): void => {
  busy?.kill()
  quit.abort()
  stopEar()
}
