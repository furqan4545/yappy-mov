// The line between a phone and the Mac it belongs to.
//
// The Mac opens a WebSocket to its own line and keeps it open. Whatever the phone asks at https://link.yappy.mov/r/<line>/… goes through that socket to the
// Mac and the answer comes back the same way. The phone has a WebSocket of its own: over that it hears each new step of a video the moment the Mac says it,
// and whether the Mac is there at all.
//
// The name of a line and the key that opens it are worked out from the pairing key, which never comes here. Requests are still signed for the Mac, which
// checks them itself (studio/src/auth.ts), and the steps are encrypted: this only passes them on. How it all fits together: docs/protocol.md.
import { DurableObject } from 'cloudflare:workers'

interface Env {
  LINE: DurableObjectNamespace<Line>
  DOOR: RateLimit
}

/** How long nothing may be heard from somebody who says "ping" every 15 or 20 seconds, before they count as gone. */
const SILENT_MS = 50_000
/** How often that is looked at while a phone is listening. */
const LOOK_MS = 20_000
/** The Mac starts again or changes its Wi-Fi: a question waits this long for it. */
const PATIENCE_MS = 2500
/** Pieces of a file that may be on their way at once, and how big one is. */
const WINDOW = 16
const PIECE = 128 * 1024
/** Nothing at all has moved for one question. The longest the Mac thinks by itself is 25 seconds. */
const STUCK_MS = 90_000
/** Steps of videos are kept this long, for a phone that comes back when the Mac is off. */
const KEEP_MS = 48 * 3600_000

const say = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const sleep = (ms: number) => new Promise<void>(done => setTimeout(done, ms))
async function lineOf(key: string): Promise<string> {
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))
  return [...sum].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40)
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === '/') return say(200, { app: 'yappy-link', ok: true })
    const m = /^\/r\/([0-9a-f]{40})(\/.*)$/.exec(url.pathname)
    if (!m) return say(404, { error: 'not_found', message: 'Nothing here.' })
    const [, line, path] = m as unknown as [string, string, string]
    if (!(await env.DOOR.limit({ key: req.headers.get('cf-connecting-ip') ?? '' })).success) return say(429, { error: 'wait', message: 'Too many tries. Wait a minute.' })
    if (path === '/mac' || path === '/live') {
      if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return say(426, { error: 'not_found', message: 'Nothing here.' })
      // Whoever has the key can work out the name of the line, and not the other way round.
      if ((await lineOf(req.headers.get('x-yappy-link') ?? '')) !== line) return say(401, { error: 'key', message: 'This line belongs to somebody else.' })
    } else if (path !== '/health' && !path.startsWith('/v1/')) return say(404, { error: 'not_found', message: 'Nothing here.' })
    return env.LINE.get(env.LINE.idFromName(line)).fetch(new Request(`https://line${path}${url.search}`, req))
  },
} satisfies ExportedHandler<Env>

/** One question of the phone that is on its way to the Mac or back. */
interface Trip {
  mac: WebSocket
  method: string
  answer(r: Response): void
  answered: boolean
  out?: WritableStreamDefaultWriter<Uint8Array>
  /** What has to be written comes one after the other. */
  chain: Promise<void>
  /** Pieces sent to the Mac that it hasn't taken yet. */
  open: number
  more?: () => void
  over: boolean
  timer?: ReturnType<typeof setTimeout>
}
type FromMac =
  | { t: 'res'; id: number; status: number; headers: Record<string, string> }
  | { t: 'end' | 'fail' | 'ack'; id: number }
  | { t: 'video'; id: string; rev: number; box: string }
interface Presence { here: boolean; since: number }
interface Step { rev: number; at: number; box: string }

