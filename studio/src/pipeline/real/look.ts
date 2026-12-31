// Everything that is read from a page or done inside it. The functions named in-page run in Chrome, so each one stands alone.
import type { Spot } from './types.ts'

export interface Box { x: number; y: number; w: number; h: number }
export interface Word extends Box { t: string }
/** A piece of the page: a paragraph, a heading, a button, a field, a picture. */
export interface Piece {
  tag: string
  /** Buttons, fields and pictures have a box of their own. Text only has the places of its words. */
  box: Box | null
  text: string
  size: number
  words: Word[]
}
export interface PageRead { title: string; url: string; height: number; pieces: Piece[] }

/** In-page: every visible piece of the page, in page dots. */
export function readPage(): PageRead {
  const pieces: Piece[] = []
  const inside = (r: { x: number; y: number; w: number; h: number }, c: { x: number; y: number; w: number; h: number }) => {
    const x = Math.max(r.x, c.x), y = Math.max(r.y, c.y)
    return { x, y, w: Math.min(r.x + r.w, c.x + c.w) - x, h: Math.min(r.y + r.h, c.y + c.h) - y }
  }
  const boxOf = (r: DOMRect) => ({ x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height })
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
  const everything = { x: 0, y: 0, w: innerWidth, h: 1e6 }
  /** Something else with a ground of its own lies on top. Only known for what is in the window. */
  const covered = (el: Element, b: { x: number; y: number; w: number; h: number }) => {
    const [x, y] = [b.x + b.w / 2 - scrollX, b.y + b.h / 2 - scrollY]
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight || el.getRootNode() !== document || getComputedStyle(el).pointerEvents === 'none') return false
    let top = document.elementFromPoint(x, y)
    if (!top || el.contains(top)) return false
    for (; top && !top.contains(el); top = top.parentElement) {
      const ground = /^rgba?\(([^)]+)\)/.exec(getComputedStyle(top).backgroundColor)?.[1]?.split(',') ?? []
      if (/^(IMG|VIDEO)$/.test(top.tagName) || (ground.length > 2 && Number(ground[3] ?? 1) > 0.9)) return true
    }
    return false
  }
  const range = document.createRange()
  let count = 0
  const NAMES = /^(h[1-6]|p|li|a|label|button|td|th|figcaption|summary|option)$/
  const walk = (el: Element, clip: typeof everything, block: Piece, tag: string) => {
    const s = getComputedStyle(el)
    if (s.display === 'none' || Number(s.opacity) < 0.05) return
    const name = el.tagName.toLowerCase()
    if (/^(script|style|noscript|template|iframe|head)$/.test(name)) return
    const box = boxOf(el.getBoundingClientRect())
    const shown = s.visibility === 'visible'
    const seen = inside(box, clip)
    const big = seen.w > 3 && seen.h > 3
    if (s.position === 'fixed') clip = everything
    else if (name !== 'body' && name !== 'html' && /hidden|clip|auto|scroll/.test(s.overflowX + s.overflowY)) clip = seen
    const role = el.getAttribute('role') ?? ''
    const label = clean(el.getAttribute('aria-label') || el.getAttribute('title'))
    if (/^(input|textarea|select)$/.test(name) || (el as HTMLElement).isContentEditable && !(el.parentElement as HTMLElement | null)?.isContentEditable) {
      const f = el as HTMLInputElement
      if (shown && big && f.type !== 'hidden' && !covered(el, seen)) {
        const press = /^(submit|button|image|reset)$/.test(f.type)
        const text = f.type === 'password' ? '' : clean(name === 'select' ? (el as HTMLSelectElement).selectedOptions[0]?.text : f.value ?? el.textContent) || clean(f.placeholder) || label || clean(f.labels?.[0]?.textContent) || f.name || ''
        pieces.push({ tag: press ? 'button' : 'input', box: seen, text, size: parseFloat(s.fontSize), words: [] })
      }
      return
    }
    if (/^(img|svg|video|canvas|picture)$/.test(name)) {
      if (name !== 'picture') {
        if (shown && seen.w > 20 && seen.h > 20 && !covered(el, seen)) pieces.push({ tag: 'img', box: seen, text: clean((el as HTMLImageElement).alt) || label || clean(el.querySelector('title')?.textContent), size: 0, words: [] })
        return
      }
    }
    // A link that is drawn like a button is as big as its shape, not as its words.
    const pill = name === 'a' && s.display !== 'inline' && big && seen.h < 90 && (parseFloat(s.borderTopWidth) > 0 || !/^rgba\(.*, 0\)$|^transparent$/.test(s.backgroundColor))
    const press = pill || name === 'button' || /^(button|tab|menuitem)$/.test(role)
    if (NAMES.test(name)) tag = name === 'a' && /^h\d$/.test(tag) ? tag : name
    if (press && !pill) tag = 'button'
    if (press || !/^(inline|contents)$/.test(s.display)) {
      block = { tag, box: press && big && shown && !covered(el, seen) ? seen : null, text: press ? clean((el as HTMLElement).innerText) || label : '', size: parseFloat(s.fontSize), words: [] }
      pieces.push(block)
    }
    const root = (el as HTMLElement).shadowRoot
    const kids = root ? root.childNodes : name === 'slot' && (el as HTMLSlotElement).assignedNodes().length ? (el as HTMLSlotElement).assignedNodes() : el.childNodes
    for (const kid of kids) {
      if (kid instanceof Element) walk(kid, clip, block, tag)
      else if (kid.nodeType === 3 && shown && count < 9000) {
        for (const m of (kid.nodeValue ?? '').matchAll(/\S+/g)) {
          range.setStart(kid, m.index)
          range.setEnd(kid, m.index + m[0].length)
          const all = boxOf(range.getBoundingClientRect())
          const r = inside(all, clip)
          // Half hidden words at the edge of a sliding row are left out.
          if (r.w < 2 || r.h < 4 || r.w < all.w * 0.7 || r.h < all.h * 0.5) continue
          if (covered(el, r)) continue
          count++
          block.words.push({ t: m[0], ...r })
          if (block.words.length === 1) (block.size = parseFloat(s.fontSize)), /^(span|div)$/.test(block.tag) && NAMES.test(tag) && (block.tag = tag)
        }
      }
    }
  }
  walk(document.body, everything, { tag: 'p', box: null, text: '', size: 0, words: [] }, 'p')
  return {
    title: clean(document.title), url: location.href,
    height: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
    pieces: pieces.filter(p => p.box || p.words.length),
  }
}

