// A small driver for the Chrome that HyperFrames keeps on this computer. It sees pages like a phone does, very sharp.
// Always a fresh, empty profile: no sign-ins, no history. Chrome talks to us through a pipe instead of a port, so
// nothing else on the computer can reach it, and it ends by itself when the studio dies.
import { spawn } from 'node:child_process'
import { lookup } from 'node:dns/promises'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { run } from '../../exec.ts'
import { ADULT_SITE } from '../guard-words.ts'

export const VIEW = { w: 430, h: 860, scale: 3 }
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'

/** Something that can't be shown, in plain words for the person. */
export class NotThere extends Error {}

export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

// Which addresses may be opened

/** Addresses of this computer or the home network. */
export function privateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (isIP(h) === 6) return /^(::1?$|f[cd]|fe[89ab])/.test(h) || (h.startsWith('::ffff:') && (isIP(h.slice(7)) !== 4 || privateHost(h.slice(7))))
  if (isIP(h) === 4) {
    const [a, b] = h.split('.').map(Number) as [number, number]
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b < 128)
  }
  return !h.includes('.') || /(^|\.)(localhost|local|lan|internal|intranet|home|home\.arpa|corp|test)$/.test(h)
}

/** The address, when it is a public website. Everything else is refused. */
export function publicUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[\w.-]+:\d+(\/|$)/.test(raw) ? raw : `https://${raw}`)
  } catch {
    throw new NotThere(`"${raw.slice(0, 80)}" is not a web address`)
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || privateHost(url.hostname)) throw new NotThere('this address is not a public website, so it was not opened')
  if (ADULT_SITE.test(url.hostname)) throw new NotThere('this website is for adults, so it was not opened')
  return url
}

export const googleResults = (address: string): boolean => /^(https?:\/\/)?([\w-]+\.)*google\.[a-z.]{2,6}\/(search|url|sorry)\b/i.test(address)

/** The same, and also looks up where the name leads to. */
export async function safeUrl(raw: string): Promise<URL> {
  const url = publicUrl(raw)
  const found = await lookup(url.hostname, { all: true }).catch(() => [])
  if (!found.length) throw new NotThere(`${url.hostname} was not found on the internet`)
  if (found.some(a => privateHost(a.address))) throw new NotThere('this address leads into a private network, so it was not opened')
  return url
}

const BLOCKED = ['localhost', '*.localhost', '*.local', '*.lan', '*.internal', '*.home.arpa', '0.*', '10.*', '127.*', '169.254.*', '192.168.*', ...Array.from({ length: 16 }, (_, k) => `172.${16 + k}.*`), '[::1]', '[::]', '[::ffff:*', '[fc*', '[fd*', '[fe8*']

// Starting it

let known: string | null = null
async function findChrome(signal?: AbortSignal): Promise<string> {
  if (known && existsSync(known)) return known
  const { stdout } = await run('hyperframes', ['browser', 'path'], { timeoutMs: 20_000, signal })
  const path = stdout.split('\n').map(l => l.trim()).find(l => l.startsWith('/') && existsSync(l))
  if (!path) throw new Error('Chrome is missing. "hyperframes browser ensure" gets it.')
  return (known = path)
}

type Answer = { id?: number; sessionId?: string; method?: string; params?: Record<string, any>; result?: any; error?: { message: string } }
type Listener = (method: string, params: Record<string, any>) => void

export interface Chrome {
  /** An empty tab that shares nothing with the other tabs. */
  tab: () => Promise<Tab>
  close: () => Promise<void>
}

