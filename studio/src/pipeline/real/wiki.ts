// Facts about brands and people: Wikidata, Wikimedia Commons, Wikipedia, and DuckDuckGo for official pages.
// Only the name that is looked for leaves the computer, never what was said.
import { createHash } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cacheDir } from '../../config.ts'
import { AGENT, commonsIsQuiet, freeLicence, heardFromCommons } from '../footage-find.ts'
import { NotThere, publicUrl, safeUrl, sleep } from './chrome.ts'

const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'

/** Letters and digits only, small, without accents. */
export const flat = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Downloads something public. Every redirect is looked at again, so none leads into the home network. */
export async function fetchPublic(address: string, signal: AbortSignal, most = 25e6): Promise<{ data: Buffer; type: string; url: string }> {
  let url = await safeUrl(address)
  for (let hop = 0; hop < 6; hop++) {
    const wiki = /\.(wikimedia|wikipedia|wikidata)\.org$/.test(url.hostname)
    if (wiki && commonsIsQuiet()) throw new NotThere('Wikimedia asked us to wait')
    const r = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': wiki ? AGENT : DESKTOP, 'Accept-Language': 'en-US,en' }, signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) })
    const next = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null
    if (next) {
      url = await safeUrl(new URL(next, url).href)
      continue
    }
    heardFromCommons(r)
    if (!r.ok) throw new NotThere(`${url.hostname} answered with an error (${r.status})`)
    if (Number(r.headers.get('content-length') ?? 0) > most) throw new NotThere('the file is too big')
    const data = Buffer.from(await r.arrayBuffer())
    if (data.length > most) throw new NotThere('the file is too big')
    return { data, type: r.headers.get('content-type') ?? '', url: url.href }
  }
  throw new NotThere('the address leads in a circle')
}

let line: Promise<unknown> = Promise.resolve()

/**
 * One question to Wikidata, Wikipedia or Commons. They allow strangers only a few a minute, so questions go one after
 * the other, answers are kept for a month, and when they say "wait", everybody waits.
 */
async function ask<T>(host: string, params: Record<string, string>, signal: AbortSignal): Promise<T> {
  const url = `https://${host}/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', ...params })}`
  const file = join(cacheDir('facts'), `${createHash('sha1').update(url).digest('hex')}.json`)
  try {
    if (Date.now() - statSync(file).mtimeMs < 30 * 86_400_000) return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {}
  const turn = line.then(async () => {
    let waited = 0
    for (let k = 0; k < 5 && waited < 9; k++) {
      signal.throwIfAborted()
      if (commonsIsQuiet()) break
      let pause = 1
      try {
        const r = await fetch(url, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) })
        if (r.ok) {
          const answer = (await r.json()) as T
          writeFileSync(file, JSON.stringify(answer))
          return answer
        }
        pause = (Number(r.headers.get('retry-after')) || 2) + 0.3
        // A long wait is told to everybody, also to the search for clips.
        if (pause > 8) heardFromCommons(r)
      } catch {
        signal.throwIfAborted()
      }
      waited += pause
      if (waited < 9) await sleep(pause * 1000)
    }
    throw new NotThere('Wikipedia is too busy right now')
  })
  line = turn.catch(() => {}).then(() => sleep(350))
  return turn
}

interface Claim { rank: string; mainsnak: { datavalue?: { value: unknown } }; qualifiers?: Record<string, { datavalue?: { value: unknown } }[]> }
export interface Entity {
  id: string
  labels?: Record<string, { value: string }>
  descriptions?: Record<string, { value: string }>
  aliases?: Record<string, { value: string }[]>
  claims?: Record<string, Claim[]>
  sitelinks?: Record<string, { title: string }>
}

interface Known { id: string; label?: string; match?: { text?: string } }
const lookUp = async (name: string, signal: AbortSignal, most: number): Promise<Known[]> =>
  (await ask<{ search?: Known[] }>('www.wikidata.org', { action: 'wbsearchentities', search: name.slice(0, 80), language: 'en', limit: String(most) }, signal))?.search ?? []

/** What Wikidata knows under this name, most likely first. `exact`: only things that are really called like that. */
export async function entities(name: string, signal: AbortSignal, most = 5, exact = false): Promise<Entity[]> {
  const found = await lookUp(name, signal, most)
  const ids = found.filter(s => !exact || [s.label, s.match?.text].some(t => t && flat(t) === flat(name))).map(s => s.id)
  if (!ids.length) return []
  const j = await ask<{ entities?: Record<string, Entity> }>('www.wikidata.org', { action: 'wbgetentities', ids: ids.join('|'), props: 'labels|descriptions|aliases|claims|sitelinks', languages: 'en|mul', sitefilter: 'enwiki' }, signal)
  return ids.flatMap(id => j?.entities?.[id] ?? [])
}

