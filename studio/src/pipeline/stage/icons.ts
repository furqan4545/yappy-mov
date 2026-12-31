// The 3D icons of the stage: Microsoft's Fluent emoji (MIT). The useful ones come with the studio, so a video never
// depends on GitHub being up. The other ones are fetched once and kept. The list is made by dev/icon-index.ts.
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { KIT_DIR, homeDir } from '../../config.ts'
import { ffmpeg } from '../../exec.ts'

export interface Icon { name: string; path: string; words: string[] }

const STAGE = join(KIT_DIR, 'stage')
const shipped = (name: string) => join(STAGE, 'icons', `${name}.png`)

// Search

const STOP = new Set('a an the of on in at to and or with from for into onto by as is are be his her their its my your our some this that icon icons emoji 3d picture image'.split(' '))
const split = (text: string): string[] => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').match(/[a-z0-9]+/g) ?? []

/** boxes and box, cookies and cookie, glasses and glass are one word. */
const single = (w: string): string => {
  if (w.length <= 3 || /(ss|us|is)$/.test(w)) return w
  const s = /([^aeo]us|ss|x|ch|sh|z)es$/.test(w) ? w.slice(0, -2) : w.replace(/s$/, '')
  return s.length > 3 ? s.replace(/ie$/, 'y') : s
}
/** painter, painting and paint start the same way. The dot keeps win and winner apart from wine. */
const root = (w: string): string => {
  const s = w.replace(/^(.{3,}?)(ing|er|ed)$/, '$1')
  if (s !== w && /([^aeiou])\1$/.test(s)) return `${s.slice(0, -1)}.`
  if (s === w && /^[^aeiou]+[aeiou][^aeiouwxy]$/.test(s)) return `${s}.`
  return s.length > 3 ? s.replace(/([^aeiou])\1$/, '$1').replace(/e$/, '') : s
}

/** As it stands in icons.json: `called` are its everyday names, car for the automobile. */
interface Listed extends Icon { called?: string[] }
interface Row { icon: Icon; own: Set<string>; called: Set<string>; here: boolean; hits: Map<string, number> }
interface Index { rows: Row[]; icons: Map<string, Icon>; seen: Map<string, number>; commit: string }

let index: Index | null = null
function load(): Index {
  if (index) return index
  const list = JSON.parse(readFileSync(join(STAGE, 'icons.json'), 'utf8')) as { commit: string; icons: Listed[] }
  // How many icons know a word. One that fits many (face, hand) says less than one that fits a single icon (stethoscope).
  const seen = new Map<string, number>()
  const rows = list.icons.map(({ called = [], ...icon }): Row => {
    const hits = new Map<string, number>()
    const put = (key: string, worth: number) => hits.set(key, Math.max(worth, hits.get(key) ?? 0))
    const add = (w: string, worth: number) => (put(w, worth), put(`~${root(w)}`, worth * 0.75))
    // Several words in one are the group (Travel & Places). It fits hundreds of icons.
    for (const w of icon.words) for (const x of split(w)) add(single(x), w.includes(' ') ? 0.3 : 0.8)
    const own = new Set(split(icon.name).filter(w => !STOP.has(w)).map(single))
    const daily = new Set(called.map(single))
    for (const w of [...own, ...daily]) add(w, 1)
    for (const key of hits.keys()) seen.set(key, (seen.get(key) ?? 0) + 1)
    return { icon, own, called: daily, here: existsSync(shipped(icon.name)), hits }
  })
  return (index = { rows, icons: new Map(rows.map(r => [r.icon.name, r.icon])), seen, commit: list.commit })
}

/** One letter wrong, missing, too many, or two swapped. */
function slip(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false
  let [s, e] = [0, 0]
  while (s < Math.min(a.length, b.length) && a[s] === b[s]) s++
  while (e < Math.min(a.length, b.length) - s && a.at(-1 - e) === b.at(-1 - e)) e++
  const [x, y] = [a.slice(s, a.length - e), b.slice(s, b.length - e)]
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && x[0] === y[1] && x[1] === y[0])
}

/** What a word of the question can stand for: itself, the same word in another form, or else the nearest ones we know. */
function meanings(word: string, seen: Map<string, number>): [key: string, worth: number][] {
  const w = single(word)
  const sure: [string, number][] = [[w, 1], [`~${root(w)}`, 1]]
  if (sure.some(([key]) => seen.has(key))) return sure
  if (w.length < 5) return []
  const known = [...seen.keys()].filter(k => !k.startsWith('~'))
  const typed = known.filter(k => slip(w, k))
  if (typed.length) return typed.map(k => [k, 0.8])
  return known.filter(k => k.startsWith(w) || (k.length >= 5 && w.startsWith(k))).map(k => [k, 0.6])
}

/** teddybear is two words we know. */
function apart(w: string, seen: Map<string, number>): string[] {
  if (seen.has(single(w)) || seen.has(`~${root(single(w))}`)) return [w]
  for (let k = w.length - 3; k >= 3; k--) if (seen.has(w.slice(0, k)) && seen.has(single(w.slice(k)))) return [w.slice(0, k), w.slice(k)]
  return [w]
}