const union = (all: Box[]): Box => {
  const x = Math.min(...all.map(b => b.x)), y = Math.min(...all.map(b => b.y))
  return { x, y, w: Math.max(...all.map(b => b.x + b.w)) - x, h: Math.max(...all.map(b => b.y + b.h)) - y }
}
const within = (a: Box, b: Box) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1
const letters = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '')

/** Words that stand next to each other on one height are one line. */
export function lines(words: Word[]): Word[][] {
  const out: Word[][] = []
  for (const w of words) {
    const line = out.at(-1)
    const last = line?.at(-1)
    if (line && last && Math.abs(w.y + w.h / 2 - (last.y + last.h / 2)) < Math.min(w.h, last.h) * 0.5 && w.x >= last.x) line.push(w)
    else out.push([w])
  }
  return out
}

/** Where a phrase stands, or null. A thing that says exactly this comes first, then the biggest letters, then the upper one. */
export function whereIs(read: PageRead, phrase: string): Box | null {
  const want = letters(phrase)
  if (!want) return null
  const first = (hits: (Box & { size: number })[]): Box | null => {
    const best = hits.sort((a, b) => b.size - a.size || a.y - b.y)[0]
    return best ? { x: best.x, y: best.y, w: best.w, h: best.h } : null
  }
  const says = (p: Piece) => letters(p.words.length ? p.words.map(w => w.t).join('') : p.text)
  const exact = read.pieces.filter(p => says(p) === want || (p.box && letters(p.text) === want))
  if (exact.length) {
    const all = exact.map(p => ({ ...(p.box ?? union(p.words)), size: p.size, whole: !!p.box }))
    // The words inside a button are not another place: the button counts.
    for (const b of all.filter(b => b.whole)) for (const a of all) if (a !== b && !a.whole && within(a, b)) (b.size = Math.max(b.size, a.size)), (a.size = -1)
    return first(all)
  }
  const hits: (Box & { size: number })[] = []
  // Pieces follow each other, so a phrase may also run from one into the next (name in one box, price in another).
  const all = read.pieces.flatMap(p => p.words.map(w => ({ w, l: letters(w.t), size: p.size })))
  for (let k = 0; k < all.length; k++) {
    let got = ''
    for (let j = k; all[k]!.l && j < all.length; j++) {
      got += all[j]!.l
      if (got.startsWith(want)) hits.push({ ...union(all.slice(k, j + 1).map(a => a.w)), size: all[k]!.size })
      if (got.startsWith(want) || !want.startsWith(got)) break
    }
  }
  return first(hits)
}