export const nameOf = (e: Entity) => e.labels?.en?.value ?? e.labels?.mul?.value ?? ''
export const about = (e: Entity) => e.descriptions?.en?.value ?? ''
export const allNames = (e: Entity) => [nameOf(e), ...(e.aliases?.en ?? []).map(a => a.value), ...(e.aliases?.mul ?? []).map(a => a.value)].filter(Boolean).map(flat)

/** The values that are true today: nothing outdated, the preferred ones first. */
export function facts(e: Entity, property: string): string[] {
  const now = (e.claims?.[property] ?? []).filter(c => c.rank !== 'deprecated' && !c.qualifiers?.P582)
  return now.sort((a, b) => Number(b.rank === 'preferred') - Number(a.rank === 'preferred')).flatMap(c => {
    const v = c.mainsnak.datavalue?.value as string | { id?: string } | undefined
    return typeof v === 'string' ? v : (v?.id ?? [])
  })
}

/** The official website, in English when there are several. */
export function website(e: Entity): string | null {
  const all = (e.claims?.P856 ?? []).filter(c => c.rank !== 'deprecated' && !c.qualifiers?.P582 && typeof c.mainsnak.datavalue?.value === 'string')
  const rate = (c: Claim) => {
    const tongue = (c.qualifiers?.P407?.[0]?.datavalue?.value as { id?: string } | undefined)?.id
    return (c.rank === 'preferred' ? 4 : 0) + (tongue === 'Q1860' ? 2 : tongue ? 0 : 1)
  }
  return (all.sort((a, b) => rate(b) - rate(a))[0]?.mainsnak.datavalue?.value as string | undefined) ?? null
}

export interface WikiFile { name: string; url: string; big: string; page: string; mime: string; w: number; h: number; licence: string; artist: string }
const plain = (v: unknown) => String(v ?? '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ').trim()

/** Links, size, licence and author of files on Wikimedia Commons. */
export async function wikiFiles(names: string[], signal: AbortSignal, width = 1280): Promise<WikiFile[]> {
  if (!names.length) return []
  type Page = { title: string; imageinfo?: { url: string; thumburl?: string; descriptionurl: string; mime: string; width: number; height: number; extmetadata?: Record<string, { value: unknown }> }[] }
  const j = await ask<{ query?: { pages?: Page[] } }>('commons.wikimedia.org', { action: 'query', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(width), titles: names.map(n => `File:${n}`).join('|') }, signal)
  const files = (j?.query?.pages ?? []).flatMap((p): WikiFile[] => {
    const f = p.imageinfo?.[0]
    if (!f) return []
    return [{ name: p.title.replace(/^File:/, ''), url: f.url, big: f.thumburl ?? f.url, page: f.descriptionurl, mime: f.mime, w: f.width, h: f.height, licence: plain(f.extmetadata?.LicenseShortName?.value), artist: plain(f.extmetadata?.Artist?.value).slice(0, 80) }]
  })
  const key = (s: string) => s.replaceAll('_', ' ')
  return names.flatMap(n => files.find(f => key(f.name) === key(n)) ?? [])
}

/** The line under the video, or null when nobody has to be named. */
export const creditFor = (f: WikiFile, what: string): string | null =>
  freeLicence(f.licence) === 'free' ? null : `${what}: ${f.artist || 'unknown author'}, ${f.licence || 'licence on the page'}, via Wikimedia Commons`

export interface Article { intro: string; picture: string | null }

/** The first sentences of articles on Wikipedia, and the picture there when its licence is free. */
export async function articles(titles: string[], signal: AbortSignal): Promise<Map<string, Article>> {
  type Page = { title: string; extract?: string; pageimage?: string }
  if (!titles.length) return new Map()
  const j = await ask<{ query?: { pages?: Page[] } }>('en.wikipedia.org', { action: 'query', prop: 'extracts|pageimages', exintro: '1', explaintext: '1', exlimit: 'max', piprop: 'name', pilimit: 'max', pilicense: 'free', titles: titles.join('|') }, signal)
  return new Map((j?.query?.pages ?? []).map(p => [p.title, { intro: p.extract ?? '', picture: p.pageimage ?? null }]))
}

export interface Hit { url: string; title: string }

