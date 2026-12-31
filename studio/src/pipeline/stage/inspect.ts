// The film checks itself: it is played without being drawn and says where nothing happens, which words lie on each other and where
// the finger misses, so that the Claude who directs it knows exactly what to fix. Also hands over when something can be heard.
// The film is code Claude wrote from somebody's words. It runs in an empty Chrome page that may load nothing and can't go anywhere.
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, sep } from 'node:path'
import { KIT_DIR } from '../../config.ts'
import { ffmpeg } from '../../exec.ts'
import { openChrome, type Chrome } from '../real/chrome.ts'
import type { Clip } from './film.ts'

export interface FilmReport {
  /** What stops the film from running, with the line it happens in. Then the rest is empty. */
  error: string | null
  cues: { at: number; what: string; level?: number }[]
  /** Where nothing lands and nothing travels, in seconds. */
  quiet: { from: number; to: number }[]
  /** When a quarter of the picture, from the upper edge to the lower one, has nothing in it. */
  hollow: { from: number; to: number; where: string }[]
  /** What a viewer would see go wrong, one sentence each, in the order of the film. */
  faults: string[]
  /** The clips it plays: the renderer has to know them before it starts. */
  clips: Clip[]
}

const LONGEST = 45_000
const MOST = 24
const NAME = 'film.html'

/** Nothing from outside, no forms, no pages that lead away. Of all scripts on the page only the one that starts the film may run. */
const policy = (starter: string) => `default-src 'none'; script-src 'sha256-${createHash('sha256').update(starter).digest('base64')}' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'`

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.gif': 'image/gif', '.avif': 'image/avif', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2' }

/** The file, when it is there and really lies in that folder of the film. */
function lies(root: string, folder: string, name: string): string | null {
  const file = join(root, name)
  return existsSync(file) && existsSync(join(root, folder)) && realpathSync(file).startsWith(realpathSync(join(root, folder)) + sep) ? file : null
}

/** The same as text the page can use. */
function inline(root: string, folder: string, name: string): string | null {
  const type = TYPES[extname(name).toLowerCase()]
  const file = type && lies(root, folder, name)
  return file && statSync(file).size < 16_000_000 ? `data:${type};base64,${readFileSync(file).toString('base64')}` : null
}

const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])

interface Work {
  code: { name: string; js: string }[]
  html: string
  seconds: number
}
interface Slip { message: string; name: string; line: number; stack: string; at?: number }
interface Played { slip: Slip | null; cues: unknown; clips: unknown; pictures: string[] }
interface Seen { quiet: { from: number; to: number }[]; hollow: { from: number; to: number; where: string }[]; faults: string[] }