export class Line extends DurableObject<Env> {
  private trips = new Map<number, Trip>()
  /** Anywhere, so that a number from before a new start can't be meant. */
  private last = crypto.getRandomValues(new Uint32Array(1))[0]!
  private waiting = new Set<() => void>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // Answered without waking this up, so an open line costs next to nothing.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  private alive(ws: WebSocket): boolean {
    const { at } = (ws.deserializeAttachment() ?? { at: 0 }) as { at: number }
    return ws.readyState === WebSocket.OPEN && Date.now() - Math.max(at, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0) < SILENT_MS
  }
  private mac(): WebSocket | undefined {
    return this.ctx.getWebSockets('mac').find(ws => this.alive(ws))
  }

  override async fetch(req: Request): Promise<Response> {
    const { pathname } = new URL(req.url)
    if (pathname === '/mac') return this.macComes()
    if (pathname === '/live') return this.phoneComes()
    const end = Date.now() + (pathname === '/health' ? 0 : PATIENCE_MS)
    let mac = this.mac()
    while (!mac && Date.now() < end) {
      await this.macOr(end - Date.now())
      mac = this.mac()
    }
    if (mac) return this.ask(mac, req)
    // iOS holds this one while the app sleeps, and gives up when it is refused a few times. So it is held here too, until the Mac is back.
    if (req.method === 'GET' && /^\/v1\/videos\/[a-z0-9-]{8,64}\/wait$/.test(pathname)) return this.hold(req)
    return this.nobody()
  }

  private async nobody(): Promise<Response> {
    await this.look()
    const p = await this.ctx.storage.get<Presence>('mac')
    return say(503, { error: 'mac_offline', message: 'Your Mac is off, asleep or offline.', ...(p ? { since: p.since } : {}) })
  }

  /** Until the Mac comes, or for `ms`. */
  private macOr(ms: number): Promise<void> {
    return new Promise(resolve => {
      const done = () => (clearTimeout(timer), this.waiting.delete(done), resolve())
      const timer = setTimeout(done, ms)
      this.waiting.add(done)
    })
  }

  private hold(req: Request): Response {
    const { readable, writable } = new IdentityTransformStream()
    const out = writable.getWriter()
    const line = (s: string) => out.write(new TextEncoder().encode(s))
    const go = async () => {
      for (const end = Date.now() + 25 * 60_000; Date.now() < end; ) {
        await line(': wait\n\n')
        await this.macOr(15_000)
        const mac = this.mac()
        if (!mac) continue
        const r = await this.ask(mac, req)
        if (r.status !== 200 || !r.body) break
        const from = r.body.getReader()
        for (;;) {
          const { done, value } = await from.read()
          if (done) return out.close()
          await out.write(value)
        }
      }
      // The phone asks again, signed anew.
      await line('data: {"state":"making"}\n\n')
      await out.close()
    }
    this.ctx.waitUntil(go().catch(e => out.abort(e).catch(() => {})))
    return new Response(readable, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } })
  }

  // ── The Mac ──

  private async macComes(): Promise<Response> {
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
    // One at a time. The one from before is dead, only nobody has noticed.
    for (const old of this.ctx.getWebSockets('mac')) this.drop(old, 'another')
    const now = Date.now()
    this.ctx.acceptWebSocket(server, ['mac'])
    server.serializeAttachment({ at: now })
    await this.ctx.storage.put<Presence>('mac', { here: true, since: now })
    this.tell({ t: 'mac', here: true, since: now })
    for (const wake of [...this.waiting]) wake()
    for (const [k, v] of await this.ctx.storage.list<Step>({ prefix: 'v:' })) if (now - v.at > KEEP_MS) await this.ctx.storage.delete(k)
    return new Response(null, { status: 101, webSocket: client })
  }

  /** Ends a socket, and everything that was on its way through it. */
  private drop(ws: WebSocket, why: string): void {
    for (const [id, t] of this.trips) if (t.mac === ws) this.lose(id, t)
    try {
      ws.close(4000, why)
    } catch {}
  }

  private async macGoes(): Promise<void> {
    if (this.mac()) return
    const p = await this.ctx.storage.get<Presence>('mac')
    if (p?.here === false) return
    const since = Date.now()
    await this.ctx.storage.put<Presence>('mac', { here: false, since })
    this.tell({ t: 'mac', here: false, since })
  }

  // ── The phones ──

  private async phoneComes(): Promise<Response> {
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
    this.ctx.acceptWebSocket(server, ['phone'])
    server.serializeAttachment({ at: Date.now() })
    await this.look()
    const p = await this.ctx.storage.get<Presence>('mac')
    // Nothing is said about a Mac that has never been here: its program is older than this, and at home it answers all the same.
    if (p) server.send(JSON.stringify({ t: 'mac', here: !!this.mac(), since: p.since }))
    for (const [k, v] of await this.ctx.storage.list<Step>({ prefix: 'v:' })) if (Date.now() - v.at < KEEP_MS) server.send(JSON.stringify({ t: 'video', id: k.slice(2), rev: v.rev, box: v.box }))
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + LOOK_MS)
    return new Response(null, { status: 101, webSocket: client })
  }

  private tell(news: unknown): void {
    const text = JSON.stringify(news)
    for (const ws of this.ctx.getWebSockets('phone')) {
      try {
        ws.send(text)
      } catch {}
    }
  }

  /** A Mac that falls asleep or loses its internet doesn't say goodbye. */
  private async look(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) if (!this.alive(ws)) this.drop(ws, 'silent')
    await this.macGoes()
  }
  override async alarm(): Promise<void> {
    await this.look()
    if (this.ctx.getWebSockets('phone').some(ws => this.alive(ws))) await this.ctx.storage.setAlarm(Date.now() + LOOK_MS)
  }

  // ── What goes through ──

  private ask(mac: WebSocket, req: Request): Promise<Response> {
    const id = (this.last = (this.last + 1) >>> 0)
    const url = new URL(req.url)
    const headers: Record<string, string> = {}
    for (const [k, v] of req.headers) if (k === 'cf-connecting-ip' || !/^(host|connection|upgrade|keep-alive|transfer-encoding|accept-encoding|x-yappy-link|x-real-ip|x-forwarded-.*|cf-.*|cdn-loop)$/.test(k)) headers[k] = v
    return new Promise(resolve => {
      const t: Trip = { mac, method: req.method, answered: false, chain: Promise.resolve(), open: 0, over: false, answer: r => ((t.answered = true), resolve(r)) }
      this.trips.set(id, t)
      this.moved(id, t)
      try {
        mac.send(JSON.stringify({ t: 'req', id, method: req.method, path: url.pathname + url.search, headers, body: !!req.body }))
      } catch {
        return this.lose(id, t)
      }
      if (req.body) this.ctx.waitUntil(this.bring(id, t, req.body).catch(() => this.lose(id, t, true)))
    })
  }

  /** The file that the phone sends, piece by piece, no faster than the Mac takes it. */
  private async bring(id: number, t: Trip, body: ReadableStream<Uint8Array>): Promise<void> {
    const from = body.getReader()
    for (;;) {
      const { done, value } = await from.read()
      if (done || t.over) break
      for (let at = 0; at < value.length; at += PIECE) {
        while (t.open >= WINDOW && !t.over) await new Promise<void>(go => (t.more = go))
        if (t.over) return void from.cancel().catch(() => {})
        t.open++
        this.moved(id, t)
        t.mac.send(pack(id, value.subarray(at, at + PIECE)))
      }
    }
    if (!t.over) t.mac.send(JSON.stringify({ t: 'end', id }))
  }

  private moved(id: number, t: Trip): void {
    clearTimeout(t.timer)
    t.timer = setTimeout(() => this.lose(id, t, true), STUCK_MS)
  }
  private finish(id: number, t: Trip): void {
    clearTimeout(t.timer)
    t.over = true
    t.more?.()
    this.trips.delete(id)
  }
  /** It didn't get through. `tell`: the Mac doesn't know that yet. */
  private lose(id: number, t: Trip, tell = false): void {
    if (t.over) return
    this.finish(id, t)
    if (tell) {
      try {
        t.mac.send(JSON.stringify({ t: 'abort', id }))
      } catch {}
    }
    if (!t.answered) t.answer(say(503, { error: 'mac_offline', message: 'Your Mac stopped answering.' }))
    else void t.out?.abort(new Error('lost')).catch(() => {})
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (!this.ctx.getTags(ws).includes('mac')) return
    if (typeof raw !== 'string') {
      const id = new DataView(raw).getUint32(0)
      const t = this.trips.get(id)
      if (!t?.out) return
      const out = t.out
      this.moved(id, t)
      t.chain = t.chain.then(async () => {
        await out.write(new Uint8Array(raw, 4))
        if (!t.over) ws.send(JSON.stringify({ t: 'ack', id }))
      })
      // The phone has gone away in the middle of it.
      t.chain.catch(() => this.lose(id, t, true))
      return
    }
    const m = JSON.parse(raw) as FromMac
    if (m.t === 'video') {
      if (!/^[a-z0-9-]{8,64}$/.test(m.id) || typeof m.box !== 'string' || m.box.length > 120_000) return
      this.tell({ t: 'video', id: m.id, rev: m.rev, box: m.box })
      return this.ctx.storage.put<Step>(`v:${m.id}`, { rev: m.rev, at: Date.now(), box: m.box })
    }
    const t = this.trips.get(m.id)
    if (!t) return
    this.moved(m.id, t)
    if (m.t === 'ack') {
      t.open--
      t.more?.()
    } else if (m.t === 'fail') this.lose(m.id, t)
    else if (m.t === 'res') {
      const headers = new Headers(m.headers)
      for (const h of ['connection', 'keep-alive', 'transfer-encoding']) headers.delete(h)
      if (t.method === 'HEAD' || m.status === 204 || m.status === 304) {
        this.finish(m.id, t)
        return t.answer(new Response(null, { status: m.status, headers }))
      }
      // With its length, or the phone can't show how much of a film is here.
      const length = headers.get('content-length')
      const { readable, writable } = length === null ? new IdentityTransformStream() : new FixedLengthStream(Number(length))
      t.out = writable.getWriter()
      t.answer(new Response(readable, { status: m.status, headers }))
    } else if (m.t === 'end' && t.out) {
      const out = t.out
      t.chain = t.chain.then(() => out.close())
      await t.chain.catch(() => {})
      this.finish(m.id, t)
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    if (!this.ctx.getTags(ws).includes('mac')) return
    this.drop(ws, 'closed')
    // It may only be starting again: then nobody is told that it was away.
    await sleep(PATIENCE_MS)
    await this.macGoes()
  }
  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws)
  }
}

/** Which question a piece belongs to stands in front of it. */
function pack(id: number, piece: Uint8Array): Uint8Array {
  const all = new Uint8Array(piece.length + 4)
  new DataView(all.buffer).setUint32(0, id)
  all.set(piece, 4)
  return all
}