/**
 * The places of everything in one picture. Tags: h1 to h6, p, li, a, button, input, img are whole things, "line" is one
 * line of a longer text, and "show" is a phrase the camera was asked to find.
 */
export function toSpots(read: PageRead, show: string[], top: number, height: number): Spot[] {
  const out: Spot[] = []
  const round = (n: number) => Math.round(n * 10) / 10
  const add = (tag: string, text: string, b: Box) => {
    const y = b.y - top
    if (y + b.h <= 2 || y >= height - 2 || b.w < 2) return
    if (out.some(s => s.tag === tag && s.text === text && Math.abs(s.x - b.x) < 2 && Math.abs(s.y - y) < 2)) return
    out.push({ text, x: round(b.x), y: round(y), w: round(b.w), h: round(b.h), tag })
  }
  for (const phrase of show) {
    const at = whereIs(read, phrase)
    if (at) add('show', phrase, at)
  }
  for (const p of read.pieces) {
    if (p.box) add(p.tag, p.text.slice(0, 200), p.box)
    if (!p.words.length) continue
    const rows = lines(p.words)
    const say = (row: Word[]) => row.map(w => w.t).join(' ')
    // A button already has its box and its words.
    const text = p.words.map(w => w.t).join(' ')
    const at = union(p.words)
    if (!p.box && !read.pieces.some(b => b.box && b.tag !== 'img' && letters(b.text) === letters(text) && within(at, b.box))) add(p.tag, text.slice(0, 400), at)
    if (rows.length > 1) for (const row of rows) add('line', say(row), union(row))
  }
  return out
}

