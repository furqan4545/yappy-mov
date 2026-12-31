// Whether this computer can make a video right now, and what is still missing when it can't. The one place that decides it: the phone hears it
// with every hello and doesn't record before it is so, the server takes no recording before it is so, and the window on this computer says the same.
// The copy of the voice and the B-roll folder aren't in here: nobody needs them for a video.
import { accountSeen, brainState, type BrainState } from './brain.ts'
import { setup, type Setup } from './setup.ts'

export interface Step {
  /** tools: everything that is downloaded once. ai: the model that makes the videos, with an account or a key it may use. */
  id: 'tools' | 'ai'
  done: boolean
  /** One plain sentence for the phone: what is missing, or how far it is. */
  text: string
}
/** `ready` is null while that can't be said yet: right after the start, or when something has only just gone missing. */
export interface Ready { ready: boolean | null; steps: Step[] }

/** Read on the phone, so what is "this Mac" here is "your Mac" there. Where to press is said by the window here. */
const forPhone = (why: string, name: string): string => {
  const first = why.split(/(?<=[.!?])\s+(?=\p{Lu})/u)[0]!.replace(/\b(on|at) this Mac\b/g, '$1 your Mac')
  return first.replace(/^Needs /, `${name} needs `)
}

function tools(s: Setup): Step {
  const left = s.parts.filter(p => !p.done)
  if (!left.length) return { id: 'tools', done: true, text: 'Ready' }
  if (!s.asked) return { id: 'tools', done: false, text: 'Press Download in Yappy on your Mac.' }
  const stuck = left.find(p => p.problem)
  // The names of the parts say nothing to anybody on the phone.
  if (stuck) return { id: 'tools', done: false, text: /free space/.test(stuck.problem!) ? 'There is not enough free space on your Mac.' : 'A download didn’t work. Your Mac tries again by itself. Check its internet.' }
  const all = s.parts.reduce((n, p) => n + p.bytes, 0), here = s.parts.reduce((n, p) => n + p.bytes * p.share, 0)
  return { id: 'tools', done: false, text: `Downloading, ${Math.min(99, Math.floor((here / all) * 100))}%` }
}

function ai(s: Setup, b: BrainState): Step {
  const one = b.brains.find(x => x.id === b.chosen)!
  const no = (text: string): Step => ({ id: 'ai', done: false, text })
  if (one.can === 'no') {
    // Their Claude plan is what most people use, and the setup is in the middle of it. "Claude Code" says nothing to anybody.
    if (one.maker === 'Anthropic' && !b.claudeKey) {
      if (s.claude === 'installing') return no('Claude is being installed.')
      if (s.claude === 'signingIn') return no('Finish signing in, in the browser on your Mac.')
      if (!b.accounts.claude.program) return no('Nothing chosen yet.')
      if (b.accounts.claude.plan === 'Free') return no('Your Claude plan is Free. Videos need Claude Pro or Max.')
    }
    return no(forPhone(one.why ?? `${one.name} can’t be used yet.`, one.name))
  }
  // Somebody pressed the button that tries it, and it can't do the work. Only that it didn't answer isn't in here: no internet or a plan that is
  // used up for an hour goes by without anybody doing something, and until then a recording waits.
  const t = one.tested
  if (t && !t.ok && (t.stays || t.checks.some(c => c.ok === false && c.id !== 'answer'))) return no(forPhone(t.problem ?? `${one.name} doesn’t work.`, one.name))
  return { id: 'ai', done: true, text: one.name }
}

export const stepsOf = (s: Setup, b: BrainState): Step[] => [tools(s), ai(s, b)]

/** After the start the accounts are looked up, and the Mac app brings the keys from the Keychain. */
const START = 20_000
/** A look at an account can go wrong once, on a computer that is busy with a video. Nobody's phone is locked for that. */
const SURE = 15_000
const since = { start: Date.now(), good: 0, bad: 0 }

export function judge(steps: Step[], known: boolean, now = Date.now()): boolean | null {
  if (!known) return null
  if (steps.every(s => s.done)) {
    since.good = now
    since.bad = 0
    return true
  }
  since.bad ||= now
  return now - since.start < START || (since.good > 0 && now - since.bad < SURE) ? null : false
}
/** For the tests. */
export const startAt = (now: number): void => void Object.assign(since, { start: now, good: 0, bad: 0 })

export function readiness(): Ready {
  const b = brainState()
  const steps = stepsOf(setup(), b)
  return { ready: judge(steps, accountSeen(b.chosen)), steps }
}

/** What the phone shows next to a recording that waits. */
export const notReady = (steps: Step[]): string => `Finish the setup in Yappy on your Mac. ${steps.find(s => !s.done)?.text ?? ''}`.trim()
