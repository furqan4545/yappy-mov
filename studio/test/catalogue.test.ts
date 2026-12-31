// The two lists the sound of every video is chosen from: do they keep to the agreement in docs/sound.md, and is every licence there?
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { inflateRawSync } from 'node:zlib'
import { KIT_DIR } from '../src/config.ts'
import { MOODS, type Mood } from '../src/types.ts'

interface Sound {
  id: string; says: string; group: string; seconds: number; loop: boolean; tonal: boolean; learned: boolean
  feel: Record<'energy' | 'bright' | 'tense' | 'warm', number>; moods: Partial<Record<Mood, number>>; alike: number; quality: number
}
interface Track {
  id: string; title: string; author: string; licence: string; evidence: string; credit: string; file?: string; first?: boolean; start?: number; cut?: number
  url: string; sha256: string; bytes: number; seconds: number; bpm: number | null; vocals: number; says: string
  moods: Partial<Record<Mood, number>>; energy: number[]; windows: { from: number; e: string }[]
}

const read = <T>(...path: string[]): T => JSON.parse(readFileSync(join(KIT_DIR, ...path), 'utf8')) as T
const sounds = read<Sound[]>('ear', 'catalogue.json')
const tracks = read<Track[]>('music', 'library.json')
const share = (x: unknown) => typeof x === 'number' && x >= 0 && x <= 1
const moodsFit = (m: object) => Object.entries(m).every(([k, v]) => (MOODS as readonly string[]).includes(k) && share(v))
const twice = (ids: string[]) => ids.filter((x, i) => ids.indexOf(x) !== i)

test('every sound in the catalogue keeps to the agreement', () => {
  assert.ok(sounds.length >= 500, `${sounds.length} sounds`)
  assert.deepEqual(twice(sounds.map(s => s.id)), [])
  for (const s of sounds) {
    assert.match(s.id, /^[a-z0-9_]+\/[a-z0-9_]+$/)
    assert.ok(s.says.length >= 8 && s.says.length <= 120 && !s.says.includes('\n'), `${s.id}: ${s.says}`)
    assert.ok(['thing', 'move', 'accent', 'place', 'tone', 'drum', 'chip'].includes(s.group), s.id)
    assert.ok(s.seconds >= 0.02 && s.seconds <= (s.loop ? 30 : 9), `${s.id} lasts ${s.seconds} s`)
    for (const k of ['loop', 'tonal', 'learned'] as const) assert.equal(typeof s[k], 'boolean', s.id)
    assert.deepEqual(Object.keys(s.feel).sort(), ['bright', 'energy', 'tense', 'warm'])
    assert.ok(Object.values(s.feel).every(share) && moodsFit(s.moods) && share(s.quality), s.id)
    assert.ok(Number.isInteger(s.alike) && s.alike > 0, s.id)
    // 8-bit sounds are only for videos about games, so none may hide in another group.
    assert.equal(/\/chip|8bit/.test(s.id), s.group === 'chip', s.id)
  }
})

test('the catalogue has enough that sounds different, for every feeling', () => {
  const usable = sounds.filter(s => s.group !== 'chip')
  assert.ok(new Set(usable.map(s => s.alike)).size >= 150)
  for (const m of MOODS) assert.ok(new Set(usable.filter(s => (s.moods[m] ?? 0) >= 0.5).map(s => s.alike)).size >= 15, m)
  // Spread over the whole range, or the numbers say nothing.
  for (const f of ['energy', 'bright', 'tense', 'warm'] as const) {
    const v = sounds.map(s => s.feel[f]).sort((a, b) => a - b)
    assert.ok(v[Math.floor(v.length * 0.1)]! < 0.2 && v[Math.floor(v.length * 0.9)]! > 0.8, f)
  }
})

test('bells and notes are known to be tonal, knocks and paper are not', () => {
  const tonal = new Map(sounds.map(s => [s.id, s.tonal]))
  for (const id of ['bell/desk', 'note/marimba', 'note/church_bell', 'success/rise', 'pluck/kalimba', 'mallet/glock', 'doorbell/ring', 'shine/glint']) assert.notEqual(tonal.get(id), false, id)
  for (const id of ['knock/wood', 'knock/table', 'paper/rip', 'paper/ball', 'page/turn', 'whoosh/airy', 'whoosh_fast/crisp', 'step/pebbles', 'camera/shutter', 'rain/window']) assert.notEqual(tonal.get(id), true, id)
})

test('nobody speaks, cries or screams in the catalogue', () => {
  assert.deepEqual(sounds.filter(s => /scream|baby|cough|sneeze|yawn|snore|burp|hiccup|speech|gasp/.test(s.id)).map(s => s.id), [])
})

