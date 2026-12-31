// Finds footage for the "clips" style. Our own list of tested free clips and photos (kit/clips.json) comes first,
// then a live search on Wikimedia Commons. Only short search words ever leave the computer, never what was said.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { KIT_DIR, cacheDir } from '../config.ts'
import { maySearch } from './guard-words.ts'

export interface Clip {
  id: string
  kind: 'video' | 'image'
  title: string
  tags: string[]
  /** What the picture shows, in plain words, written by somebody who looked at it. */
  seen?: string
  /** What must be shown under the video, or null when nobody has to be named. */
  credit: string | null
  /** Where the clip and its licence can be looked up. */
  page?: string
  url: string
  w: number
  h: number
  /** Seconds. 0 for photos. */
  dur: number
  bytes?: number
  /** The moment the still shows, in seconds. */
  at: number
  /** A ready still on the internet. Our own clips have one in footage-stills/. */
  thumb?: string
  /** The person's own file: its name in the video's folder. */
  own?: string
}

/** archive.org often sends less than half a megabyte a second, and Commons stops answering when it gets busy. Their clips always need a quick one behind them. */
export const slowSite = (clip: Clip): boolean => /^https:\/\/(archive\.org|upload\.wikimedia\.org)\//.test(clip.url)

// Words

const STOP = new Set(
  'a an the of on in at to and or with from into onto by as it its is are be one two someone something somebody person people while their his her them they out off up down over under through very slowly slow close closeup shot view free stock footage video clip photo royalty hd high definition quality full definition mp4 h creative commons fair use public domain cc background wallpaper light colorful natural'.split(' '),
)

/** Words that show the same thing. A clip found through one of these counts a little less than an exact hit. */
const NEAR = [
  'gym fitness workout exercise training weights weightlifting barbell dumbbell pushups burpees',
  'car vehicle driving drive windshield dashboard automobile steering',
  'road street highway asphalt traffic',
  'rain raindrop rainy drizzle wet storm droplets umbrella puddle',
  'night dark evening midnight nighttime',
  'morning sunrise dawn daybreak early',
  'sunset dusk twilight',
  'phone smartphone mobile texting cellphone iphone scrolling',
  'computer laptop keyboard typing coding screen desk office',
  'coffee cafe barista espresso latte cappuccino',
  'bed bedroom sleeping sleep pillow blanket asleep nap',
  'tired exhausted sleepy yawning',
  'sad lonely alone crying melancholy depressed grief',
  'happy smile smiling joy laughing laugh cheerful',
  'embarrassed awkward facepalm shame cringe shy',
  'thinking thoughtful pensive worried staring',
  'walk walking steps footsteps feet stroll shoes sneakers',
  'run running jogging runner sprint',
  'home house apartment room indoor interior',
  'kitchen cooking food cook meal stove',
  'book reading read page library novel',
  'write writing notebook pen notepad diary journal',
  'door doorway entrance exit gate opening',
  'window glass pane curtain blinds',
  'lamp bulb candle glow lantern',
  'sea ocean waves beach shore coast',
  'tree forest woods leaves nature',
  'mountain hill peak hiking trail',
  'sky clouds cloud',
  'star stars galaxy space night-sky',
  'city town urban skyline downtown buildings',
  'train subway metro railway station',
  'plane airplane airport flight aircraft',
  'child kid kids children boy girl baby toddler',
  'mother mom father dad family parent',
  'couple love romance romantic lovers kiss',
  'friends group together party celebration celebrating',
  'work working job business meeting',
  'money coins cash bills dollars finance',
  'clock watch time alarm hourglass',
  'music guitar piano singing headphones concert',
  'hand hands holding fingers',
  'face portrait eyes',
  'dog puppy', 'cat kitten',
  'fire flame campfire fireplace burning',
  'snow winter ice cold snowing',
  'flower blossom bloom petals garden',
  'grow growing seedling plant sprout',
  'empty abandoned quiet vacant',
  'bench seat chair sitting',
].map(g => new Set(g.split(' ').map(stem)))