/** In-page: says no to cookies in the most private way, closes pop-ups, hides chat bubbles. Returns what it did. */
export function tidyPage(): string[] {
  const did: string[] = []
  const all: Element[] = []
  const collect = (root: Document | ShadowRoot | Element) => {
    for (const el of root.querySelectorAll('*')) {
      all.push(el)
      if ((el as HTMLElement).shadowRoot) collect((el as HTMLElement).shadowRoot!)
    }
  }
  collect(document)
  const up = (el: Element): Element | null => el.parentElement ?? ((el.getRootNode() as ShadowRoot).host ?? null)
  const text = (el: Element) => ((el as HTMLElement).innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim()
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect()
    return r.width > 4 && r.height > 4 && (el as HTMLElement).checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false
  }
  const hide = (el: Element) => (el as HTMLElement).style.setProperty('display', 'none', 'important')
  const NO = /^(reject|decline|deny|refuse|disagree|no,? thanks?|ablehnen|refuser|rechazar|rifiuta|weigeren)\b|^(reject|decline|refuse|deny) (all|optional|non)|(only|use|accept|allow) (strictly )?(necessary|essential|required)|(necessary|essential|required)( cookies)? only|without accepting|do not (accept|consent)|^i do not/i
  const ABOUT = /cookie|consent|gdpr|personal data|your privacy|tracking technolog/i
  const buttons = all.filter(el => /^(BUTTON|A)$/.test(el.tagName) || el.getAttribute('role') === 'button' || (el as HTMLInputElement).type === 'button' || (el as HTMLInputElement).type === 'submit')
  for (const b of buttons) {
    const say = text(b) || (b as HTMLInputElement).value || b.getAttribute('aria-label') || ''
    if (say.length > 60 || !NO.test(say) || !visible(b)) continue
    let box: Element | null = b
    for (let k = 0; box && k < 9 && !ABOUT.test(text(box)); k++) box = up(box)
    if (!box || box === document.body || box === document.documentElement || text(box).length > 6000) continue
    ;(b as HTMLElement).click()
    did.push(`pressed "${say}"`)
    return did
  }
  // No way to say no: the banner is only hidden, nothing is accepted.
  for (const el of all) {
    const s = getComputedStyle(el)
    const loose = s.position === 'fixed' || s.position === 'sticky' || el.getAttribute('role') === 'dialog' || el.tagName === 'DIALOG'
    if (!loose || !visible(el)) continue
    const r = el.getBoundingClientRect()
    const says = text(el)
    const frame = el.tagName === 'IFRAME' ? el : el.querySelector('iframe')
    const about = `${el.id} ${el.getAttribute('class') ?? ''} ${el.getAttribute('aria-label') ?? ''} ${frame?.id ?? ''} ${frame?.getAttribute('src') ?? ''} ${frame?.getAttribute('title') ?? ''}`
    if ((ABOUT.test(says) && /accept|agree|allow|got it|ok\b|settings|preferences/i.test(says) && says.length < 4000) || (frame && /consent|cookie|privacy|sp_message/i.test(about))) {
      hide(el)
      did.push('hid a cookie banner')
    } else if (/intercom|drift|crisp|tawk|tidio|zendesk|zopim|hubspot-messages|livechat|freshchat|gorgias|chat-?(widget|bubble|launcher|button)|launcher/i.test(about) || (s.position === 'fixed' && r.width < 110 && r.height < 110 && r.top > innerHeight * 0.6 && (r.left > innerWidth * 0.6 || r.right < innerWidth * 0.4))) {
      hide(el)
      did.push('hid a chat bubble')
    } else if (el.getAttribute('role') === 'dialog' || el.tagName === 'DIALOG' || el.getAttribute('aria-modal') === 'true') {
      const x = [...el.querySelectorAll('button,[role=button]')].find(b => /^(close|dismiss|not now|maybe later|no,? thanks?|×|✕|x)\b/i.test(b.getAttribute('aria-label') || text(b)))
      if (x) {
        ;(x as HTMLElement).click()
        did.push('closed a pop-up')
      }
    }
  }
  if (did.length) for (const el of [document.documentElement, document.body]) if (getComputedStyle(el).overflowY === 'hidden') el.style.setProperty('overflow', 'auto', 'important')
  return did
}

/** In-page: bars that stick to the lower edge would stand in the middle of a tall picture. Hides them, or brings them back. */
export function lowerBars(show: boolean): void {
  if (show) {
    for (const el of document.querySelectorAll<HTMLElement>('[data-yap-hidden]')) {
      el.style.removeProperty('visibility')
      el.removeAttribute('data-yap-hidden')
    }
    return
  }
  for (const el of document.querySelectorAll<HTMLElement>('body *')) {
    const s = getComputedStyle(el)
    if (s.position !== 'fixed' && s.position !== 'sticky') continue
    const r = el.getBoundingClientRect()
    if (r.height > 0 && r.height < innerHeight * 0.45 && r.top > innerHeight * 0.5 && (s.position === 'fixed' || Math.abs(r.bottom - innerHeight) < 2)) {
      el.style.setProperty('visibility', 'hidden', 'important')
      el.setAttribute('data-yap-hidden', '')
    }
  }
}

/** In-page: below Google's search field there are sometimes news. Only the search itself is wanted. */
export function hideNews(): void {
  const field = document.querySelector('textarea[name=q],input[name=q]')
  const below = (field?.closest('form') ?? field)?.getBoundingClientRect().bottom ?? 300
  const go = (el: Element) => {
    for (const kid of el.children) {
      const r = kid.getBoundingClientRect()
      if (r.top < below - 4 || !r.height) go(kid)
      else if ([...kid.querySelectorAll('img,video,[style*="background-image"]')].some(i => i.getBoundingClientRect().width > 100)) (kid as HTMLElement).style.setProperty('display', 'none', 'important')
    }
  }
  if (field?.getBoundingClientRect().height) go(document.body)
}

