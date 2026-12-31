// The spare way for the phone to reach this computer from anywhere. The first one is our own line (link.ts); this one is opened when that has been down for two minutes.
//
// cloudflared opens a tunnel with a random address that changes now and then. Whenever it does, the new address is
// left on a public notice board (ntfy.sh), encrypted with the pairing key, under a name only your phone can work out.
// Everything that comes through still has to be signed with the pairing key (auth.ts).
import { spawn } from 'node:child_process'
import { createCipheriv, createHash, createHmac, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homeDir } from './config.ts'
import { run, which } from './exec.ts'

const NOTICE_BOARD = 'https://ntfy.sh'
export const DNS = 'https://cloudflare-dns.com/dns-query'
const METRICS = Number(process.env.YAPPERBOARD_METRICS) || 18839
/** In milliseconds. Changed only by the tests. */
export const pace = { first: 3000, longest: 60_000, step: 2000, dns: 3000, look: 5000, slept: 10_000 }

const label = (token: string, what: string) => createHmac('sha256', token).update(`yapperboard-${what}`).digest()
export const topicOf = (token: string): string => `yb${label(token, 'topic').toString('hex').slice(0, 40)}`

/** AES-256-GCM: iv(12) | ciphertext | tag(16), base64. */
export function seal(token: string, text: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', label(token, 'address'), iv)
  return Buffer.concat([iv, c.update(text, 'utf8'), c.final(), c.getAuthTag()]).toString('base64')
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>(resolve => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true })
  })

/** Waits, but no longer than until the computer has slept and woken up: the clock on the wall has jumped then. Says whether it did. */
async function rest(ms: number, signal: AbortSignal): Promise<boolean> {
  for (const end = performance.now() + ms; performance.now() < end && !signal.aborted; ) {
    const before = Date.now(), step = Math.min(pace.step, ms)
    await sleep(step, signal)
    if (Date.now() - before - step > pace.slept) return true
  }
  return false
}

async function get(url: string, init: RequestInit = {}): Promise<Response | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(6000), ...init })
    return r.ok ? r : null
  } catch {
    return null
  }
}

const announce = async (token: string, url: string) => !!(await get(`${NOTICE_BOARD}/${topicOf(token)}`, { method: 'POST', body: seal(token, JSON.stringify({ url, at: Date.now() })) }))

// Cloudflare's own program, one exact version. The fingerprints are the ones GitHub publishes for these files,
// and a file that doesn't match is thrown away unused.
const VERSION = '2026.12.2'
const FILES: Record<string, { name: string; sha256: string }> = {
  'darwin-arm64': { name: 'cloudflared-darwin-arm64.tgz', sha256: '9a01239dc2fbdb1af4b7ea7230db612069ae2e6a2ca4466ee70e18b04b7156e3' },
  'darwin-x64': { name: 'cloudflared-darwin-amd64.tgz', sha256: 'f64432dc7b116f78f70853900cc2bb2fd8bc2d9b38acd704b23dcdce2cacfa97' },
  'linux-arm64': { name: 'cloudflared-linux-arm64', sha256: '4dcab96c353485a9b7f3919c2762f2875560553469460c821a696b6f16e2d947' },
  'linux-x64': { name: 'cloudflared-linux-amd64', sha256: '758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2' },
}
const ownCopy = () => join(homeDir(), 'bin', `cloudflared-${VERSION}`)