export function stem(w: string): string {
  const s = w.toLowerCase()
  if (s.length <= 4) return s.replace(/s$/, '')
  return s.replace(/(?:ies)$/, 'y').replace(/(?:ing|ers|er|ed|es|s)$/, '').replace(/([^aeiou])\1$/, '$1').replace(/e$/, '')
}
export const words = (text: string): string[] => [...new Set((text.toLowerCase().match(/\p{L}{2,}/gu) ?? []).filter(w => !STOP.has(w)).map(stem))]
const near = new Map<string, Set<string>>()
for (const g of NEAR) for (const w of g) near.set(w, new Set([...(near.get(w) ?? []), ...g]))

// Our own list

/** Photos from ISO Republic, all CC0. The last value is the size of the small copy on their site. */
type PhotoRow = [id: string, title: string, tags: string, file: string, w: number, h: number, small: string]

let library: Clip[] | null = null
/** Tested clips and photos that come with the studio. */
export function ownLibrary(file = join(KIT_DIR, 'clips.json')): Clip[] {
  if (library) return library
  const list = JSON.parse(readFileSync(file, 'utf8')) as { clips: (Omit<Clip, 'kind' | 'credit'> & { credit: string; credit_required: boolean; at?: number })[]; photos?: PhotoRow[] }
  library = [
    ...list.clips.map((c): Clip => ({ ...c, kind: 'video', credit: c.credit_required ? c.credit : null, at: c.at ?? Math.min(3, c.dur / 2) })),
    ...(list.photos ?? []).map(([id, title, tags, path, w, h, small]): Clip => ({ id: `isop-${id}`, kind: 'image', title, tags: tags.split(' '), credit: null, url: `${ISO}${path}.jpg`, thumb: `${ISO}${path}-${small}.jpg`, w, h, dur: 0, at: 0 })),
  ]
  return library
}
const ISO = 'https://isorepublic.com/wp-content/uploads/'

interface Indexed {
  clip: Clip
  /** word → how much it says about this clip */
  has: Map<string, number>
}
const indexes = new WeakMap<Clip[], { rows: Indexed[]; rare: Map<string, number> }>()
function indexOf(clips: Clip[]) {
  let made = indexes.get(clips)
  if (made) return made
  const count = new Map<string, number>()
  const rows = clips.map(clip => {
    const has = new Map<string, number>()
    const put = (text: string, value: number) => {
      for (const w of words(text)) has.set(w, Math.max(has.get(w) ?? 0, value))
    }
    put(clip.tags.join(' '), 0.75)
    put(clip.title, 1)
    if (clip.seen) put(clip.seen, 1)
    for (const w of has.keys()) count.set(w, (count.get(w) ?? 0) + 1)
    return { clip, has }
  })
  made = { rows, rare: new Map([...count].map(([w, n]) => [w, Math.log(1 + clips.length / n)])) }
  indexes.set(clips, made)
  return made
}

/** The clips that fit a scene best. Searches go from exact to broad, so the first ones count most. */
export function match(clips: Clip[], searches: string[], picture: string, most: number): { clip: Clip; score: number }[] {
  const { rows, rare } = indexOf(clips)
  const common = Math.log(1 + clips.length)
  const asks = [...searches.map((q, k) => ({ w: words(q), weight: 1 - 0.13 * k })), { w: words(picture), weight: 0.45 }].filter(a => a.w.length)
  const out: { clip: Clip; score: number }[] = []
  for (const { clip, has } of rows) {
    let best = 0
    let sum = 0
    for (const a of asks) {
      let got = 0
      let all = 0
      for (const w of a.w) {
        const value = rare.get(w) ?? common
        all += value
        const exact = has.get(w)
        if (exact) got += value * exact
        else for (const n of near.get(w) ?? []) if (has.has(n)) { got += value * 0.45; break }
      }
      const s = (got / all) * a.weight
      best = Math.max(best, s)
      sum += s
    }
    const score = (best + 0.25 * sum) * (slowSite(clip) ? 0.85 : 1)
    if (score > 0.2) out.push({ clip, score })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, most)
}