/** The links on a DuckDuckGo result page, without adverts. */
export function readHits(html: string): Hit[] {
  const out: Hit[] = []
  for (const block of html.split(/<div class="result /).slice(1)) {
    if (/^[^"]*result--ad/.test(block)) continue
    const m = /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(block)
    if (!m) continue
    const raw = m[1]!.replaceAll('&amp;', '&')
    const inner = /[?&]uddg=([^&]+)/.exec(raw)?.[1]
    try {
      const url = publicUrl(inner ? decodeURIComponent(inner) : raw.replace(/^\/\//, 'https://'))
      if (!/(^|\.)duckduckgo\.com$/.test(url.hostname)) out.push({ url: url.href, title: plain(m[2]) })
    } catch {}
  }
  return out
}

/** Results for a few words. An empty list when DuckDuckGo doesn't want to answer: then we don't insist. */
export async function search(words: string, signal: AbortSignal): Promise<Hit[]> {
  try {
    const { data } = await fetchPublic(`https://html.duckduckgo.com/html/?${new URLSearchParams({ q: words.slice(0, 120), kl: 'us-en', kp: '1' })}`, signal, 3e6)
    return readHits(data.toString())
  } catch {
    signal.throwIfAborted()
    return []
  }
}

const bare = (host: string) => host.replace(/^www\./, '')
const LOOSE = new Set('the a an of for to and by from official site website page homepage home online'.split(' '))
export const nameWords = (s: string) => flat(s).split(' ').filter(w => w && !LOOSE.has(w))

/**
 * Picks the official page among the results: it must be on the brand's own site, or on one that carries the name in
 * its address. Among those the one whose address and title say most of the wanted words, and the higher one.
 */
export function pickOfficial(what: string, hits: Hit[], site: string | null): string | null {
  const want = nameWords(what)
  const home = site ? bare(new URL(site).hostname) : null
  const rated = hits.flatMap((h, k) => {
    const u = new URL(h.url)
    const host = bare(u.hostname)
    const name = host.split('.').slice(0, -1).join('').replace(/[^\p{L}\p{N}]/gu, '')
    const own = home ? host === home || host.endsWith(`.${home}`) : want.length > 0 && (name.includes(want.join('')) || (want[0]!.length > 3 && name.includes(want[0]!)) || [2, 3].some(n => want.length >= n && want.slice(0, n).join('').length > 3 && name === want.slice(0, n).join('')))
    if (!own) return []
    const says = flat(`${u.pathname} ${h.title}`).split(' ')
    const share = want.filter(w => says.includes(w) || name.includes(w)).length / Math.max(1, want.length)
    return [{ url: h.url, value: share * 3 - k * 0.25 - (home && host !== home ? 0.6 : 0) }]
  })
  return rated.sort((a, b) => b.value - a.value)[0]?.url ?? null
}

/** The brand inside a longer name: "Ahrefs free tools" belongs to Ahrefs. */
export async function brandIn(what: string, signal: AbortSignal): Promise<{ entity: Entity; words: number } | null> {
  const w = what.trim().split(/\s+/).slice(0, 5)
  for (let n = w.length; n > 0; n--) {
    const name = w.slice(0, n).join(' ')
    const hit = (await entities(name, signal, 5, true)).find(website)
    if (hit) return { entity: hit, words: n }
  }
  return null
}

/** The website is called exactly like the first words of the name: ahrefs.com for "Ahrefs free tools". */
const sameName = (url: string, what: string) => {
  const name = bare(new URL(url).hostname).split('.').at(-2) ?? ''
  const w = nameWords(what)
  return name.length > 2 && w.some((_, k) => w.slice(0, k + 1).join('') === name.replace(/-/g, ''))
}

const NOT_A_PAGE = /(^|\.)(youtube|tiktok|instagram|facebook|pinterest|reddit|x|twitter|quora|amazon|etsy|ebay|linkedin|apple|play\.google|chromewebstore\.google)\.[a-z.]+$/

const isKind = (what: string): boolean => !/\p{Lu}/u.test(what.trim().slice(1)) && nameWords(what).length > 2

/** "free wedding budget calculator" names no company, so any page that really is one will do. With a name in it only the owner's page counts. */
export function anyGood(what: string, hits: Hit[]): string | null {
  const want = nameWords(what).filter(w => !/^(free|online|best|good|simple|a|an|the)$/.test(w))
  if (want.length < 2) return null
  for (const h of hits) {
    const u = new URL(h.url)
    if (NOT_A_PAGE.test(u.hostname)) continue
    const says = flat(`${u.hostname} ${u.pathname} ${h.title}`)
    if (want.every(w => says.includes(w.replace(/s$/, '')))) return h.url
  }
  return null
}

export async function officialPage(what: string, signal: AbortSignal): Promise<string> {
  const hits = await search(what, signal)
  // Small letters only: a kind of thing, not somebody's name. Otherwise "free wedding calculator" ends at the band called Free.
  if (isKind(what)) {
    const any = anyGood(what, hits)
    if (any) return any
    throw new NotThere(`no good page of "${what}" was found`)
  }
  const quick = pickOfficial(what, hits, null)
  if (quick && sameName(quick, what)) return quick
  const brand = await brandIn(what, signal).catch(() => (signal.throwIfAborted(), null))
  const site = brand && website(brand.entity)
  const page = pickOfficial(what, hits, site)
  // The front page is only right when nothing more than the brand was asked for.
  if (site && (brand.words === what.trim().split(/\s+/).length || nameWords(what).length <= brand.words)) return site
  if (page ?? site) return (page ?? site)!
  throw new NotThere(`no official page of "${what}" was found for sure`)
}
