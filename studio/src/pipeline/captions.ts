// Turns the cut words into caption phrases, broken where a person would breathe.
import type { CutWord } from './cut.ts'
import { isPacked, spaced } from './listen.ts'

export interface CaptionWord {
  s: string
  t: number
  /** 0: no space in front of it. */
  g?: 0
}
export interface CaptionChunk {
  from: number
  to: number
  lines: CaptionWord[][]
}

const RTL = /^(ar|ur|fa|he|ps|yi|ug|sd)/
export const isRtl = (lang: string): boolean => RTL.test(lang)

/** Small words that belong to what follows, so a line should break before them and never after them. */
const LEADS = new Set('and but so because if when that than then to from in on at by for with of the a an my your his her our their i you he she it we they just not don’t or as is was'.split(' '))

export function captionChunks(words: CutWord[], opts: { language: string; upper: boolean; end: number }): CaptionChunk[] {
  const packed = isPacked(opts.language)
  const maxLetters = packed ? 22 : 46
  const maxWords = packed ? 40 : 9
  const groups: CutWord[][] = []
  let now: CutWord[] = []
  const letters = (g: CutWord[]) => g.reduce((t, w) => t + w.text.length + 1, 0)
  words.forEach((w, k) => {
    const next = words[k + 1]
    now.push(w)
    const stop = /[.!?…。？！۔؟।॥]["'”’)」』]*$/.test(w.text)
    const comma = /[,;:，、،؛]["'”’)]*$/.test(w.text)
    const pause = next ? next.start - w.end : 9
    const full = next && (letters(now) + next.text.length > maxLetters || now.length >= maxWords)
    if (!next || stop || pause > 0.45 || (comma && now.length >= 3) || full) {
      // A phrase never ends on "and", "the" or "I": carry those over to the next one.
      const carry: CutWord[] = []
      if (full && !stop && !comma) while (now.length > 3 && LEADS.has(bare(now[now.length - 1]!.text))) carry.unshift(now.pop()!)
      groups.push(now)
      now = carry
    }
  })
  if (now.length) groups.push(now)
  // A lonely last word joins the phrase before it, unless a pause sets it apart.
  for (let k = groups.length - 1; k > 0; k--) {
    const g = groups[k]!
    const prev = groups[k - 1]!
    if (g.length === 1 && g[0]!.start - prev[prev.length - 1]!.end < 0.3 && letters(prev) + letters(g) <= maxLetters + 8 && !/[.!?…。？！۔؟।॥]$/.test(prev[prev.length - 1]!.text)) {
      prev.push(...g)
      groups.splice(k, 1)
    }
  }
  return groups.map((g, k) => {
    const next = groups[k + 1]
    const lastEnd = g[g.length - 1]!.end
    const until = next ? next[0]!.start - 0.04 : opts.end
    return {
      from: Math.max(0, g[0]!.start - 0.04),
      to: Math.min(until, lastEnd + 0.9),
      lines: splitLines(g, packed).map(l => l.map((w, k) => ({ s: opts.upper ? w.text.toLocaleUpperCase(opts.language) : w.text, t: w.start, ...(k && !spaced(l[k - 1]!.text, w.text, packed) ? { g: 0 as const } : {}) }))),
    }
  })
}

const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}’']/gu, '')

/** Finds the line breaks that leave lines of a similar length and don't strand a small word at the end of one. */
export function splitLines(words: CutWord[], packed: boolean): CutWord[][] {
  const len = (a: number, b: number) => words.slice(a, b).reduce((t, w) => t + w.text.length + (packed ? 0 : 1), 0)
  const total = len(0, words.length)
  const goal = packed ? 8 : 15
  const count = Math.min(3, words.length, Math.max(1, Math.round(total / goal)))
  let best: { cost: number; cuts: number[] } = { cost: Infinity, cuts: [] }
  const tryCuts = (cuts: number[]) => {
    const edges = [0, ...cuts, words.length]
    let cost = 0
    for (let k = 0; k + 1 < edges.length; k++) {
      const l = len(edges[k]!, edges[k + 1]!)
      cost += Math.abs(l - total / (cuts.length + 1)) + Math.max(0, l - (packed ? 12 : 24)) * 6
      if (k < cuts.length) {
        const end = words[edges[k + 1]! - 1]!.text
        if (LEADS.has(bare(end))) cost += 9
        if (/[,.!?;:]$/.test(end)) cost -= 5
      }
    }
    if (cost < best.cost) best = { cost, cuts }
  }
  if (count === 1) return [words]
  for (let a = 1; a < words.length; a++) {
    if (count === 2) tryCuts([a])
    else for (let b = a + 1; b < words.length; b++) tryCuts([a, b])
  }
  const edges = [0, ...best.cuts, words.length]
  return edges.slice(0, -1).map((e, k) => words.slice(e, edges[k + 1]))
}