/** In-page, inside the locked frame: runs the film and answers questions about it. Stands alone. */
function inside(): void {
  const w = window as any
  // The one way out that no policy closes.
  for (const name of Object.getOwnPropertyNames(w)) if (/^(webkit)?RTC|^WebTransport|^WebSocket/.test(name)) Object.defineProperty(w, name, { value: undefined, writable: false, configurable: false })
  let running = ''
  let slip: Slip | null = null
  const note = (e: any, name: string, line = 0, at?: number) => (slip ??= { message: String(e?.message ?? e), name, line, stack: String(e?.stack ?? ''), at })
  addEventListener('error', e => note(e.error ?? e.message, running, e.lineno))
  const jobs: Record<string, (x: any) => Promise<unknown>> = {
    async play({ code, html, seconds }: Work): Promise<Played> {
      w.__timelines = {}
      await Promise.all([...document.fonts].map(f => f.load().catch(() => {})))
      document.body.innerHTML = html
      const run = (name: string, js: string) => {
        running = name
        // Called like this, a mistake goes to the listener above, together with its line.
        addEventListener('run', () => (0, eval)(`${js}\n//# sourceURL=${name}`), { once: true })
        dispatchEvent(new Event('run'))
      }
      let stage: any = null
      for (const c of code) {
        if (slip) break
        if (c.name === 'film.html' && w.Board?.stage) {
          const make = w.Board.stage
          w.Board.stage = (...a: unknown[]) => (stage = make(...a))
        }
        run(c.name, c.js)
      }
      const say = (message: string) => note({ message }, '')
      if (!slip && !stage) say('The film builds no stage. It begins with Board.stage(tl, …).')
      if (!slip && !w.Board.cues) say('B.play() is missing. It is always the last thing that is called on the stage.')
      if (!slip && !w.__timelines.film) say('Register the timeline last: window.__timelines["film"] = tl.')
      if (!slip) {
        await Promise.race([Promise.resolve(stage.ready).catch((e: unknown) => note(e, 'film.html')), new Promise(r => setTimeout(r, 2500))])
        // Some mistakes only show when their moment comes.
        for (let t = 0; t <= seconds && !slip; t += 0.25)
          try {
            stage.draw(t)
          } catch (e) {
            note(e, 'film.html', 0, t)
          }
      }
      w.stageToCheck = stage
      const pictures = slip ? [] : [...new Set([...stage.art.querySelectorAll('img')].map((i: any) => i.getAttribute('src') ?? ''))]
      return { slip, cues: slip ? [] : w.Board.cues, clips: slip ? [] : (w.Board.clips ?? []), pictures }
    },
    async check({ js, seconds, pictures }: { js: string; seconds: number; pictures: Record<string, string> }): Promise<Seen> {
      const all: HTMLImageElement[] = [...w.stageToCheck.art.querySelectorAll('img')]
      const ready = new Map<string, HTMLImageElement>()
      await Promise.all(Object.entries(pictures).map(async ([name, data]) => {
        const img = new Image()
        img.src = data
        await img.decode().then(() => ready.set(name, img), () => {})
      }))
      for (const img of all) {
        const is = ready.get(img.getAttribute('src') ?? '')
        if (is) img.src = is.src
      }
      await Promise.all(all.map(img => img.decode().catch(() => {})))
      ;(0, eval)(js)
      return w.BoardCheck.run(w.stageToCheck, seconds)
    },
  }
  addEventListener('message', async e => {
    const { job, x } = e.data
    const answer = await jobs[job]!(x).then(ok => ({ ok }), no => ({ no: String(no?.stack ?? no) }))
    parent.postMessage(answer, '*')
  })
  parent.postMessage('ready', '*')
}

/** In-page: puts the frame into the empty page. Without "same origin" and with the policy of its parent it can reach nothing. */
function lockUp(rules: string, page: string): Promise<unknown> {
  const meta = document.createElement('meta')
  meta.httpEquiv = 'Content-Security-Policy'
  meta.content = rules
  document.head.append(meta)
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.style.cssText = 'position:fixed;left:0;top:0;width:1080px;height:1920px;border:0'
  frame.srcdoc = page
  const loaded = new Promise(done => frame.addEventListener('load', done, { once: true }))
  const ready = new Promise(done => addEventListener('message', done, { once: true }))
  document.body.append(frame)
  return Promise.all([loaded, ready]).then(() => frame.addEventListener('load', () => (frame.title = 'gone')))
}

/** In-page: gives the frame something to do and waits for what it says. */
function ask(job: string, x: unknown): Promise<{ ok?: unknown; no?: string }> {
  const frame = document.querySelector('iframe')!
  return new Promise(done => {
    const left = () => done({ no: 'it leaves its page, and nothing in it may open an address' })
    if (frame.title === 'gone') return left()
    frame.addEventListener('load', left, { once: true })
    addEventListener('message', e => done(e.data), { once: true })
    frame.contentWindow!.postMessage({ job, x }, '*')
  })
}