/** Opens Chrome without a window. It is closed by close(), by the signal, and when this program ends. */
export async function openChrome(signal?: AbortSignal): Promise<Chrome> {
  const bin = await findChrome(signal)
  signal?.throwIfAborted()
  const profile = mkdtempSync(join(tmpdir(), 'yapperboard-chrome-'))
  const child = spawn(
    bin,
    ['--headless', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--hide-scrollbars', '--mute-audio', '--lang=en-US', '--no-first-run', '--disable-extensions', '--disable-sync', '--disable-background-networking',
      `--host-resolver-rules=${BLOCKED.map(h => `MAP ${h} ~NOTFOUND`).join(',')}`, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), 'about:blank'],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  )
  const to = child.stdio[3] as Writable
  const from = child.stdio[4] as Readable
  const waiting = new Map<number, { yes: (r: any) => void; no: (e: Error) => void; session?: string }>()
  const listeners = new Map<string, Listener>()
  let over: Error | null = null
  let n = 0

  const close = (why = new Error('Chrome was closed')) => {
    if (over) return
    over = why
    signal?.removeEventListener('abort', onAbort)
    process.removeListener('exit', kill)
    kill()
    for (const w of waiting.values()) w.no(why)
    waiting.clear()
  }
  const kill = () => {
    child.kill('SIGKILL')
    tidy()
  }
  const tidy = () => {
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 3 })
    } catch {}
  }
  const onAbort = () => close(new Error('was cancelled'))
  signal?.addEventListener('abort', onAbort, { once: true })
  process.once('exit', kill)
  child.on('error', e => close(new Error(`Chrome couldn't start: ${e.message}`)))
  child.on('exit', () => {
    close(new Error('Chrome stopped'))
    // Its helpers still write for a moment after it was told to stop.
    setTimeout(tidy, 300)
  })
  to.on('error', () => {})
  from.on('error', () => {})

  let rest: Buffer[] = []
  from.on('data', (d: Buffer) => {
    for (let k = d.indexOf(0); k >= 0; k = d.indexOf(0)) {
      const m = JSON.parse(Buffer.concat([...rest, d.subarray(0, k)]).toString()) as Answer
      rest = []
      d = d.subarray(k + 1)
      if (m.id) {
        const w = waiting.get(m.id)
        waiting.delete(m.id)
        if (m.error) w?.no(new Error(m.error.message))
        else w?.yes(m.result)
      } else if (m.sessionId && m.method) listeners.get(m.sessionId)?.(m.method, m.params ?? {})
    }
    if (d.length) rest.push(d)
  })
  const send = (method: string, params: object = {}, session?: string) =>
    new Promise<any>((yes, no) => {
      if (over) return no(over)
      waiting.set(++n, { yes, no, session })
      to.write(`${JSON.stringify({ id: n, method, params, sessionId: session })}\0`)
    })

  return {
    close: async () => {
      close()
      await sleep(400)
    },
    async tab() {
      const { browserContextId } = await send('Target.createBrowserContext')
      await send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId })
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId })
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
      const tab = new Tab(
        (m, p) => send(m, p, sessionId),
        () => {
          listeners.delete(sessionId)
          for (const [id, w] of waiting) if (w.session === sessionId) (waiting.delete(id), w.no(new Error('the tab was closed')))
          if (!over) send('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
        },
      )
      listeners.set(sessionId, (m, p) => tab.heard(m, p))
      await tab.start()
      return tab
    },
  }
}

// One tab

export class Tab {
  /** What the website answered: 200 is fine, 404 is not. */
  status = 0
  /** Set when a page came from inside the home network after all. */
  private inside = false
  private loading = new Map<string, number>()
  private lastTraffic = 0
  private loaded = false
  private send: (method: string, params?: object) => Promise<any>
  close: () => void

  constructor(send: (method: string, params?: object) => Promise<any>, close: () => void) {
    this.send = send
    this.close = close
  }

