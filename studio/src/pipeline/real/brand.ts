// Logos in their real colours and the real faces of people. When something is not sure, it is missing: a wrong face is worse than none.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ffmpeg, probe } from '../../exec.ts'
import { words } from '../footage-find.ts'
import { NotThere, safeUrl, type Tab } from './chrome.ts'
import { look } from './eyes.ts'
import type { Real, Want } from './types.ts'
import { about, allNames, articles, brandIn, creditFor, entities, facts, fetchPublic, flat, nameOf, officialPage, search, website, wikiFiles, type Entity } from './wiki.ts'

// Logos

/** Only the drawing: no code, nothing that is loaded from somewhere else. Null when it is not a usable SVG. */
export function cleanSvg(raw: string): { svg: string; box: [number, number, number, number] } | null {
  let svg = raw.replace(/<\?xml[\s\S]*?\?>|<!DOCTYPE[^>[]*(\[[\s\S]*?\])?[^>]*>|<!--[\s\S]*?-->/gi, '').trim()
  // Adobe writes shortcuts for addresses. Without their list the file could not be read any more.
  for (const m of raw.matchAll(/<!ENTITY\s+(\w+)\s+"([^"]*)"/g)) svg = svg.replaceAll(`&${m[1]};`, m[2]!)
  svg = svg
    .replace(/<(script|foreignObject|iframe|metadata)\b[\s\S]*?(<\/\1>|\/>)/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\s(xlink:)?href\s*=\s*("(?!#|data:image)[^"]*"|'(?!#|data:image)[^']*')/gi, '')
    .replace(/@import[^;]+;/gi, '')
  const start = svg.indexOf('<svg')
  const root = /^<svg\b[^>]*>/.exec(svg.slice(start))?.[0]
  if (start < 0 || !root) return null
  const get = (k: string) => new RegExp(`\\s${k}\\s*=\\s*["']([^"']+)["']`, 'i').exec(root)?.[1]
  const view = get('viewBox')?.trim().split(/[\s,]+/).map(Number)
  const size = [get('width'), get('height')].map(v => (v && !v.includes('%') ? parseFloat(v) : NaN))
  const box = view?.length === 4 && view.every(Number.isFinite) && view[2]! > 0 && view[3]! > 0 ? view : size.every(n => n > 0) ? [0, 0, ...size] : null
  if (!box) return null
  svg = svg.slice(start).replace(root, root.replace(/\s(viewBox|width|height|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/gi, ''))
  return { svg, box: box as [number, number, number, number] }
}

/** The same drawing, cut to one part of it. The longer side becomes `most` dots. */
export function cutSvg(svg: string, box: number[], most = 512): { svg: string; w: number; h: number } {
  const k = most / Math.max(box[2]!, box[3]!)
  const [w, h] = [Math.round(box[2]! * k * 10) / 10, Math.round(box[3]! * k * 10) / 10]
  return { svg: svg.replace('<svg', `<svg viewBox="${box.map(n => Number(n.toFixed(3))).join(' ')}" width="${w}" height="${h}"`), w, h }
}

/** Everything as shares of the picture, 0 to 1. */
interface Part { x: number; y: number; w: number; h: number; dark: number; light: number; colour: string; vivid: boolean }
interface Ink { w: number; h: number; plate: boolean; all: Part; mark: Part | null }

/** In-page: where the ink of a logo is, how well it reads on black and on white, and its main colour. */
async function inkOf(src: string): Promise<Ink | null> {
  const img = new Image()
  img.src = src
  try {
    await img.decode()
  } catch {
    return null
  }
  const [nw, nh] = [img.naturalWidth, img.naturalHeight]
  if (!nw || !nh) return null
  const k = Math.min(1, 700 / Math.max(nw, nh))
  const [W, H] = [Math.max(1, Math.round(nw * k)), Math.max(1, Math.round(nh * k))]
  const c = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!
  c.drawImage(img, 0, 0, W, H)
  const px = c.getImageData(0, 0, W, H).data
  const at = (x: number, y: number) => (y * W + x) * 4
  // A plate: all four corners are filled, so the logo brings its own ground.
  const plate = [at(0, 0), at(W - 1, 0), at(0, H - 1), at(W - 1, H - 1)].every(i => px[i + 3]! > 240)
  const lum = (i: number) => {
    const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * f(px[i]!) + 0.7152 * f(px[i + 1]!) + 0.0722 * f(px[i + 2]!)
  }
  const part = (x0: number, x1: number) => {
    let [l, r, t, b, n, dark, light] = [W, -1, H, -1, 0, 0, 0]
    const bins = new Map<number, [number, number, number, number, boolean]>()
    for (let y = 0; y < H; y++)
      for (let x = x0; x < x1; x++) {
        const i = at(x, y)
        if (px[i + 3]! < 40) continue
        l = Math.min(l, x), r = Math.max(r, x), t = Math.min(t, y), b = Math.max(b, y)
        if (px[i + 3]! < 200) continue
        n++
        const L = lum(i)
        if ((L + 0.05) / 0.056 >= 2.4) dark++
        if (1.05 / (L + 0.05) >= 1.6) light++
        const [R, G, B] = [px[i]!, px[i + 1]!, px[i + 2]!]
        const [hi, lo] = [Math.max(R, G, B), Math.min(R, G, B)]
        const key = ((R >> 4) << 8) | ((G >> 4) << 4) | (B >> 4)
        const bin = bins.get(key) ?? [0, 0, 0, 0, hi - lo > 45 && hi > 60]
        bin[0]++, (bin[1] += R), (bin[2] += G), (bin[3] += B)
        bins.set(key, bin)
      }
    if (r < 0 || !n) return null
    const all = [...bins.values()].sort((a, b) => b[0] - a[0])
    const strong = all.filter(v => v[4])
    const vivid = strong.reduce((s, v) => s + v[0], 0) > n * 0.06
    const [m, R, G, B] = (vivid ? strong : all)[0]!
    return { x: l / W, y: t / H, w: (r + 1 - l) / W, h: (b + 1 - t) / H, dark: dark / n, light: light / n, vivid, colour: `#${[R, G, B].map(v => Math.round(v / m).toString(16).padStart(2, '0')).join('')}` }
  }
  const all = part(0, W)
  if (!all) return null
  // Many logos are a sign and then the name. The sign ends at the first empty gap.
  let mark = null
  if (!plate) {
    const empty = (x: number) => {
      for (let y = 0; y < H; y++) if (px[at(x, y) + 3]! >= 40) return false
      return true
    }
    const from = Math.floor(all.x * W)
    const gap = Math.max(2, all.w * W * 0.012)
    for (let x = from, run = 0; x < W && x < from + all.w * W * 0.6; x++) {
      run = empty(x) ? run + 1 : 0
      if (run < gap) continue
      mark = part(from, x)
      break
    }
    const shape = mark && (mark.w * W) / (mark.h * H)
    if (!mark || !shape || shape < 0.55 || shape > 1.6 || mark.h < all.h * 0.7) mark = null
  }
  return { w: nw, h: nh, plate, all, mark }
}

interface Candidate { from: 'wikidata' | 'site' | 'icons'; bonus: number; source: string; credit: string | null; data: Buffer; svg?: ReturnType<typeof cleanSvg> }

const slugOf = (brand: string) => brand.toLowerCase().replaceAll('+', 'plus').replaceAll('.', 'dot').replaceAll('&', 'and').normalize('NFKD').replace(/[^a-z0-9]/g, '')

/** The icons a website names in its head, biggest first. */
export function iconsIn(html: string, base: string): string[] {
  const out: { url: string; value: number }[] = []
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const get = (k: string) => new RegExp(`\\s${k}\\s*=\\s*["']?([^"'\\s>]+(?:[^"'>]*[^"'\\s>])?)`, 'i').exec(tag)?.[1]
    const rel = get('rel') ?? ''
    const href = get('href')
    if (!href || !/icon/i.test(rel) || /mask/i.test(rel)) continue
    const size = parseInt(get('sizes') ?? '') || (/apple/i.test(rel) ? 170 : 40)
    out.push({ url: new URL(href.replaceAll('&amp;', '&'), base).href, value: /\.svg(\?|$)/i.test(href) || get('type') === 'image/svg+xml' ? 5000 : size })
  }
  const named = /"logo"\s*:\s*(?:\{[^{}]*?"url"\s*:\s*)?"(https?:[^"]+)"/.exec(html)?.[1]
  if (named) out.push({ url: named.replaceAll('\\/', '/'), value: 600 })
  return [...new Set(out.sort((a, b) => b.value - a.value).map(o => o.url))]
}

export async function logo(want: Want, root: string, tab: () => Promise<Tab>, signal: AbortSignal): Promise<Real> {
  const brand = want.what.replace(/\([^)]*\)|\blogo(type)?\b|,.*$/gi, ' ').replace(/\s+/g, ' ').trim()
  // Without Wikidata there is still the brand's own site.
  const known = await entities(brand, signal, 5).catch((): Entity[] => (signal.throwIfAborted(), []))
  const hasLogo = (e: Entity) => ['P154', 'P8972', 'P2910'].some(p => facts(e, p).length)
  const named = known.filter(e => allNames(e).includes(flat(brand)))
  const entity = named.find(hasLogo) ?? named.find(website) ?? null
  const site = want.url ?? (entity ? website(entity) : await officialPage(brand, signal).catch(() => null))

  const fromWiki = async (): Promise<Candidate[]> => {
    if (!entity) return []
    const names = [...facts(entity, 'P154').slice(0, 2).map(n => [n, 20] as const), ...facts(entity, 'P8972').slice(0, 1).map(n => [n, 15] as const), ...facts(entity, 'P2910').slice(0, 1).map(n => [n, 12] as const)]
    const files = await wikiFiles(names.map(n => n[0]), signal)
    return Promise.all(files.map(async (f): Promise<Candidate> => {
      const svg = f.mime === 'image/svg+xml'
      const { data } = await fetchPublic(svg ? f.url : f.big, signal)
      return { from: 'wikidata', bonus: names.find(n => n[0].replaceAll('_', ' ') === f.name.replaceAll('_', ' '))?.[1] ?? 10, source: f.page, credit: creditFor(f, 'Logo'), data, ...(svg ? { svg: cleanSvg(data.toString()) } : {}) }
    }))
  }
  const fromSite = async (): Promise<Candidate[]> => {
    if (!site) return []
    const page = await fetchPublic(site, signal, 8e6)
    const got = await Promise.allSettled(iconsIn(page.data.toString(), page.url).slice(0, 3).map(async (url): Promise<Candidate> => {
      const f = await fetchPublic(url, signal)
      const svg = /svg/.test(f.type) || /^\s*<(\?xml|svg)/.test(f.data.subarray(0, 60).toString())
      return { from: 'site', bonus: 8, source: page.url, credit: null, data: f.data, ...(svg ? { svg: cleanSvg(f.data.toString()) } : {}) }
    }))
    return got.flatMap(g => (g.status === 'fulfilled' ? g.value : []))
  }
  const fromIcons = async (): Promise<Candidate[]> => {
    const { data } = await fetchPublic(`https://cdn.simpleicons.org/${slugOf(brand)}`, signal)
    return [{ from: 'icons', bonus: 0, source: `https://simpleicons.org/?q=${slugOf(brand)}`, credit: null, data, svg: cleanSvg(data.toString()) }]
  }
  const all = (await Promise.allSettled([fromWiki(), fromSite(), fromIcons()])).flatMap(r => (r.status === 'fulfilled' ? r.value : []))
  signal.throwIfAborted()
  const usable = all.filter(c => c.svg !== null)
  if (!usable.length) throw new NotThere(`no logo of ${brand} was found`)

  const t = await tab()
  const asSrc = (c: Candidate) => (c.svg ? `data:image/svg+xml;base64,${Buffer.from(cutSvg(c.svg.svg, c.svg.box, 1024).svg).toString('base64')}` : `data:image/${c.data[0] === 0xff ? 'jpeg' : c.data.subarray(8, 12).toString() === 'WEBP' ? 'webp' : c.data[0] === 0 ? 'x-icon' : 'png'};base64,${c.data.toString('base64')}`)
  const rated: { c: Candidate; ink: Ink; part: Part; value: number }[] = []
  for (const c of usable) {
    const ink = await t.js(inkOf, asSrc(c))
    if (!ink) continue
    const sharp = c.svg ? 25 : Math.max(ink.all.w * ink.w, ink.all.h * ink.h) >= 512 ? 0 : -45
    const value = (p: Part) => 100 * (ink.plate ? 0.75 : Math.min(p.dark, p.light)) + sharp + c.bonus
    rated.push({ c, ink, part: ink.all, value: value(ink.all) })
    if (ink.mark) rated.push({ c, ink, part: ink.mark, value: value(ink.mark) - 4 })
  }
  const best = rated.sort((a, b) => b.value - a.value)[0]
  if (!best) throw new NotThere(`no logo of ${brand} could be read`)
  const { c, ink, part } = best

  // The brand's own colour: Simple Icons keeps the official ones. A black there only counts when the logo has no colour.
  const official = /fill="(#[0-9a-f]{6})"/i.exec(usable.find(x => x.from === 'icons')?.data.toString() ?? '')?.[1]?.toLowerCase()
  const grey = !official || Math.max(...rgb(official)) - Math.min(...rgb(official)) < 24
  const real = rated.find(r => r.c.from !== 'icons' && r.part.vivid)?.part
  const colour = (!grey ? official : real?.colour ?? official ?? part.colour)!

  const file = (ext: string) => `assets/real/${want.id}-1.${ext}`
  let state: Real['states'][number]
  if (c.svg) {
    const [x, y, w, h] = c.svg.box
    const cut = cutSvg(c.svg.svg, [x + part.x * w, y + part.y * h, part.w * w, part.h * h])
    writeFileSync(join(root, file('svg')), cut.svg)
    state = { file: file('svg'), w: cut.w, h: cut.h, spots: [] }
  } else {
    const [w, h] = [Math.round(part.w * ink.w), Math.round(part.h * ink.h)]
    const k = Math.max(1, 512 / Math.max(w, h))
    if (k > 3) throw new NotThere(`only a very small logo of ${brand} was found`)
    const raw = join(root, file('raw'))
    writeFileSync(raw, c.data)
    try {
      await ffmpeg(['-i', raw, '-frames:v', '1', '-vf', `crop=${w}:${h}:${Math.round(part.x * ink.w)}:${Math.round(part.y * ink.h)},scale=${Math.round(w * k)}:${Math.round(h * k)}:flags=lanczos`, '-pix_fmt', 'rgba', join(root, file('png'))], { signal, timeoutMs: 15_000 })
    } finally {
      rmSync(raw, { force: true })
    }
    state = { file: file('png'), w: Math.round(w * k), h: Math.round(h * k), spots: [] }
  }
  // Which ground it needs: "any", "light" or "dark".
  const ground = ink.plate || Math.min(part.dark, part.light) > 0.85 ? 'any' : part.light >= part.dark ? 'light' : 'dark'
  state.spots.push({ text: brand, x: 0, y: 0, w: state.w, h: state.h, tag: `logo-on-${ground}` })
  return { id: want.id, kind: 'logo', what: want.what, title: entity ? nameOf(entity) || brand : brand, source: c.source, credit: c.credit, scale: 1, states: [state], colour }
}
const rgb = (hex: string) => [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16))