/** Plays compositions/film.html and measures it. Throws only when it was cancelled or Chrome isn't there. */
export async function inspectFilm(root: string, seconds: number, signal?: AbortSignal): Promise<FilmReport> {
  const nothing = (error: string): FilmReport => ({ error, cues: [], quiet: [], hollow: [], faults: [], clips: [] })
  const film = join(root, 'compositions', NAME)
  if (!existsSync(film)) return nothing(`compositions/${NAME} is not there.`)
  const html = readFileSync(film, 'utf8')
  const index = readFileSync(join(root, 'index.html'), 'utf8')
  const libs = [...index.matchAll(/<script[^>]*\ssrc="lib\/([\w.-]+\.js)"/g)].map(m => m[1]!)
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
  // Empty lines in front, so that the numbers in an error are the lines of the file.
  const js = scripts.map(m => '\n'.repeat(html.slice(0, m.index + m[0].indexOf('>') + 1).split('\n').length - 1) + m[1]!)
  const work: Work = {
    code: [...libs.filter(f => existsSync(join(root, 'lib', f))).map(f => ({ name: f, js: readFileSync(join(root, 'lib', f), 'utf8') })), ...js.map(code => ({ name: NAME, js: code }))],
    html: html.replace(/<\/?template>/g, '').replace(/<script[^>]*>[\s\S]*?<\/script>/g, ''),
    seconds,
  }
  // The same letters as in the video: tags are as wide as their words.
  const style = [...index.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]!).join('\n').replace(/url\(["']?(fonts\/[\w.-]+)["']?\)/g, (_, f: string) => `url("${inline(root, 'fonts', f) ?? 'data:,'}")`)
  const starter = `(${inside.toString()})()`
  const page = `<!doctype html><html><head><meta charset="utf-8"><style>${style}\nhtml { -webkit-text-size-adjust: none; text-size-adjust: none }</style></head><body><script>${starter}</script></body></html>`

  const late = AbortSignal.timeout(LONGEST)
  let chrome: Chrome | null = null
  let doing = 'start'
  try {
    chrome = await openChrome(signal ? AbortSignal.any([signal, late]) : late)
    const tab = await chrome.tab()
    await tab.js(lockUp, policy(starter), page)
    doing = 'play'
    const played = await tab.js(ask, 'play', work)
    const { slip, cues, clips, pictures } = read(played) as Played
    if (slip) return nothing(inWords(slip, html))
    doing = 'check'
    const names = list(pictures).map(String).filter(p => !p.startsWith('data:')).slice(0, 400)
    const shown = list(clips).map(c => c as Clip).filter(c => typeof c?.id === 'string' && typeof c.file === 'string' && [c.at, c.until, c.from].every(Number.isFinite)).map(({ id, file, at, until, from }) => ({ id, file, at, until, from }))
    const gone = [...names.map(p => ({ p, what: 'picture' })), ...shown.map(c => ({ p: c.file, what: 'clip' }))].filter(({ p, what }) => !lies(root, 'assets', p) && !(what === 'picture' && lies(root, 'lib', p))).map(({ p, what }) => `The ${what} "${p.slice(0, 120)}" is not there, so nothing is seen in its place.`)
    const files = Object.fromEntries(names.map(p => [p, inline(root, 'assets', p)]).filter(([, data]) => data))
    const check = readFileSync(join(KIT_DIR, 'lib', 'board-check.js'), 'utf8')
    const seen = read(await tab.js(ask, 'check', { js: check, seconds, pictures: files })) as Seen
    const faults = [...gone, ...seen.faults.map(f => String(f).slice(0, 400))]
    return {
      error: null,
      cues: (list(cues) as FilmReport['cues']).filter(c => Number.isFinite(c?.at) && typeof c.what === 'string').map(c => ({ at: c.at, what: c.what, ...(Number.isFinite(c.level) ? { level: c.level } : {}) })),
      quiet: seen.quiet.map(q => ({ from: Number(q.from), to: Number(q.to) })),
      hollow: seen.hollow.map(h => ({ from: Number(h.from), to: Number(h.to), where: String(h.where).slice(0, 80) })),
      faults: faults.length > MOST ? [...faults.slice(0, MOST), `And ${faults.length - MOST} more.`] : faults,
      clips: shown,
    }
  } catch (err) {
    signal?.throwIfAborted()
    if (doing === 'start') throw late.aborted ? new Error('Chrome took too long to start') : err
    if (late.aborted) return nothing(doing === 'play' ? 'The film never ends: look for a loop that has no end. Loops need a fixed number of turns.' : 'The film is too heavy to be checked: it needs more than 40 seconds. Use fewer things.')
    return nothing(`The film couldn't be checked: ${(err as Error).message.slice(0, 300)}`)
  } finally {
    await chrome?.close()
  }
}

function read(answer: { ok?: unknown; no?: string }): unknown {
  if (answer?.no || !answer?.ok) throw new Error(answer?.no ?? 'it gave no answer')
  return answer.ok
}

/** What went wrong and where, with the line itself: whoever reads this wants to go there. */
function inWords(slip: Slip, html: string): string {
  const rows = html.split('\n')
  const steps = [...slip.stack.matchAll(/film\.html:(\d+)/g)].map(m => Number(m[1]))
  // A helper that complains is not the mistake: that is where it was called.
  const line = steps.find(n => !rows[n - 1]?.includes('throw new Error')) ?? steps[0] ?? (slip.name === NAME ? slip.line : 0)
  const text = rows[line - 1]?.trim()
  const when = slip.at === undefined ? '' : ` It happens ${slip.at.toFixed(2)} seconds into the film.`
  const where = text ? ` Line ${line}: ${text.length > 240 ? `${text.slice(0, 240)}…` : text}` : slip.name && slip.name !== NAME ? ` It is in lib/${slip.name}.` : ''
  const said = slip.message.replace(/^(Uncaught (\w*Error: )?|Failed to execute '\w+' on '\w+': )+/, '')
  return `${said.length > 700 ? `${said.slice(0, 700)}…` : said}${/[.!?]$/.test(said) ? '' : '.'}${when}${where}`
}

// ---------------------------------------------------------------- the finished video

// Ten small grey pictures a second. How much they differ, on average over all dots, in steps of 255. Measured on two videos the
// user judged: in the one that never stands still 2 % of the time is still and 22 % is low, in the boring one 27 % and 49 %.
const LOOK = { w: 90, h: 160, fps: 10, still: 0.48, low: 1.78, long: 0.7 }

/** How much of a video stands still. `still` and `low` are shares of its length, `spans` the stretches in which nothing moves. */
export async function stillness(file: string, signal?: AbortSignal): Promise<{ still: number; low: number; spans: { from: number; to: number }[] }> {
  const dir = mkdtempSync(join(tmpdir(), 'yap-still-'))
  try {
    const raw = join(dir, 'grey')
    await ffmpeg(['-i', file, '-an', '-vf', `fps=${LOOK.fps},scale=${LOOK.w}:${LOOK.h}:flags=area,format=gray`, '-f', 'rawvideo', raw], { signal, timeoutMs: 120_000 })
    const all = readFileSync(raw)
    const size = LOOK.w * LOOK.h
    const change: number[] = []
    for (let at = size; at + size <= all.length; at += size) {
      let sum = 0
      for (let i = at; i < at + size; i++) sum += Math.abs(all[i]! - all[i - size]!)
      change.push(sum / size)
    }
    const share = (most: number) => (change.length ? change.filter(c => c < most).length / change.length : 0)
    const spans: { from: number; to: number }[] = []
    for (let k = 0; k < change.length; k++) {
      let e = k
      while (e < change.length && change[e]! < LOOK.still) e++
      // Between picture k and picture e nothing moved.
      if ((e - k) / LOOK.fps > LOOK.long) spans.push({ from: k / LOOK.fps, to: e / LOOK.fps })
      k = e
    }
    return { still: share(LOOK.still), low: share(LOOK.low), spans }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