/** In-page: goes down the page once, so that pictures load and texts fade in, then waits for fonts and pictures. */
export async function wakePage(deep: number): Promise<void> {
  const nap = (ms: number) => new Promise(r => setTimeout(r, ms))
  const max = Math.min(deep, document.documentElement.scrollHeight - innerHeight)
  for (let y = 0; y < max; y += 600) {
    scrollTo({ top: y, behavior: 'instant' })
    await nap(110)
  }
  scrollTo({ top: 0, behavior: 'instant' })
  const pictures = [...document.images].filter(i => i.getBoundingClientRect().top < deep + 800 && !i.complete).map(i => i.decode().catch(() => {}))
  await Promise.race([Promise.all([document.fonts.ready, ...pictures]), nap(3000)])
  await nap(150)
}

export type Found = Box & { tag: string; off: boolean }

/** In-page: finds the field to type into, or the thing to press, brings it into the window and says where it is there. */
export async function findThing(kind: 'field' | 'press', words: string): Promise<Found | null> {
  const all: Element[] = []
  const collect = (root: Document | ShadowRoot) => {
    for (const el of root.querySelectorAll('*')) {
      all.push(el)
      if ((el as HTMLElement).shadowRoot) collect((el as HTMLElement).shadowRoot!)
    }
  }
  collect(document)
  const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const want = norm(words)
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect()
    return r.width > 7 && r.height > 7 && r.right > 0 && r.left < innerWidth && (el as HTMLElement).checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false
  }
  const rate: [Element, number][] = []
  for (const el of all) {
    const f = el as HTMLInputElement
    let score = -1
    if (kind === 'field') {
      const typed = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|url|email|tel|number|)$/.test(f.type)) || f.getAttribute('contenteditable') === 'true'
      if (!typed || f.disabled || f.readOnly || !visible(el)) continue
      const r = el.getBoundingClientRect()
      score = Math.min(4, (r.width * Math.min(r.height, 90)) / 9000)
      if (el.closest('header,nav,footer,[role=navigation],[role=banner]')) score -= 5
      if (r.top + scrollY > 2400) score -= 3
      if (want) {
        const names = norm([f.placeholder, f.getAttribute('aria-label'), f.name, f.id, ...[...(f.labels ?? [])].map(l => l.textContent)].join(' '))
        const near = norm((el.closest('label,fieldset,form') ?? el.parentElement)?.textContent).slice(0, 400)
        if (names.includes(want)) score += 20
        else if (near.includes(want)) score += 10
        else score += want.split(' ').filter(w => w.length > 2 && names.includes(w)).length * 2
      }
      score += 10
    } else {
      const press = /^(BUTTON|A|SUMMARY|LABEL|OPTION)$/.test(el.tagName) || /^(button|link|tab|option|menuitem|radio|checkbox|switch)$/.test(el.getAttribute('role') ?? '') || /^(submit|button)$/.test(f.type)
      if (!press || !visible(el)) continue
      const says = [norm((el as HTMLElement).innerText), norm(el.getAttribute('aria-label')), norm(f.value)].filter(Boolean)
      for (const s of says) score = Math.max(score, s === want ? 10 : s.startsWith(want) ? 7 - Math.min(3, (s.length - want.length) / 30) : s.length < 160 && ` ${s} `.includes(` ${want} `) ? 4 - Math.min(3, (s.length - want.length) / 40) : -1)
      // The planner guessed the words without seeing the page: "Generate names" is the button that says "Generate".
      if (score < 0 && !el.closest('header,nav,footer')) for (const s of says) if (s.length > 3 && ` ${want} `.includes(` ${s} `)) score = 2
      if (score < 0) continue
      if (/^(BUTTON|INPUT)$/.test(el.tagName) || el.getAttribute('role') === 'button') score += 1
      if (el.closest('header,nav,footer')) score -= 0.5
    }
    if (score > 0) rate.push([el, score])
  }
  const best = rate.sort((a, b) => b[1] - a[1])[0]?.[0] as HTMLInputElement | undefined
  if (!best) return null
  best.scrollIntoView({ block: 'center', behavior: 'instant' })
  if (best.tagName === 'A') best.removeAttribute('target')
  await new Promise(r => setTimeout(r, 200))
  const r = best.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height, tag: best.tagName.toLowerCase(), off: best.disabled === true || best.getAttribute('aria-disabled') === 'true' }
}