  async start(): Promise<void> {
    await Promise.all([this.send('Page.enable'), this.send('Runtime.enable'), this.send('Network.enable')])
    await this.send('Emulation.setDeviceMetricsOverride', { width: VIEW.w, height: VIEW.h, deviceScaleFactor: VIEW.scale, mobile: true })
    await this.send('Emulation.setUserAgentOverride', { userAgent: PHONE, acceptLanguage: 'en-US,en', platform: 'iPhone' })
    // Pages that respect this skip their entrance animations, so nothing is half faded in.
    await this.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: 'light' }] })
    // Links that want a new window open here instead.
    await this.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.open = u => { if (u) location.href = u; return null }` })
  }

  heard(method: string, p: Record<string, any>): void {
    if (method === 'Network.requestWillBeSent' && !/^(EventSource|WebSocket|Ping|Media)$/.test(p.type)) this.loading.set(p.requestId, (this.lastTraffic = Date.now()))
    else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
      if (this.loading.delete(p.requestId)) this.lastTraffic = Date.now()
    } else if (method === 'Network.responseReceived' && p.type === 'Document' && (!this.frame || p.frameId === this.frame)) {
      this.status = p.response.status
      if (p.response.remoteIPAddress && privateHost(p.response.remoteIPAddress)) this.inside = true
    } else if (method === 'Page.frameNavigated' && !p.frame.parentId) this.frame = p.frame.id
    else if (method === 'Page.loadEventFired') this.loaded = true
    else if (method === 'Page.javascriptDialogOpening') this.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {})
  }
  private frame = ''

  /** Runs a function inside the page. It can't use anything from outside itself. */
  async js<A extends unknown[], R>(fn: (...args: A) => R | Promise<R>, ...args: A): Promise<R> {
    const expression = `(${fn.toString()})(...${JSON.stringify(args)})`
    for (let k = 0; ; k++) {
      try {
        const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true })
        if (r.exceptionDetails) throw new Error(`in the page: ${String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 300)}`)
        return r.result.value as R
      } catch (e) {
        // The page moved on to another address in the middle of the question.
        if (k > 2 || !/context|navigated/i.test((e as Error).message)) throw e
        await sleep(400)
      }
    }
  }

  async go(address: string): Promise<void> {
    // Google answers strangers with a robot check there, so its result pages are never opened.
    if (googleResults(address)) throw new NotThere("Google's result pages can't be shown")
    const url = await safeUrl(address)
    this.loaded = false
    this.status = 0
    this.loading.clear()
    const r = await this.send('Page.navigate', { url: url.href })
    this.frame = r.frameId
    if (r.errorText) throw new NotThere(`${url.hostname} did not open (${String(r.errorText).replace(/^net::ERR_/, '').toLowerCase().replaceAll('_', ' ')})`)
    // Some pages never finish loading. After 12 seconds we take what is there.
    for (const end = Date.now() + 12_000; !this.loaded && Date.now() < end; ) await sleep(80)
    await this.calm(500, 5000)
    await this.check()
  }

  /** Refuses pages that came from the home network, also after a redirect. */
  async check(): Promise<void> {
    const here = await this.js(() => location.href)
    if (this.inside) throw new NotThere('this address leads into a private network, so it was not opened')
    if (!/^(about:|chrome-error:)/.test(here)) publicUrl(here)
  }

  /** True when nothing was downloaded for this long. Requests that hang for more than 12 seconds don't count. */
  quiet(ms: number): boolean {
    const now = Date.now()
    for (const [id, since] of this.loading) if (now - since > 12_000) this.loading.delete(id)
    return !this.loading.size && now - this.lastTraffic > ms
  }

  async calm(ms: number, most: number): Promise<void> {
    for (const end = Date.now() + most; !this.quiet(ms) && Date.now() < end; ) await sleep(80)
  }

  /** A real click, in dots of the window. */
  async click(x: number, y: number, times = 1): Promise<void> {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    for (let k = 1; k <= times; k++)
      for (const type of ['mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: k })
    // The mouse goes away again, or the next thing that appears there looks touched.
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 })
  }

  /** Letter by letter, like a person. */
  async type(text: string, pause = 40): Promise<void> {
    for (const ch of text) {
      if (/^[ -~]$/.test(ch)) {
        const windowsVirtualKeyCode = /[a-z0-9 ]/i.test(ch) ? ch.toUpperCase().charCodeAt(0) : 0
        await this.send('Input.dispatchKeyEvent', { type: 'keyDown', text: ch, key: ch, windowsVirtualKeyCode })
        await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch, windowsVirtualKeyCode })
      } else await this.send('Input.insertText', { text: ch })
      await sleep(pause)
    }
  }

  /** A sharp picture of the page from `top` on, taller than the window when needed. */
  async shot(file: string, top: number, height: number): Promise<void> {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: top, width: VIEW.w, height, scale: 1 }, captureBeyondViewport: true })
    writeFileSync(file, Buffer.from(data, 'base64'))
  }
}
