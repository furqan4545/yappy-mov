// The line from this computer to the phone, wherever the phone is: a connection to link.yappy.mov that stays open (cloudflare/link).
//
// What the phone asks there comes in through it, is put to our own server right here, and the answer goes back the same way. And each new step of a video is
// said at once, encrypted with the pairing key, so the phone hears it the same moment. The pairing key itself is never sent.
import { createHash, createHmac } from 'node:crypto'
import dns from 'node:dns'
import { request, type ClientRequest } from 'node:http'
import { publicVideo, type Store } from './store.ts'
import { DNS, seal } from './tunnel.ts'
import type { Video } from './types.ts'

const HERE = (process.env.YAPPERBOARD_LINK?.trim() || 'https://link.yappy.mov').replace(/\/+$/, '')
/** Opens the line. The name of the line is worked out from it, and not the other way round. */
const keyOf = (token: string): string => createHmac('sha256', token).update('yapperboard-link').digest('hex')
/** Where the phone finds this computer. It works that out by itself from the pairing key: app/src/lib/connect.ts. */
export const linkBase = (token: string): string => `${HERE}/r/${createHash('sha256').update(keyOf(token)).digest('hex').slice(0, 40)}`

/**
 * Some internet providers don't know a good address for a while, or never. Then Cloudflare is asked itself where its server is. Only for this one name:
 * Node's WebSocket has no other place to say it.
 */
const asSystem = dns.lookup
dns.lookup = ((name: string, o: dns.LookupOptions, done: (e: Error | null, a?: unknown, family?: number) => void) => {
  if (name !== new URL(HERE).hostname) return (asSystem as (...x: unknown[]) => void)(name, o, done)
  asSystem(name, { ...o, all: true }, (e, found) => {
    const answer = (list: dns.LookupAddress[]) => (o.all ? done(null, list) : done(null, list[0]!.address, list[0]!.family))
    if (!e && found.length) return answer(found)
    fetch(`${DNS}?name=${name}&type=A`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(6000) })
      .then(r => r.json())
      .then(r => {
        const list = ((r as { Answer?: { type: number; data: string }[] }).Answer ?? []).filter(x => x.type === 1).map(x => ({ address: x.data, family: 4 }))
        if (list.length) answer(list)
        else done(e ?? new Error('unknown address'))
      })
      .catch(() => done(e ?? new Error('unknown address')))
  })
}) as typeof dns.lookup

const PING_MS = 20_000
const SILENT_MS = 45_000
const WINDOW = 16
const PIECE = 128 * 1024
/** The bar moves several times a second at times. Nobody sees more than this. */
const CALM_MS = 350
const RECENT_MS = 24 * 3600_000

type FromLine =
  | { t: 'req'; id: number; method: string; path: string; headers: Record<string, string>; body: boolean }
  | { t: 'end' | 'abort' | 'ack'; id: number }

/** One question of the phone: the request to our own server, and how much of the answer is on its way. */
interface Trip {
  req: ClientRequest
  /** What comes in is written one after the other. */
  chain: Promise<void>
  open: number
  more?: () => void
  over: boolean
}

/** Keeps the line open until `signal` says stop. `onLine` hears the address when it is open, and null when it isn't. */
export async function keepLink(o: { token: string; port: number; store: Store; onLine: (url: string | null) => void; signal: AbortSignal }): Promise<void> {
  const url = linkBase(o.token)
  const calm = new Map<string, ReturnType<typeof setTimeout>>()
  let now: WebSocket | null = null
  const tell = (v: Video) => {
    if (now?.readyState === WebSocket.OPEN) now.send(JSON.stringify({ t: 'video', id: v.id, rev: v.rev, box: seal(o.token, JSON.stringify(publicVideo(v))) }))
  }
  o.store.onChange(v => {
    // The end is said at once.
    if (v.state === 'done' || v.state === 'failed' || v.state === 'cancelled') {
      clearTimeout(calm.get(v.id))
      calm.delete(v.id)
      return tell(v)
    }
    if (!calm.has(v.id)) calm.set(v.id, setTimeout(() => {
      calm.delete(v.id)
      const last = o.store.get(v.id)
      if (last) tell(last)
    }, CALM_MS))
  })

  let wait = 1000
  while (!o.signal.aborted) {
    const began = Date.now()
    const slept = await once(url, o, ws => {
      now = ws
      if (!ws) return o.onLine(null)
      o.onLine(url)
      for (const v of o.store.all().filter(v => !v.owner && (v.state === 'working' || v.state === 'queued' || Date.now() - Date.parse(v.updatedAt) < RECENT_MS)).slice(-10)) tell(v)
    })
    // It was open for a while, or the computer has just woken up: then it is needed right away.
    wait = slept || Date.now() - began > 60_000 ? 1000 : Math.min(wait * 2, 30_000)
    await rest(wait * (0.7 + Math.random() * 0.6), o.signal)
  }
}

