// The way in from outside: it opens, comes back when it is lost, and comes back soon after the computer has slept.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const home = mkdtempSync(join(tmpdir(), 'yap-tunnel-'))
process.env.YAPPERBOARD_HOME = home
process.env.YAPPERBOARD_METRICS = '18999'
process.env.YAPPERBOARD_CLOUDFLARED = join(home, 'cloudflared')
// Plays Cloudflare's program: writes down that it was started, and stays as long as it is let.
writeFileSync(process.env.YAPPERBOARD_CLOUDFLARED, `#!/bin/sh\necho x >> '${home}/starts'\n[ -e '${home}/online' ] || { echo "t ERR no network at https://secret.trycloudflare.com" >&2; exit 1; }\nexec sleep 60\n`, { mode: 0o755 })
const { keepTunnel, pace } = await import('../src/tunnel.ts')
const really = { fetch: globalThis.fetch, now: Date.now, error: console.error }
const net = { ready: true, dns: true }
globalThis.fetch = (async (url: string) => {
  const u = String(url), ok = (b: unknown) => new Response(JSON.stringify(b))
  if (u.endsWith('/quicktunnel')) return ok({ hostname: existsSync(join(home, 'online')) ? 'name.trycloudflare.com' : '' })
  if (u.endsWith('/ready')) return new Response('', { status: net.ready ? 200 : 503 })
  if (u.includes('dns-query')) return ok(net.dns ? { Status: 0, Answer: [1] } : { Status: 3 })
  return ok({})
}) as typeof fetch
const logged: string[] = []
console.error = (...x: unknown[]) => void logged.push(x.join(' '))
after(() => (Object.assign(globalThis, { fetch: really.fetch }), (Date.now = really.now), (console.error = really.error), rmSync(home, { recursive: true, force: true })))
const starts = () => (existsSync(join(home, 'starts')) ? readFileSync(join(home, 'starts'), 'utf8').length / 2 : 0)
const until = async (what: () => boolean, name: string, ms = 6000) => {
  for (const end = performance.now() + ms; performance.now() < end; await new Promise(r => setTimeout(r, 10))) if (what()) return
  assert.fail(`${name} never happened`)
}

test('asleep and without a network it waits longer each time, and after waking up it is there at once', async () => {
  // So long that nobody would see it come back by itself in this test.
  Object.assign(pace, { first: 50, longest: 60_000, step: 20, dns: 20, look: 20 })
  const stop = new AbortController(), said: (string | null)[] = []
  const running = keepTunnel('t'.repeat(32), 1, u => void said.push(u), stop.signal)
  await until(() => starts() >= 5, 'trying')
  assert.deepEqual(said, [])
  assert.ok(logged.some(l => /no network/.test(l)) && !logged.some(l => /secret/.test(l)), logged[0])
  // It has failed so often that the next try is far away. Now somebody opens the lid.
  pace.first = 50
  writeFileSync(join(home, 'online'), '')
  Date.now = () => really.now() + 3 * 3600_000
  await until(() => said.length === 1, 'coming back', 3000)
  assert.equal(said[0], 'https://name.trycloudflare.com')
  // The way is lost while it is used: it is said, and a new one is made.
  net.ready = false
  await until(() => said.at(-1) === null, 'noticing')
  net.ready = true
  await until(() => said.length === 3 && !!said[2], 'a new one')
  stop.abort()
  await running
})

test('a name that never becomes known is given up when the computer has slept', async () => {
  net.dns = false
  const from = starts(), stop = new AbortController(), said: (string | null)[] = []
  const running = keepTunnel('t'.repeat(32), 1, u => void said.push(u), stop.signal)
  await until(() => starts() === from + 1, 'starting')
  await new Promise(r => setTimeout(r, 1300))
  assert.equal(starts(), from + 1)
  const now = Date.now
  Date.now = () => now() + 3600_000
  net.dns = true
  await until(() => said.length === 1, 'the next name', 4000)
  stop.abort()
  await running
})