// Wikimedia Commons

/** Websites ask automatic clients to say what they are. A studio with its own website can add its address here. */
export const AGENT = `ClipFinder/1.0 (video editing tool${process.env.YAPPERBOARD_CONTACT ? `; ${process.env.YAPPERBOARD_CONTACT}` : ''})`

/** Only licences that allow cutting, colouring and selling: public domain, CC0 and CC BY. Not SA, NC or ND. */
export function freeLicence(name: string): 'free' | 'credit' | null {
  const l = name.trim().toLowerCase().replace(/[-_]/g, ' ').replace(/\s+/g, ' ')
  if (/^(cc0|cc zero|public domain|pd\b)/.test(l)) return 'free'
  if (/^(cc by|attribution) ?\d(\.\d)?( [a-z]{2,3})?$/.test(l) && !/ (sa|nc|nd)$/.test(l)) return 'credit'
  return null
}

/** What may leave the computer: at most three plain words, and nothing for adults. */
export function safeSearch(q: string): string {
  if (!maySearch(q)) return ''
  return (q.normalize('NFC').match(/\p{L}{2,20}/gu) ?? []).slice(0, 3).join(' ').toLowerCase()
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
let quietUntil = 0
let lastCall = 0
let line: Promise<unknown> = Promise.resolve()

/** When Commons says "too many requests", nobody asks it for anything until the time it names has passed. */
export const commonsIsQuiet = (): boolean => Date.now() < quietUntil
export function heardFromCommons(r: Response): void {
  if (r.status === 429 && /wikimedia\.org$/.test(new URL(r.url).hostname)) quietUntil = Math.max(quietUntil, Date.now() + Math.min(900, Number(r.headers.get('retry-after')) || 60) * 1000)
}

/** One request at a time, with a short pause between them. */
async function polite<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  const turn = line.then(async () => {
    for (let k = 0; k < 2; k++) {
      if (signal?.aborted || commonsIsQuiet()) return null
      await wait(Math.max(0, lastCall + 350 - Date.now()))
      lastCall = Date.now()
      try {
        const r = await fetch(url, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.any([AbortSignal.timeout(9000), ...(signal ? [signal] : [])]) })
        if (r.ok) return (await r.json()) as T
        heardFromCommons(r)
        if (r.status !== 429) await wait(2000)
      } catch {
        if (k) return null
      }
    }
    return null
  })
  line = turn.catch(() => null)
  return turn
}

interface CommonsPage {
  title: string
  videoinfo?: CommonsFile[]
  imageinfo?: CommonsFile[]
}
interface CommonsFile {
  url: string
  thumburl?: string
  descriptionurl: string
  width: number
  height: number
  duration?: number
  size: number
  mime: string
  extmetadata?: Record<string, { value: unknown }>
  derivatives?: { transcodekey?: string; src: string; height?: number }[]
}

const plain = (v: unknown) => String(v ?? '').replace(/<[^>]+>/g, ' ').replace(/&\w+;/g, ' ').replace(/\s+/g, ' ').trim()

/** Commons is an archive, not a film library: most of its videos are news, lectures and science. */
const NOT_FOOTAGE =
  /police|bodycam|\bDOD\b|\barmy\b|marines?\b|navy|air force|military|soldier|\bwar\b|attack|protest|riot|shooting|suspect|arrest|court|president|minister|politic|election|parliament|conference|interview|lecture|speech|speaks|announce|\bnews\b|\bvoa\b|episode|tutorial|how to|explain|trailer|promo|advert|music video|\bsong\b|game|cartoon|animat|simulat|\b(veo|sora|hailuo|generated)\b|surgery|patient|disease|\b(cell|mice|mouse|rat|protein|neuron)s?\b|supplement|journal|covid|corona|hurricane|accident|dead|funeral|church service/i