/** The tunnel program: the one on this computer, or our own copy, fetched once (about 20 MB). null when there is none. */
export async function tunnelProgram(): Promise<string | null> {
  const have = process.env.YAPPERBOARD_CLOUDFLARED?.trim() || which('cloudflared')
  if (have) return have
  const to = ownCopy()
  if (existsSync(to)) return to
  const f = FILES[`${process.platform}-${process.arch}`]
  if (!f) return null
  const res = await fetch(`https://github.com/cloudflare/cloudflared/releases/download/${VERSION}/${f.name}`, { signal: AbortSignal.timeout(180_000) })
  if (!res.ok) throw new Error(`The tunnel program couldn't be downloaded (${res.status}).`)
  const data = Buffer.from(await res.arrayBuffer())
  if (createHash('sha256').update(data).digest('hex') !== f.sha256) throw new Error('The tunnel program that was downloaded is not the one Cloudflare published, so it was not used.')
  const dir = join(homeDir(), 'bin')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (f.name.endsWith('.tgz')) {
    const pack = join(dir, f.name)
    writeFileSync(pack, data)
    await run('/usr/bin/tar', ['-xzf', pack, '-C', dir, 'cloudflared'], { timeoutMs: 60_000 })
    renameSync(join(dir, 'cloudflared'), to)
  } else writeFileSync(to, data)
  chmodSync(to, 0o700)
  return to
}

/** Keeps a tunnel open until `signal` says stop. Calls onAddress with each address that works, and null when it is down. */
export async function keepTunnel(token: string, port: number, onAddress: (url: string | null) => void, signal: AbortSignal): Promise<void> {
  const bin = await tunnelProgram()
  if (!bin) return
  let wait = pace.first
  while (!signal.aborted) {
    // An empty config, so a named tunnel somebody set up on this computer isn't touched.
    const p = spawn(bin, ['tunnel', '--no-autoupdate', '--config', '/dev/null', '--url', `http://127.0.0.1:${port}`, '--metrics', `127.0.0.1:${METRICS}`], { stdio: ['ignore', 'ignore', 'pipe'] })
    let dead = false
    /** Why it didn't work, for the log. Its own address isn't written down. */
    let said = ''
    p.stderr?.on('data', (d: Buffer) => {
      for (const line of d.toString().split('\n')) if (/ ERR /.test(line) && !/dev\/null/.test(line)) said = line.replace(/https?:\/\/\S+/g, '…').slice(0, 200)
    })
    p.on('exit', () => (dead = true))
    p.on('error', () => (dead = true))
    const stop = () => p.kill()
    signal.addEventListener('abort', stop, { once: true })

    let host = ''
    for (let k = 0; k < 40 && !host && !dead && !signal.aborted; k++) {
      await sleep(1000, signal)
      host = ((await (await get(`http://127.0.0.1:${METRICS}/quicktunnel`))?.json().catch(() => null)) as { hostname?: string } | null)?.hostname ?? ''
    }
    // A fresh name can take a while before the internet knows it. Never hand it out before that: phones remember the miss.
    let known = false
    let lost = 0
    for (let k = 0; k < 100 && host && !known && !dead && !signal.aborted && lost < 6; k++) {
      const d = (await (await get(`${DNS}?name=${host}&type=A`, { headers: { accept: 'application/dns-json' } }))?.json().catch(() => null)) as { Status?: number; Answer?: unknown[] } | null
      known = d?.Status === 0 && !!d.Answer?.length
      if (known) break
      // The computer slept meanwhile, or the way is gone: then this name will never be of use.
      if (await rest(pace.dns, signal)) lost = 6
      else lost = (await get(`http://127.0.0.1:${METRICS}/ready`)) ? 0 : lost + 1
    }
    if (known) {
      wait = pace.first
      const url = `https://${host}`
      onAddress(url)
      let told = 0
      let bad = 0
      while (!dead && !signal.aborted && bad < 6) {
        // The board forgets after 12 hours, so say it again every 6.
        if (Date.now() - told > 6 * 3600_000 && (await announce(token, url))) told = Date.now()
        await sleep(pace.look, signal)
        bad = (await get(`http://127.0.0.1:${METRICS}/ready`)) ? 0 : bad + 1
      }
      onAddress(null)
    } else if (!signal.aborted) console.error(`The way in from outside didn't open. ${said}`.trim())
    signal.removeEventListener('abort', stop)
    p.kill()
    // A computer that was just woken up is needed now, however often it failed while it slept.
    wait = (await rest(wait, signal)) ? pace.first : Math.min(wait * 2, pace.longest)
  }
}
