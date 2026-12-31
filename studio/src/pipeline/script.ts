// The studio voice says a cleaned-up script instead of the recording. This file cuts the script into parts that are spoken
// one by one, and works out when each word of it is said in the finished voice.
import type { Word } from '../types.ts'
import type { PlannedScene } from './plan.ts'

/** Words as they are shown: split at spaces, with a lonely sign (& or a dash) kept on the word before it. */
export function scriptWords(text: string): string[] {
  const out: string[] = []
  for (const w of text.trim().split(/\s+/)) {
    if (!w) continue
    if (out.length && !/[\p{L}\p{N}]/u.test(w)) out[out.length - 1] += ` ${w}`
    else out.push(w)
  }
  return out
}

/** Whole scenes together, 18 to 50 words: long enough for a natural melody, short enough to say one part again. */
export function spokenParts(scenes: Pick<PlannedScene, 'say'>[]): string[] {
  const parts: string[] = []
  let now = ''
  const count = (s: string) => scriptWords(s).length
  for (const { say } of scenes) {
    if (now && (count(now) + count(say) > 50 || (count(now) >= 18 && /[.!?…]["”’)]*$/.test(now)))) {
      parts.push(now)
      now = ''
    }
    now = now ? `${now} ${say.trim()}` : say.trim()
  }
  if (now) {
    // A few last words on their own sound cut off.
    if (parts.length && count(now) < 6) parts[parts.length - 1] += ` ${now}`
    else parts.push(now)
  }
  return parts
}

const plain = (w: string) => w.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')

/** 0 the same word, 1 nothing in common. */
function apart(a: string, b: string): number {
  if (a === b) return 0
  if (!a || !b) return 1
  const row = Array.from({ length: b.length + 1 }, (_, k) => k)
  for (let i = 1; i <= a.length; i++) {
    let before = row[0]!
    row[0] = i
    for (let k = 1; k <= b.length; k++) {
      const up = row[k]!
      row[k] = Math.min(up + 1, row[k - 1]! + 1, before + (a[i - 1] === b[k - 1] ? 0 : 1))
      before = up
    }
  }
  return row[b.length]! / Math.max(a.length, b.length)
}

/**
 * The words of the script with the times they were heard at. What was heard is only used for its times: a brand keeps the spelling of
 * the script. Words that were heard differently (twenty and 20) share the time between their neighbours.
 */
export function timeScript(script: string[], heard: Word[], seconds: number): Word[] {
  const a = script.map(plain)
  const b = heard.map(w => plain(w.text))
  const n = a.length
  const m = b.length
  // The cheapest way to lay one list along the other.
  const cost = Array.from({ length: n + 1 }, () => new Float32Array(m + 1))
  for (let i = 1; i <= n; i++) cost[i]![0] = i * 0.7
  for (let k = 1; k <= m; k++) cost[0]![k] = k * 0.7
  for (let i = 1; i <= n; i++) for (let k = 1; k <= m; k++) cost[i]![k] = Math.min(cost[i - 1]![k - 1]! + apart(a[i - 1]!, b[k - 1]!) * 1.2, cost[i - 1]![k]! + 0.7, cost[i]![k - 1]! + 0.7)
  const at: (Word | null)[] = Array(n).fill(null)
  for (let i = n, k = m; i > 0 && k > 0; ) {
    const same = apart(a[i - 1]!, b[k - 1]!)
    if (Math.abs(cost[i]![k]! - (cost[i - 1]![k - 1]! + same * 1.2)) < 1e-4) {
      if (same < 0.6) at[i - 1] = heard[k - 1]!
      i--
      k--
    } else if (Math.abs(cost[i]![k]! - (cost[i - 1]![k]! + 0.7)) < 1e-4) i--
    else k--
  }
  const out: Word[] = []
  for (let i = 0; i < n; ) {
    if (at[i]) {
      out.push({ i, text: script[i]!, start: at[i]!.start, end: at[i]!.end })
      i++
      continue
    }
    let to = i
    while (to < n && !at[to]) to++
    const from = out[i - 1]?.end ?? 0
    const until = Math.max(from + 0.05 * (to - i), at[to]?.start ?? Math.min(seconds, from + 0.3 * (to - i)))
    const letters = script.slice(i, to).map(w => w.length + 1)
    const all = letters.reduce((x, y) => x + y, 0)
    let t = from
    for (let k = i; k < to; k++) {
      const long = ((until - from) * letters[k - i]!) / all
      out.push({ i: k, text: script[k]!, start: t, end: t + long })
      t += long
    }
    i = to
  }
  return out
}

/** The first and last word of every scene, counted through the whole script. */
export function countScenes<T extends { say: string }>(scenes: T[]): (T & { from: number; to: number })[] {
  let at = 0
  return scenes.map(s => {
    const from = at
    at += scriptWords(s.say).length
    return { ...s, from, to: at - 1 }
  })
}