/** In-page: what stands in the field that has the cursor now. */
export function typedText(): string | null {
  let el = document.activeElement as HTMLInputElement | null
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement as HTMLInputElement
  if (!el || el === (document.body as HTMLElement)) return null
  return el.value ?? el.textContent
}

/** In-page: a short mark that changes when something a person can see changes. `busy` means the page says it is still working. */
export function pageMark(): { mark: string; busy: boolean } {
  const text = document.body.innerText
  let sum = 0
  for (let k = 0; k < text.length; k++) sum = (sum * 31 + text.charCodeAt(k)) | 0
  const open = document.querySelectorAll('[aria-expanded=true],[aria-selected=true],[aria-checked=true],[aria-pressed=true],details[open],dialog[open],input:checked').length
  const waiting = [...document.querySelectorAll('[aria-busy=true],[role=progressbar],[class*=skeleton i],[class*=spinner i],[class*=shimmer i]')].some(e => {
    const r = e.getBoundingClientRect()
    return r.width > 8 && r.height > 8 && r.top < innerHeight * 2 && (e as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true })
  })
  return { mark: `${location.href}|${text.length}|${sum}|${open}|${document.images.length}`, busy: waiting || /\b(generating|loading|searching|thinking|please wait|working on it)\b[^\n]{0,24}(…|\.\.\.)/i.test(text) }
}

/** In-page: what is needed to notice robot checks, sign-ins, paywalls and error pages. */
export function pageFacts() {
  const seen = (el: Element, w: number, h: number) => {
    const r = el.getBoundingClientRect()
    return r.width >= w && r.height >= h && (el as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true })
  }
  const text = document.body?.innerText ?? ''
  return {
    url: location.href, title: document.title, text: text.slice(0, 4000), length: text.length,
    robot: [...document.querySelectorAll('iframe')].some(f => /challenges\.cloudflare|hcaptcha\.com.*challenge|recaptcha\/api2\/bframe|captcha-delivery|arkoselabs/.test(f.src) && seen(f, 200, 60)),
    password: [...document.querySelectorAll('input[type=password]')].some(f => seen(f, 40, 10)),
  }
}
export type PageFacts = ReturnType<typeof pageFacts>

/** Why a page can't be used, in plain words, or null when it is fine. */
export function wall(f: PageFacts, status: number): string | null {
  const start = `${f.title}\n${f.text}`
  const short = f.length < 1800
  if (f.robot || /\/sorry\/|\/captcha/i.test(f.url) || (short && /are you (a )?(human|robot)|you(’|'| a)re (not a robot|human)|unusual traffic|checking (your browser|if the site)|just a moment|press (&|and) hold|pardon our interruption|captcha|attention required|javascript and cookies to continue|security (check|verification)|bot (detection|protection)/i.test(start))) return 'the page asks for a robot check'
  if (status >= 400) return status === 401 || status === 402 ? 'the page is only for members' : status === 403 || status === 429 ? 'the website does not let us in' : `the page answered with an error (${status})`
  if (short && /access denied|request blocked|request could not be satisfied|not available in your (country|region)/i.test(start)) return 'the website does not let us in'
  if (/^https?:\/\/(accounts|login|auth|signin|id)\.|\/(log-?in|sign-?in|sign-?up|register|auth)(\/|\?|$)/i.test(f.url) || (f.password && short)) return 'the page asks for a sign-in'
  if (/subscribe to (continue|keep|read|unlock)|to continue reading|already a subscriber\?|register to (continue|read)/i.test(start) && f.length < 6000) return 'the page is behind a paywall'
  if (short && /page not found|\b404\b|this page (isn.t|is not) available|this site can.t be reached/i.test(start)) return 'the page does not exist'
  if (short && /^(error|forbidden|bad gateway|service unavailable|internal server error|40[0-9]|50[0-9])\b/i.test(f.title.trim())) return 'the page answered with an error'
  if (!f.text.trim()) return 'the page stayed empty'
  return null
}
