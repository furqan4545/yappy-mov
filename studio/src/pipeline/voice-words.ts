// The words side of the studio voice: what may be sent to it, and whether it really said what is written there.
import type { Word } from '../types.ts'
import { isPacked } from './listen.ts'

/** The words that may stand in [square brackets]. Anything else there is taken out before it is spoken. */
export const TONES = ['calm', 'clear', 'confident', 'warm', 'curious', 'friendly', 'happy', 'excited', 'cheerful', 'playful', 'funny', 'amused', 'bright', 'hopeful', 'proud', 'grateful', 'sincere', 'gentle', 'tender', 'romantic', 'relaxed', 'thoughtful', 'serious', 'honest', 'surprised', 'amazed', 'determined', 'energetic', 'urgent', 'tense', 'worried', 'sad', 'disappointed', 'frustrated', 'angry', 'slow', 'steady', 'natural', 'conversational'] as const
const tones = new Set<string>(TONES)
const isTone = (tag: string): boolean => {
  const all = tag.toLowerCase().split(/[\s,]+/).filter(Boolean)
  return all.length > 0 && all.length <= 3 && all.every(w => tones.has(w))
}

/** Text the way the speech engine may have it: no signs it would read aloud, and only our tone words in brackets. */
export function speakable(text: string): string {
  return text
    .replace(/[’‘]/g, "'")
    .replace(/<[^<>]{0,80}>/g, ' ')
    .replace(/\[([^[\]]*)\]/g, (_, tag: string) => (isTone(tag) ? `\u0001${tag.trim().toLowerCase()}\u0002` : ' '))
    .replace(/#(?=\d)/g, 'number ')
    .replace(/[()]/g, ', ')
    .replace(/[[\]<>{}|\\*_#`~]|\p{Extended_Pictographic}|\uFE0F|\u200D/gu, ' ')
    .replace(/\u0001/g, '[')
    .replace(/\u0002/g, ']')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[,.!?;:])/g, '')
    .replace(/,(?=[,.!?;:])/g, '')
    .replace(/\](?:\s*,)+/g, ']')
    .replace(/^[,\s]+|[,\s]+$/g, '')
}

/** The same text without its tone words: what has to be heard. */
export const spokenText = (text: string): string => speakable(text).replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim()

interface Token {
  text: string
  /** The written words it comes from, first and last. */
  a: number
  b: number
  /** May be there or not: "dollars" next to a price, "and" inside a number. */
  free?: boolean
  name?: boolean
}