// earshot isn't in our folder: it is where the app has downloaded it, or where somebody has installed it. Only the version that the app uses counts.
const LIST = 'earshot/data/sounds_atlas.npz'
const SUM = readFileSync(join(import.meta.dirname, '..', 'ear', 'earshot.sha256'), 'utf8').split('\n').find(l => l.endsWith(`  ${LIST}`))!.slice(0, 64)
const ATLAS = [join(homedir(), '.yapperboard', 'ear', 'earshot-7a7f7c5', LIST), join(homedir(), '.local', 'share', 'earshot', LIST)].find(f => existsSync(f) && createHash('sha256').update(readFileSync(f)).digest('hex') === SUM) ?? ''
test('earshot can make every sound of the catalogue', { skip: !ATLAS && 'the earshot of the app is not on this computer' }, () => {
  const known = new Set(namesIn(readFileSync(ATLAS)))
  assert.equal(known.size, 922)
  assert.deepEqual(sounds.filter(s => !known.has(s.id)).map(s => s.id), [])
})

/** The names of all of earshot's sounds, out of its own list: a zip file in which `ids.npy` holds them, four bytes for each letter. */
function namesIn(zip: Buffer): string[] {
  const at = zip.indexOf('PK\x01\x02')
  for (let i = at; zip.readUInt32LE(i) === 0x02014b50; i += 46 + zip.readUInt16LE(i + 28) + zip.readUInt16LE(i + 30) + zip.readUInt16LE(i + 32)) {
    if (zip.toString('latin1', i + 46, i + 46 + zip.readUInt16LE(i + 28)) !== 'ids.npy') continue
    const head = zip.readUInt32LE(i + 42)
    const from = head + 30 + zip.readUInt16LE(head + 26) + zip.readUInt16LE(head + 28)
    const npy = inflateRawSync(zip.subarray(from, from + zip.readUInt32LE(i + 20)))
    const start = 10 + npy.readUInt16LE(8)
    const letters = Number(/'<U(\d+)'/.exec(npy.toString('latin1', 10, start))![1])
    return Array.from({ length: (npy.length - start) / (letters * 4) }, (_, n) =>
      Array.from({ length: letters }, (_, k) => npy.readUInt32LE(start + (n * letters + k) * 4)).filter(Boolean).map(c => String.fromCodePoint(c)).join(''))
  }
  return []
}

test('every piece of music has its licence, its proof and its numbers', () => {
  assert.ok(tracks.length >= 18)
  assert.deepEqual(twice(tracks.map(t => t.id)), [])
  for (const t of tracks) {
    assert.match(t.id, /^[a-z0-9-]+$/)
    assert.equal(t.licence, 'CC0-1.0', t.id)
    assert.match(t.evidence, /^https:\/\/(web\.archive\.org\/web\/\d+\/https:\/\/freepd\.com\/|archive\.org\/details\/)/, t.id)
    assert.ok(t.title && t.author && t.credit.includes(t.title), t.id)
    assert.match(t.url, /^https:\/\/archive\.org\/download\/\S+$/, t.id)
    assert.match(t.sha256, /^[0-9a-f]{64}$/, t.id)
    assert.ok(t.bytes > 100_000 && t.seconds >= 20 && t.seconds <= 120, `${t.id}: ${t.seconds} s`)
    assert.ok(t.bpm === null || (t.bpm >= 50 && t.bpm <= 180), `${t.id}: ${t.bpm} bpm`)
    assert.ok(share(t.vocals) && t.vocals <= 0.25, `${t.id}: somebody sings (${t.vocals})`)
    assert.ok(t.says.length >= 5 && t.says.length <= 160, t.id)
    assert.ok(Object.keys(t.moods).length > 0 && moodsFit(t.moods), t.id)
  }
})

test('times in the library count from the beginning of the original', () => {
  for (const t of tracks) {
    // Exactly one of the two: a file in the app begins at `start` of the original, one that is fetched is the original and is used from `cut` on.
    assert.equal(t.start === undefined, t.cut !== undefined, t.id)
    assert.equal(t.start === undefined, t.file === undefined, t.id)
    const from = t.start ?? t.cut!
    assert.ok(from >= 0 && t.energy.every(share), t.id)
    assert.equal(t.energy.length, Math.ceil(Math.round((from + t.seconds) * 100) / 500), `${t.id}: energy for every 5 s`)
    assert.ok(t.windows.length > 0, t.id)
    for (const w of t.windows) {
      assert.ok(w.from >= from - 1.1 && w.from < from + t.seconds, `${t.id}: window at ${w.from}`)
      assert.equal(Buffer.from(w.e, 'base64').length, 512, t.id)
    }
  }
})

test('the app stays small, and there is something for every mood from the beginning', () => {
  const here = tracks.filter(t => t.file)
  assert.equal(here.length, 18)
  for (const t of here) assert.ok(existsSync(join(KIT_DIR, 'music', t.file!)), t.file)
  const first = tracks.filter(t => t.first)
  assert.ok(first.every(t => !t.file), 'what is in the app is not downloaded')
  const bytes = first.reduce((a, t) => a + t.bytes, 0)
  assert.ok(bytes <= 250e6, `${Math.round(bytes / 1e6)} MB`)
  // Until the big download has been made there are only the eighteen that were always here.
  const least = tracks.length > 100 ? 9 : 1
  for (const m of MOODS) assert.ok([...here, ...first].filter(t => (t.moods[m] ?? 0) >= 0.5).length >= least, `${m}: too few`)
})
