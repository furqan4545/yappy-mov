// Who may talk to this studio.
//
// On your own computer: the pairing key from the QR code. The key itself is never sent. The phone signs each request
// with it, so somebody listening on the Wi-Fi can't learn it, and an old request can't be used again later.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

const WINDOW_S = 10 * 60
const seen = new Map<string, number>()
const failures = new Map<string, { count: number; until: number }>()

const hash = (s: string) => createHash('sha256').update(s).digest()
export const sameText = (a: string, b: string): boolean => timingSafeEqual(hash(a), hash(b))

/** Shows that this computer knows the key, without telling the key. */
export const healthProof = (token: string, nonce: string): string => createHmac('sha256', token).update(`yapperboard-health:${nonce}`).digest('hex')

/** `sum` is the SHA-256 of what is sent, or "-" when nothing is, or when it is a big video of the person's own. */
export const signature = (token: string, method: string, path: string, time: string, nonce: string, sum = '-'): string =>
  createHmac('sha256', token).update(`yapperboard-request:${method}\n${path}\n${time}\n${nonce}\n${sum}`).digest('hex')

export type AuthResult = { ok: true; sum: string } | { ok: false; status: 401 | 429; reason: 'key' | 'clock' | 'wait' }

/** The address a request really came from, also behind our own tunnel. */
export function clientOf(req: IncomingMessage): string {
  const socket = req.socket.remoteAddress ?? ''
  const local = /^(127\.|::1|::ffff:127\.)/.test(socket)
  const via = local ? (req.headers['cf-connecting-ip'] ?? req.headers['x-forwarded-for']) : undefined
  return String(via ?? socket).split(',').pop()!.trim()
}

/** `Authorization: Yap t=<seconds>,n=<nonce>,b=<sum of the content>,s=<signature>` */
export function checkSigned(req: IncomingMessage, token: string, now = Date.now()): AuthResult {
  const who = clientOf(req)
  const f = failures.get(who)
  const fail = (reason: 'key' | 'clock'): AuthResult => {
    // Only wrong tries have to wait: on a shared Wi-Fi somebody else's must not lock out the right phone.
    if (f && f.count >= 20 && f.until > now) return { ok: false, status: 429, reason: 'wait' }
    if (reason === 'key') failures.set(who, { count: f && f.until > now ? f.count + 1 : 1, until: now + 60_000 })
    return { ok: false, status: 401, reason }
  }
  const m = /^Yap t=(\d{9,11}),n=([A-Za-z0-9]{16,64}),b=(-|[0-9a-f]{64}),s=([0-9a-f]{64})$/.exec(req.headers.authorization ?? '')
  if (!m) return fail('key')
  const [, time, nonce, sum, sent] = m as unknown as [string, string, string, string, string]
  if (!sameText(sent, signature(token, req.method ?? 'GET', req.url ?? '/', time, nonce, sum))) return fail('key')
  if (Math.abs(now / 1000 - Number(time)) > WINDOW_S) return fail('clock')
  for (const [k, until] of seen) if (until < now) seen.delete(k)
  // Phones repeat downloads and uploads by themselves with the same header, and doing those twice changes nothing.
  // Everything else works once per signature.
  if (req.method === 'POST' || req.method === 'DELETE') {
    if (seen.has(nonce)) return fail('key')
    seen.set(nonce, now + WINDOW_S * 2000)
  }
  failures.delete(who)
  return { ok: true, sum }
}