const UNITS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const ORDER = 'zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(' ')
const SCALES: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9 }
const FREE = new Set(['dollar', 'dollars', 'euro', 'euros', 'pound', 'pounds', 'cent', 'cents', 'point'])
const SHORT: [RegExp, string][] = [[/\bcan't\b|\bcannot\b/g, 'can not'], [/\bwon't\b/g, 'will not'], [/n't\b/g, ' not'], [/\blet's\b/g, 'let us'], [/'re\b/g, ' are'], [/'ll\b/g, ' will'], [/'ve\b/g, ' have'], [/\bi'm\b/g, 'i am'], [/\b(it|that|he|she|what|there|here|who|where|how)'s\b/g, '$1 is'], [/\bgonna\b/g, 'going to'], [/\bwanna\b/g, 'want to'], [/\bok\b/g, 'okay']]
/** Sound the same, so hearing can't tell them apart. */
const ALIKE = new Map('their there|to too|for four|by buy bye|right write|hear here|no know|new knew|whole hole|weather whether|then than|week weak|sale sail|site sight cite|meet meat|see sea|won one'.split('|').flatMap(g => g.split(' ').map(w => [w, g] as const)))

/** Reads words as they are said: 25 and "twenty five" become the same, and so do "it's" and "it is". */
function tokens(words: string[], language: string): Token[] {
  const english = /^en/i.test(language)
  if (isPacked(language)) return words.flatMap((w, i) => [...w.normalize('NFKC').toLowerCase()].filter(c => /[\p{L}\p{N}]/u.test(c)).map(text => ({ text, a: i, b: i })))
  const out: Token[] = []
  words.forEach((word, i) => {
    let w = word.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'")
    w = w.replace(/^([\d:]*)([ap])\.?m\b\.?/, '$1 $2m ').replace(/(\d),(?=\d{3})/g, '$1').replace(/(\d)\.(?=\d)/g, '$1 point ').replace(/(\p{L}{2,})\.(?=\p{L}{2,})/gu, '$1 dot ')
    w = w.replace(/%/g, english ? ' percent ' : ' ').replace(/&/g, english ? ' and ' : ' ').replace(/\+/g, english ? ' plus ' : ' ')
    if (english) for (const [from, to] of SHORT) w = w.replace(from, to)
    // A name in the middle of a sentence: everybody spells those in their own way.
    const name = /^["'“(]*\p{Lu}/u.test(word) && i > 0 && !/[.!?…]["'”’)]*$/.test(words[i - 1]!)
    for (const text of w.replace(/'/g, '').match(/\d+(?:st|nd|rd|th)\b|\d+|\p{L}[\p{L}\p{M}]*/gu) ?? []) out.push({ text, a: i, b: i, ...(name ? { name } : {}), ...(english && FREE.has(text) ? { free: true } : {}) })
  })
  return english ? numbers(out) : out
}

/** Writes spelled-out numbers with digits. */
function numbers(list: Token[]): Token[] {
  const out: Token[] = []
  for (let k = 0; k < list.length; ) {
    let total = 0
    let group = 0
    let last: '' | 'unit' | 'tens' | 'digits' | 'hundred' | 'scale' = ''
    let ending = ''
    let j = k
    for (; j < list.length && !ending; j++) {
      const t = list[j]!.text
      const next = list[j + 1]?.text ?? ''
      const fresh = last === '' || last === 'hundred' || last === 'scale'
      const unit = UNITS.indexOf(t)
      const ten = TENS.indexOf(t)
      const order = ORDER.indexOf(t)
      if (unit >= 0 && (fresh || (last === 'tens' && unit > 0 && unit < 10))) (group += unit), (last = 'unit')
      else if (ten >= 0 && fresh) (group += (ten + 2) * 10), (last = 'tens')
      else if (order > 0 && (fresh || (last === 'tens' && order < 10)) && !(last === '' && order === 2 && !next)) (group += order), (ending = 'th')
      else if (/^\d+$/.test(t) && last === '') (group = Number(t)), (last = 'digits')
      else if (t === 'a' && last === '' && (next === 'hundred' || next in SCALES)) (group = 1), (last = 'unit')
      else if (t === 'hundred' && (last === 'unit' || last === 'digits')) (group *= 100), (last = 'hundred')
      else if (t in SCALES && last !== '' && last !== 'scale') (total += group * SCALES[t]!), (group = 0), (last = 'scale')
      else if (t === 'and' && (last === 'hundred' || last === 'scale') && (UNITS.includes(next) || TENS.includes(next))) continue
      else break
    }
    if (j === k) {
      const t = list[k++]!
      const before = out[out.length - 1]
      // "Nineteen dollars and ninety nine cents."
      if (t.text === 'and' && before && (before.free || /^\d/.test(before.text))) out.push({ ...t, free: true })
      else out.push(/^\d+(st|nd|rd|th)$/.test(t.text) ? { ...t, text: `${parseInt(t.text)}th` } : t)
      continue
    }
    // Long digits stay as they are written: 007 and 2026 are not sums.
    out.push({ text: j === k + 1 && last === 'digits' ? list[k]!.text : `${total + group}${ending}`, a: list[k]!.a, b: list[j - 1]!.b })
    k = j
  }
  return out
}

/** How a word sounds, roughly: colour and color, Maya and Maia, grey and gray are the same. */
const sound = (w: string): string => w.normalize('NFD').replace(/\p{M}/gu, '').replace(/ph/g, 'f').replace(/our\b/g, 'or').replace(/tre\b/g, 'ter').replace(/c(?=[eiy])/g, 's').replace(/ck|c|q/g, 'k').replace(/z/g, 's').replace(/y/g, 'i').replace(/ei/g, 'ai').replace(/(.)\1+/g, '$1').replace(/(?<=..)e\b/g, '')

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, k) => k)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)))
    row = next
  }
  return row[b.length]!
}

function same(a: string, b: string, name: boolean): boolean {
  if (a === b) return true
  if (/\d/.test(a + b)) return false
  if (ALIKE.has(a) && ALIKE.get(a) === ALIKE.get(b)) return true
  const [x, y] = [sound(a), sound(b)]
  if (x === y) return true
  return name && x[0] === y[0] && distance(x, y) <= (Math.min(x.length, y.length) >= 6 ? 2 : Math.min(x.length, y.length) >= 4 ? 1 : 0)
}

export interface Check {
  ok: boolean
  /** Wrong, missing and added words, counted. */
  errors: number
  /** Errors against the number of words that should be there. */
  share: number
  /** In words, for the log: "ali -> ollie", "missing: free", "added: the". */
  notes: string[]
  /** The words as they were written, each with the time it was heard at. */
  words: Word[]
  /** What was heard and isn't written, by its number in what was heard. */
  extra: number[]
}