const rest = (ms: number, signal: AbortSignal) =>
  new Promise<void>(resolve => {
    const done = () => (clearTimeout(t), signal.removeEventListener('abort', done), resolve())
    const t = setTimeout(done, ms)
    signal.addEventListener('abort', done)
  })

/** One connection, from its beginning to its end. Says whether it ended because the computer had slept. */
function once(url: string, o: { token: string; port: number; signal: AbortSignal }, onOpen: (ws: WebSocket | null) => void): Promise<boolean> {
  return new Promise(resolve => {
    const trips = new Map<number, Trip>()
    // Node's own WebSocket takes headers. The types are those of a browser, which doesn't.
    const ws = new (WebSocket as unknown as new (url: string, o: { headers: Record<string, string> }) => WebSocket)(`${url.replace(/^http/, 'ws')}/mac`, { headers: { 'x-yappy-link': keyOf(o.token) } })
    ws.binaryType = 'arraybuffer'
    let opened = false
    let slept = false
    let ended = false
    let heard = Date.now()
    let asked = 0
    let tick = Date.now()
    const end = () => {
      if (ended) return
      ended = true
      clearInterval(watch)
      o.signal.removeEventListener('abort', end)
      for (const t of trips.values()) {
        t.over = true
        t.more?.()
        t.req.destroy()
      }
      trips.clear()
      if (opened) onOpen(null)
      try {
        ws.close(1000)
      } catch {}
      resolve(slept)
    }
    const watch = setInterval(() => {
      const t = Date.now()
      // The clock on the wall has jumped: this computer was asleep, and the line is dead without knowing it.
      if (t - tick > 12_000) slept = true
      tick = t
      if (slept || t - heard > (opened ? SILENT_MS : 15_000)) return end()
      if (opened && t - asked >= PING_MS) {
        asked = t
        ws.send('ping')
      }
    }, 2000)
    o.signal.addEventListener('abort', end)
    ws.onopen = () => {
      opened = true
      heard = Date.now()
      onOpen(ws)
    }
    ws.onclose = end
    ws.onerror = end
    ws.onmessage = e => {
      heard = Date.now()
      if (e.data === 'pong') return
      if (typeof e.data === 'string') return got(ws, trips, o.port, JSON.parse(e.data) as FromLine)
      // A piece of a file: which question it belongs to stands in front.
      const id = new DataView(e.data as ArrayBuffer).getUint32(0)
      const t = trips.get(id)
      if (!t || t.over) return
      t.chain = t.chain.then(() => new Promise<void>(taken => t.req.write(new Uint8Array(e.data as ArrayBuffer, 4), () => taken()))).then(() => void say(ws, { t: 'ack', id }))
    }
  })
}

const say = (ws: WebSocket, m: unknown) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m))

function got(ws: WebSocket, trips: Map<number, Trip>, port: number, m: FromLine): void {
  if (m.t !== 'req') {
    const t = trips.get(m.id)
    if (!t) return
    if (m.t === 'ack') {
      t.open--
      t.more?.()
    } else if (m.t === 'end') void t.chain.then(() => t.req.end())
    else {
      t.over = true
      t.more?.()
      t.req.destroy()
      trips.delete(m.id)
    }
    return
  }
  const { id } = m
  const lost = () => {
    const t = trips.get(id)
    if (t && !t.over) say(ws, { t: 'fail', id })
    if (t) t.over = true
    t?.more?.()
    trips.delete(id)
  }
  // Only what a phone may ask. The pages for this computer aren't for anybody out there.
  if (m.path !== '/health' && !m.path.startsWith('/health?') && !m.path.startsWith('/v1/')) return void say(ws, { t: 'fail', id })
  const req = request({ host: '127.0.0.1', port, method: m.method, path: m.path, headers: { ...m.headers, host: `127.0.0.1:${port}` } }, res => {
    const headers: Record<string, string> = {}
    for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers[k] = String(v)
    say(ws, { t: 'res', id, status: res.statusCode ?? 502, headers })
    void (async () => {
      const t = trips.get(id)
      if (!t) return void res.destroy()
      for await (const chunk of res as AsyncIterable<Buffer>) {
        for (let at = 0; at < chunk.length; at += PIECE) {
          // No faster than the phone takes it.
          while (t.open >= WINDOW && !t.over) await new Promise<void>(go => (t.more = go))
          if (t.over || ws.readyState !== WebSocket.OPEN) return void res.destroy()
          t.open++
          const piece = chunk.subarray(at, at + PIECE)
          const all = new Uint8Array(piece.length + 4)
          new DataView(all.buffer).setUint32(0, id)
          all.set(piece, 4)
          ws.send(all)
        }
      }
      say(ws, { t: 'end', id })
      t.over = true
      trips.delete(id)
    })().catch(lost)
  })
  req.on('error', lost)
  trips.set(id, { req, chain: Promise.resolve(), open: 0, over: false })
  if (!m.body) req.end()
}