// People

/** "Tobi Lütke, CEO of Shopify" is a name and why somebody knows them. */
export function whoIs(what: string): { name: string; why: string } {
  const m = /^(.+?)\s*(?:[,(:;–—]|\s-\s|\s(?:is|who|the|from|of)\s)(.*)$/su.exec(what.trim())
  if (m) return { name: m[1]!.trim(), why: m[2]!.replace(/[()]/g, ' ').trim() }
  const parts = what.trim().split(/\s+/)
  let n = 0
  while (n < parts.length && n < 5 && (/^\p{Lu}[\p{Ll}'’.-]|^\p{Lu}\.?$/u.test(parts[n]!) || (n > 0 && /^(de|da|del|der|den|van|von|bin|al|la|le)$/.test(parts[n]!)))) n++
  return n > 1 ? { name: parts.slice(0, n).join(' '), why: parts.slice(n).join(' ') } : { name: what.trim(), why: '' }
}

/** Words that fit thousands of people. They count less than the name of a company or a book. */
const COMMON = new Set(words('founder cofounder ceo chief executive officer entrepreneur businessman businesswoman business company owner president author writer actor actress singer musician artist scientist professor engineer developer programmer designer investor coach athlete player speaker creator youtuber blogger journalist host american british german canadian french famous known man woman boss head inventor'))

/** How well what is known about somebody fits what was said about them. From 1 on it is the same person. */
export function fits(why: string, known: string): number {
  const have = new Set(words(known))
  return words(why).reduce((sum, w) => sum + (have.has(w) ? (COMMON.has(w) ? 0.5 : 1) : 0), 0)
}

interface FaceAt { people: number; x: number; y: number; height: number }
const FACE = 'You measure where a face is in a picture, so that it can be cut to a portrait. Look at the picture with see_clips, then answer with numbers. You never say who somebody is. Never ask questions.'
const share = (description: string) => ({ type: 'integer', description })
const faceSchema = {
  type: 'object', additionalProperties: false, required: ['people', 'x', 'y', 'height'],
  properties: {
    people: share('How many faces can be seen clearly. 0 when there is none'),
    x: share('The middle of the biggest face across the picture: 0 is the left edge, 100 the right edge'),
    y: share('The middle of that face from the top (0) to the bottom (100)'),
    height: share('How high the head is, from hair to chin, in percent of the height of the picture'),
  },
}

/** An upright 4:5 part with the head in the middle, a bit above the centre, and some shoulders. The whole picture when nobody knows where the face is. */
export function faceCrop(w: number, h: number, f: Partial<FaceAt>): { x: number; y: number; w: number; h: number } {
  if (!f.people || !f.height || f.x === undefined || f.y === undefined) return { x: 0, y: 0, w, h }
  const even = (n: number) => 2 * Math.floor(n / 2)
  // Never so tight that few dots are left.
  const high = Math.min(h, w / 0.8, Math.max((f.height / 100) * h * 2.7, 640))
  const wide = high * 0.8
  const put = (n: number, most: number) => even(Math.min(most, Math.max(0, n)))
  return { w: even(wide), h: even(high), x: put((f.x / 100) * w - wide / 2, w - wide), y: put((f.y / 100) * h - high * 0.38, h - high) }
}

export async function person(want: Want, root: string, tab: () => Promise<Tab>, signal: AbortSignal): Promise<Real> {
  const { name, why } = whoIs(want.what)
  const surname = flat(name).split(' ').at(-1)!
  const humans = (await entities(name, signal, 7)).filter(e => facts(e, 'P31').includes('Q5') && allNames(e).some(n => n.split(' ').includes(surname)))
  const texts = await articles(humans.flatMap(e => e.sitelinks?.enwiki?.title ?? []), signal)
  const known = humans.map(e => {
    const wiki = texts.get(e.sitelinks?.enwiki?.title ?? '') ?? { intro: '', picture: null }
    return { e, wiki, value: why ? fits(why, `${about(e)} ${wiki.intro}`) : 0 }
  })
  known.sort((a, b) => b.value - a.value)
  // Nothing said about them: only somebody whose name nobody else has, and who has an article.
  const sure = why ? known[0] && known[0].value >= 1 && known[0].value > (known[1]?.value ?? 0) : known.length === 1 && !!known[0]!.e.sitelinks?.enwiki
  const hit = sure ? known[0]! : null

  const save = async (data: Buffer) => {
    const dir = mkdtempSync(join(tmpdir(), 'yapperboard-face-'))
    const file = `assets/real/${want.id}-1.jpg`
    try {
      const [raw, whole, small] = [join(dir, 'raw'), join(dir, 'whole.jpg'), join(dir, 'small.jpg')]
      writeFileSync(raw, data)
      await ffmpeg(['-i', raw, '-frames:v', '1', '-vf', "scale='min(2400,iw)':-2:flags=lanczos", '-pix_fmt', 'yuvj420p', '-q:v', '2', whole], { signal, timeoutMs: 20_000 })
      await ffmpeg(['-i', whole, '-frames:v', '1', '-vf', 'scale=800:800:force_original_aspect_ratio=decrease', '-q:v', '4', small], { signal, timeoutMs: 20_000 })
      const size = await probe(whole)
      const f = await look<FaceAt>({ dir, pictures: [small], list: [{ n: 1, clip: { id: 'face', kind: 'image', title: 'the picture', tags: [], credit: null, url: '', w: size.width, h: size.height, dur: 0, at: 0 } }], system: FACE, schema: faceSchema, prompt: 'Where is the face in this picture?', signal }).catch((): Partial<FaceAt> => (signal.throwIfAborted(), {}))
      if (f.people === 0) throw new NotThere(`the free picture of ${name} does not show a face`)
      const box = faceCrop(size.width, size.height, f)
      await ffmpeg(['-i', whole, '-frames:v', '1', '-vf', `crop=${box.w}:${box.h}:${box.x}:${box.y},scale='min(1200,iw)':-2:flags=lanczos`, '-pix_fmt', 'yuvj420p', '-q:v', '2', join(root, file)], { signal, timeoutMs: 20_000 })
      const done = await probe(join(root, file))
      return { file, w: done.width, h: done.height, spots: [{ text: name, x: 0, y: 0, w: done.width, h: done.height, tag: 'person' }] }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const picture = hit && (facts(hit.e, 'P18')[0] ?? hit.wiki.picture)
  if (hit && picture) {
    const [f] = await wikiFiles([picture], signal, 1920)
    if (f) {
      const { data } = await fetchPublic(/^image\/(jpeg|png|webp)$/.test(f.mime) && f.w <= 2400 ? f.url : f.big, signal)
      return { id: want.id, kind: 'person', what: want.what, title: nameOf(hit.e) || name, source: f.page, credit: creditFor(f, 'Photo'), scale: 1, states: [await save(data)] }
    }
  }

  // Their own page, or the one of their company. The picture must carry their full name.
  const own = hit && website(hit.e)
  // Only a real name in it is worth a question: "CEO of Shopify", not "my neighbour".
  const named = why.match(/\p{Lu}[\p{L}\p{N}.&'-]+(?:\s+\p{Lu}[\p{L}\p{N}.&'-]+){0,2}/gu)?.filter(w => !/^(CEO|CTO|CFO|COO|The|A|An)$/.test(w)).at(-1)
  const company = named ? await brandIn(named, signal).catch(() => null) : null
  const firm = company && website(company.entity)
  const homes = [own, firm].filter(u => !!u).map(u => new URL(u!).hostname.replace(/^www\./, ''))
  if (homes.length) {
    const pages = (await search(`${name} ${why}`, signal)).map(h => h.url).filter(u => homes.some(h => new URL(u).hostname.replace(/^www\./, '').endsWith(h)))
    const t = await tab()
    for (const url of [...new Set([...(own ? [own] : []), ...pages])].slice(0, 2)) {
      try {
        await t.go(url)
        const src = await t.js((full: string) => {
          const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
          const hits = [...document.images].filter(i => norm(i.alt).includes(full) && i.naturalWidth >= 240 && i.naturalHeight >= 240)
          return hits.sort((a, b) => b.naturalWidth - a.naturalWidth)[0]?.currentSrc ?? null
        }, flat(name))
        if (!src || src.startsWith('data:')) continue
        await safeUrl(src)
        const { data } = await fetchPublic(src, signal)
        return { id: want.id, kind: 'person', what: want.what, title: name, source: url, credit: `Photo: ${new URL(url).hostname.replace(/^www\./, '')}`, scale: 1, states: [await save(data)] }
      } catch {
        signal.throwIfAborted()
      }
    }
  }
  throw new NotThere(hit ? `there is no free picture of ${name}` : `it is not sure who ${name} is, so no face is shown`)
}