/** Lines up what is written with what was heard. */
export function checkWords(text: string, heard: Word[], language = 'en'): Check {
  const packed = isPacked(language)
  const written = packed ? [spokenText(text)] : spokenText(text).split(' ').filter(Boolean)
  const want = tokens(written, language)
  const got = tokens(heard.map(w => w.text), language)
  const english = /^en/i.test(language)
  const n = want.length
  const m = got.length
  const glue = (list: Token[], from: number, count: number) => list.slice(from, from + count).map(t => t.text).join('')
  const digits = (s: string) => /^\d+$/.test(s)
  /** One written word can be heard as two or three, and the other way round: "home made", "homemade". */
  const fits = (i: number, a: number, j: number, b: number): boolean => {
    const x = glue(want, i, a)
    const y = glue(got, j, b)
    if (same(x, y, !!want[i]!.name && a === 1 && b === 1)) return true
    // Other languages: a number was written with digits and heard as words, or the other way round.
    return !english && !packed && digits(x) !== digits(y) && (digits(x) || digits(y))
  }
  const steps: [number, number][] = packed ? [[1, 1]] : [[1, 1], [2, 1], [1, 2], [3, 1], [1, 3], ...(english ? [] : ([[4, 1], [1, 4]] as [number, number][]))]
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity))
  const via: [number, number, 'fits' | 'wrong' | 'missing' | 'added'][][] = Array.from({ length: n + 1 }, () => [])
  cost[0]![0] = 0
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= m; j++) {
      const now = cost[i]![j]!
      const go = (a: number, b: number, c: number, how: 'fits' | 'wrong' | 'missing' | 'added') => {
        if (i + a > n || j + b > m || now + c >= cost[i + a]![j + b]!) return
        cost[i + a]![j + b] = now + c
        via[i + a]![j + b] = [a, b, how]
      }
      for (const [a, b] of steps) if (i + a <= n && j + b <= m && fits(i, a, j, b)) go(a, b, (a + b - 2) * 0.001, 'fits')
      go(1, 1, 1.0001, 'wrong')
      if (i < n) go(1, 0, want[i]!.free ? 0.0001 : 1, 'missing')
      if (j < m) go(0, 1, got[j]!.free ? 0.0001 : 1, 'added')
    }

  const notes: string[] = []
  let errors = 0
  const pairs: [number, number][] = []
  const extra = new Set<number>()
  for (let i = n, j = m; i > 0 || j > 0; ) {
    const [a, b, how] = via[i]![j]!
    i -= a
    j -= b
    const free = how === 'missing' ? want[i]!.free : how === 'added' ? got[j]!.free : false
    if (how !== 'fits' && !free) {
      errors++
      notes.unshift(how === 'wrong' ? `${want[i]!.text} -> ${got[j]!.text}` : how === 'missing' ? `missing: ${want[i]!.text}` : `added: ${got[j]!.text}`)
    }
    if (how === 'added' && !free) for (let k = got[j]!.a; k <= got[j]!.b; k++) extra.add(k)
    for (const x of want.slice(i, i + a)) for (const y of got.slice(j, j + b)) for (let p = x.a; p <= x.b; p++) for (let q = y.a; q <= y.b; q++) pairs.push([p, q])
  }
  // Characters are heard and written in more than one way, so a few of them may differ.
  const share = errors / Math.max(1, n)
  return { ok: packed ? share <= 0.1 : errors === 0, errors, share, notes, words: packed ? heard.map((w, i) => ({ ...w, i })) : timed(written, heard, pairs, extra), extra: [...extra].sort((a, b) => a - b) }
}

/** Gives every written word the time of what was heard for it. */
function timed(written: string[], heard: Word[], pairs: [number, number][], extra: Set<number>): Word[] {
  const parts = new Map<number, { start: number; end: number }>()
  const byHeard = Map.groupBy(pairs, p => p[1])
  for (const [j, list] of byHeard) {
    const w = heard[j]!
    const mine = [...new Set(list.map(p => p[0]))].sort((a, b) => a - b)
    const letters = mine.map(i => written[i]!.length)
    const all = letters.reduce((a, b) => a + b, 0)
    let at = w.start
    mine.forEach((i, k) => {
      const end = k === mine.length - 1 ? w.end : at + ((w.end - w.start) * letters[k]!) / all
      const known = parts.get(i)
      parts.set(i, known ? { start: Math.min(known.start, at), end: Math.max(known.end, end) } : { start: at, end })
      at = end
    })
  }
  const out = [...parts].map(([i, t]) => ({ text: written[i]!, ...t }))
  for (const j of extra) if (!byHeard.has(j)) out.push({ text: heard[j]!.text, start: heard[j]!.start, end: heard[j]!.end })
  return out.sort((a, b) => a.start - b.start || a.end - b.end).map((w, i) => ({ i, ...w }))
}