export function fromCommons(p: CommonsPage): Clip | null {
  const f = (p.videoinfo ?? p.imageinfo)?.[0]
  if (!f) return null
  const meta = (k: string) => plain(f.extmetadata?.[k]?.value)
  const right = freeLicence(meta('LicenseShortName'))
  // "Restrictions" marks trademarks and people's personality rights.
  if (!right || meta('Restrictions')) return null
  const video = f.mime.startsWith('video/')
  if (NOT_FOOTAGE.test(`${p.title} ${meta('Categories')} ${meta('ImageDescription').slice(0, 200)}`)) return null
  const dur = f.duration ?? 0
  if (Math.min(f.width, f.height) < 720 || (video && (dur < 4 || dur > 600)) || (!video && f.mime !== 'image/jpeg')) return null
  const title = p.title.replace(/^File:|\.\w+$/g, '').replace(/_/g, ' ')
  // Commons keeps smaller copies of every video. 1080 is all we need, and it downloads much faster.
  const copy = f.derivatives?.find(d => /^1080p\.vp9/.test(d.transcodekey ?? '')) ?? (f.height > 1100 || f.size / Math.max(1, dur) > 2.5e6 ? f.derivatives?.find(d => /^1080p/.test(d.transcodekey ?? '')) : undefined)
  const clean = (u: string) => u.replace(/\?utm_.*$/, '')
  return {
    id: `cm-${createHash('sha1').update(p.title).digest('hex').slice(0, 12)}`,
    kind: video ? 'video' : 'image',
    title,
    tags: meta('Categories').split('|').slice(0, 12),
    seen: meta('ImageDescription').slice(0, 160),
    credit: right === 'credit' ? `"${title}" by ${meta('Artist').slice(0, 60) || 'unknown'}, ${meta('LicenseShortName')}, via Wikimedia Commons` : null,
    page: f.descriptionurl,
    url: clean(copy?.src ?? f.url),
    w: f.width,
    h: f.height,
    dur,
    bytes: copy ? undefined : f.size,
    at: video ? Math.min(dur / 2, 3) : 0,
    ...(f.thumburl ? { thumb: clean(f.thumburl) } : {}),
  }
}

/** Several searches in one request, because Commons allows only a few requests a minute. Answers are kept for a month. */
export async function searchCommons(kind: 'video' | 'image', searches: string[], signal?: AbortSignal): Promise<Clip[]> {
  const asks = [...new Set(searches.map(safeSearch).filter(Boolean))]
  if (!asks.length || process.env.YAPPERBOARD_OFFLINE) return []
  const q = `filetype:${kind === 'video' ? 'video' : 'bitmap'} ${asks.map(a => (a.includes(' ') ? `"${a}"` : a)).join(' OR ')}`
  const file = join(cacheDir('search'), `${createHash('sha1').update(q).digest('hex')}.json`)
  if (existsSync(file)) {
    const kept = JSON.parse(readFileSync(file, 'utf8')) as { at: number; clips: Clip[] }
    if (Date.now() - kept.at < 30 * 86_400_000) return kept.clips
  }
  // Two requests: the search itself, then licence, size and links of everything it found.
  const found = await polite<{ pages?: { title: string }[] }>(`https://api.wikimedia.org/core/v1/commons/search/page?${new URLSearchParams({ q, limit: '50' })}`, signal)
  const titles = (found?.pages ?? []).map(p => p.title)
  if (!titles.length) return []
  const j = await polite<{ query?: { pages?: CommonsPage[] } }>(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'videoinfo', viprop: 'url|size|mime|extmetadata|derivatives', viurlwidth: '500', titles: titles.join('|') })}`, signal)
  if (!j?.query) return []
  const clips = (j.query.pages ?? []).sort((a, b) => titles.indexOf(a.title) - titles.indexOf(b.title)).map(fromCommons).filter(c => c !== null)
  writeFileSync(file, JSON.stringify({ at: Date.now(), clips }))
  return clips
}