/** The icons for a few plain English words, best ones first. Those that come with the studio win when it is close. */
export function searchIcons(ask: string, most = 12): Icon[] {
  const { rows, seen } = load()
  const all = [...new Set(split(ask).flatMap(w => apart(w, seen)))]
  const said = all.filter(w => !STOP.has(w))
  const want = (said.length ? said : all).map(w => {
    const keys = meanings(w, seen)
    const fits = Math.min(...keys.map(([key]) => seen.get(key) ?? Infinity))
    return { keys, value: Number.isFinite(fits) ? Math.log(1 + rows.length / fits) : 0 }
  }).filter(w => w.value > 0)
  const total = want.reduce((t, w) => t + w.value, 0)
  const exact = split(ask).join('-')
  const found = rows.flatMap(r => {
    let score = 0
    let daily = false
    const named = new Set<string>()
    for (const { keys, value } of want) {
      score += (value * Math.max(0, ...keys.map(([key, worth]) => (r.hits.get(key) ?? 0) * worth))) / total
      for (const [key] of keys) {
        if (r.own.has(key)) named.add(key)
        daily ||= r.called.has(key)
      }
    }
    if (!score) return []
    // "star" is the star, not the star and crescent.
    score *= 1 + 0.3 * (daily ? 1 : named.size / Math.max(1, r.own.size))
    return [{ icon: r.icon, score: score + (r.here ? 0.04 : 0), exact: Number(r.icon.name === exact), long: r.own.size }]
  })
  found.sort((a, b) => b.exact - a.exact || b.score - a.score || a.long - b.long || (a.icon.name < b.icon.name ? -1 : 1))
  const best = Math.max(0, ...found.map(f => f.score))
  return found.filter(f => f.score >= best * 0.35).slice(0, most).map(f => f.icon)
}

// Pictures

const SIZE = 768

/** Bigger, for a full-screen icon. The clear dots carry a hidden colour, which would bleed into the edge without premultiplying. */
async function enlarge(from: string, to: string, signal?: AbortSignal): Promise<void> {
  // Several scenes can ask for the same icon at once. Nobody ever sees half a picture.
  const half = `${to}.${randomBytes(4).toString('hex')}.png`
  try {
    await ffmpeg(['-i', from, '-vf', `format=gbrap,premultiply=inplace=1,scale=${SIZE}:${SIZE}:force_original_aspect_ratio=decrease:flags=lanczos+accurate_rnd+full_chroma_int,pad=${SIZE}:${SIZE}:(ow-iw)/2:(oh-ih)/2:color=black@0,unpremultiply=inplace=1,format=rgba`, '-frames:v', '1', half], { timeoutMs: 30_000, signal })
    renameSync(half, to)
  } finally {
    rmSync(half, { force: true })
  }
}

async function download(icon: Icon, commit: string, signal?: AbortSignal): Promise<Buffer> {
  // Always the same version as our list, so a folder that gets a new name there can't break an icon here.
  const url = `https://raw.githubusercontent.com/microsoft/fluentui-emoji/${commit}/${icon.path.split('/').map(encodeURIComponent).join('/')}`
  let why = 'there is no internet'
  for (let k = 0; k < 2 && !process.env.YAPPERBOARD_OFFLINE; k++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.any([AbortSignal.timeout(12_000), ...(signal ? [signal] : [])]) })
      const data = Buffer.from(await r.arrayBuffer())
      if (r.ok && data.subarray(1, 4).toString('latin1') === 'PNG') return data
      why = `GitHub answered ${r.status}`
    } catch (err) {
      if (signal?.aborted) throw err
      why = 'GitHub did not answer'
    }
  }
  const instead = searchIcons(icon.words.slice(0, 6).join(' '), 200).filter(i => existsSync(shipped(i.name))).slice(0, 5).map(i => i.name)
  throw new Error(`The icon "${icon.name}" could not be fetched: ${why}. ${instead.length ? `These are already here: ${instead.join(', ')}` : 'Use one of the icons that come with the studio'}`)
}

/** Puts an icon into the video folder and gives its address there: assets/icons/<name>.png, 768 dots wide. */
export async function getIcon(name: string, root: string, signal?: AbortSignal): Promise<string> {
  const { icons, commit } = load()
  const icon = icons.get(name.trim().toLowerCase().replace(/\.png$/, '').replace(/[\s_]+/g, '-'))
  if (!icon) {
    const near = searchIcons(name.replace(/[-_]/g, ' '), 5).map(i => i.name)
    throw new Error(`There is no icon called "${name}"${near.length ? `. Near it: ${near.join(', ')}` : ''}`)
  }
  signal?.throwIfAborted()
  const file = `assets/icons/${icon.name}.png`
  const out = join(root, file)
  if (existsSync(out)) return file
  mkdirSync(join(root, 'assets', 'icons'), { recursive: true })
  if (existsSync(shipped(icon.name))) {
    await enlarge(shipped(icon.name), out, signal)
    return file
  }
  const keep = join(homeDir(), 'icons')
  const kept = join(keep, `${icon.name}.png`)
  if (!existsSync(kept)) {
    mkdirSync(keep, { recursive: true })
    const raw = join(keep, `${icon.name}.${randomBytes(4).toString('hex')}.small`)
    try {
      writeFileSync(raw, await download(icon, commit, signal))
      await enlarge(raw, kept, signal)
    } finally {
      rmSync(raw, { force: true })
    }
  }
  copyFileSync(kept, out)
  return file
}
