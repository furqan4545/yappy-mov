/**
 * Finds every address the phone could use to reach this computer, and builds the
 * pairing payload and QR string (docs/protocol.md).
 *
 * Order, best first:
 *   1. YAPPERBOARD_PUBLIC_URL (a VM, tunnel or VPN address; may be https; comma-separated list allowed)
 *   2. Tailscale: IPv4s in 100.64.0.0/10, plus the MagicDNS name from `tailscale status --json`
 *   3. LAN IPv4s (not internal, not Tailscale), then other VPN-style interfaces
 *   4. <hostname>.local
 */
import { execFile, execFileSync } from 'node:child_process'
import { hostname, networkInterfaces } from 'node:os'
import { APP_SCHEME, DEFAULT_PORT } from './config.ts'

export type AddressKind = 'public' | 'tailscale' | 'lan' | 'vpn' | 'local'

export interface ConnectionAddress {
  url: string
  kind: AddressKind
}

export interface PairingPayload {
  v: 1
  name: string
  token: string
  urls: string[]
}

/** Keep the QR code small enough to scan from a terminal. */
const MAX_URLS = 8

// ── Small helpers ──────────────────────────────────────────────────────────

/** True for IPv4 addresses in Tailscale's CGNAT range 100.64.0.0/10. */
export function isTailscaleIPv4(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip)
  if (!m) return false
  const a = Number(m[1])
  const b = Number(m[2])
  return a === 100 && b >= 64 && b <= 127
}

function isLinkLocalIPv4(ip: string): boolean {
  return ip.startsWith('169.254.')
}

/** Virtual networks for local VMs and containers. The phone can't reach them. */
const LOCAL_ONLY_IFACE = /^(docker|br-|veth|vmnet|vboxnet|virbr|bridge|podman|cni|flannel|lxc|lxd|kube)/i
/** Normal network ports: Wi-Fi and Ethernet. */
const LAN_IFACE = /^(en|eth|wl|wlan|wlp|enp|ens|eno)/i

function run(cmd: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      if (err) reject(err)
      else resolve(String(stdout))
    })
  })
}

function runSync(cmd: string, args: string[], timeoutMs = 1500): string | null {
  try {
    return String(execFileSync(cmd, args, { timeout: timeoutMs, stdio: ['ignore', 'pipe', 'ignore'] })).trim() || null
  } catch {
    return null
  }
}

// ── Names ──────────────────────────────────────────────────────────────────

let cachedName: string | null = null

/** Longest name the studio reports. Keeps the QR code small. */
const MAX_NAME_LENGTH = 64

/**
 * The computer's friendly name, e.g. "Sam’s MacBook Pro". YAPPERBOARD_NAME overrides it
 * (useful on a cloud computer whose own name is something like "ip-172-31-5-9").
 */
export function computerName(): string {
  const override = (process.env.YAPPERBOARD_NAME ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  if (override) return Array.from(override).slice(0, MAX_NAME_LENGTH).join('').trim()
  if (cachedName) return cachedName
  let name: string | null = null
  if (process.platform === 'darwin') name = runSync('scutil', ['--get', 'ComputerName'])
  if (!name) name = hostname().replace(/\.local$/i, '').split('.')[0] || 'My Computer'
  cachedName = name
  return name
}

let cachedLocal: string | null | undefined

/** "<hostname>.local" for Bonjour / mDNS on the home network. */
export function localHostname(): string | null {
  if (cachedLocal === undefined) cachedLocal = findLocalHostname()
  return cachedLocal
}

function findLocalHostname(): string | null {
  let base: string | null = null
  if (process.platform === 'darwin') base = runSync('scutil', ['--get', 'LocalHostName'])
  if (!base) {
    const h = hostname().trim()
    if (!h || h === 'localhost') return null
    base = h.replace(/\.local$/i, '').split('.')[0] || null
  }
  return base ? `${base}.local` : null
}

// ── Tailscale ──────────────────────────────────────────────────────────────

export interface TailscaleInfo {
  dnsName: string | null
  ips: string[]
  running: boolean
}

const TAILSCALE_BINARIES = [
  'tailscale',
  '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
  '/usr/local/bin/tailscale',
  '/opt/homebrew/bin/tailscale',
]

/** Reads `tailscale status --json`. Returns null when Tailscale isn't installed. */
export async function tailscaleStatus(timeoutMs = 2500): Promise<TailscaleInfo | null> {
  for (const bin of TAILSCALE_BINARIES) {
    let out: string
    try {
      out = await run(bin, ['status', '--json'], timeoutMs)
    } catch (err) {
      // Not found here: try the next place. Found but failed (stopped, logged out): give up.
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') continue
      return null
    }
    try {
      const json = JSON.parse(out) as {
        BackendState?: string
        Self?: { DNSName?: string; TailscaleIPs?: string[] }
      }
      const dns = (json.Self?.DNSName ?? '').replace(/\.$/, '').trim()
      const ips = (json.Self?.TailscaleIPs ?? []).filter(isTailscaleIPv4)
      return { dnsName: dns || null, ips, running: json.BackendState === 'Running' }
    } catch {
      return null
    }
  }
  return null
}

// ── Address normalisation (same rules as the app, docs/protocol.md) ───────────

/**
 * "100.1.2.3" -> "http://100.1.2.3:18830", "https://x.example.com/" -> "https://x.example.com".
 * No scheme means http. Plain http with no port gets the studio port. https keeps its default port.
 */
export function normalizeAddress(input: string, port = DEFAULT_PORT): string | null {
  let s = input.trim()
  if (!s) return null
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `http://${s}`
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return null
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  if (!u.hostname) return null

  // Did the text name a port? (URL drops default ports, so look at the raw authority.)
  const authority = s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/)[0] ?? ''
  const hostPart = authority.includes('@') ? authority.slice(authority.lastIndexOf('@') + 1) : authority
  const explicitPort = /\]:\d+$|^[^\]]*:\d+$/.test(hostPart)

  let portPart = ''
  if (explicitPort) portPart = `:${u.port || (u.protocol === 'https:' ? '443' : '80')}`
  else if (u.protocol === 'http:') portPart = `:${port}`

  const path = u.pathname.replace(/\/+$/, '')
  return `${u.protocol}//${u.hostname}${portPart}${path}`
}

// ── Discovery ──────────────────────────────────────────────────────────────

export interface DiscoverOptions {
  port?: number
  /** Defaults to process.env.YAPPERBOARD_PUBLIC_URL. */
  publicUrl?: string
  /** Skip the `tailscale` command (tests). */
  skipTailscaleCli?: boolean
}

export async function discoverAddresses(opts: DiscoverOptions = {}): Promise<ConnectionAddress[]> {
  const port = opts.port ?? DEFAULT_PORT
  const out: ConnectionAddress[] = []
  const seen = new Set<string>()
  const add = (url: string | null, kind: AddressKind) => {
    if (!url || seen.has(url)) return
    seen.add(url)
    out.push({ url, kind })
  }

  // 1. Public URL(s)
  const publicRaw = opts.publicUrl ?? process.env.YAPPERBOARD_PUBLIC_URL ?? ''
  for (const part of publicRaw.split(',')) add(normalizeAddress(part, port), 'public')

  // Interfaces
  const tailscaleIps: string[] = []
  const lan: string[] = []
  const vpn: string[] = []
  const nets = networkInterfaces()
  const names = Object.keys(nets).sort((a, b) => {
    // en0 before en1, Wi-Fi/Ethernet before everything else
    const la = LAN_IFACE.test(a) ? 0 : 1
    const lb = LAN_IFACE.test(b) ? 0 : 1
    return la - lb || a.localeCompare(b, 'en', { numeric: true })
  })
  for (const name of names) {
    for (const net of nets[name] ?? []) {
      if (net.family !== 'IPv4' || net.internal) continue
      const ip = net.address
      if (isTailscaleIPv4(ip)) tailscaleIps.push(ip)
      else if (isLinkLocalIPv4(ip) || LOCAL_ONLY_IFACE.test(name)) continue
      else if (LAN_IFACE.test(name)) lan.push(ip)
      else vpn.push(ip) // utun, tun, wg, ppp: likely the user's own VPN
    }
  }

  // 2. Tailscale
  const ts = opts.skipTailscaleCli ? null : await tailscaleStatus()
  for (const ip of [...tailscaleIps, ...(ts?.ips ?? [])]) add(`http://${ip}:${port}`, 'tailscale')
  if (ts?.dnsName) add(`http://${ts.dnsName}:${port}`, 'tailscale')

  // 3. LAN, then VPN-style interfaces
  for (const ip of lan) add(`http://${ip}:${port}`, 'lan')
  for (const ip of vpn) add(`http://${ip}:${port}`, 'vpn')

  // 4. Bonjour name
  const local = localHostname()
  if (local) add(`http://${local}:${port}`, 'local')

  return out
}

// ── Pairing payload and QR string ───────────────────────────────────────────

export function buildPairingPayload(input: {
  name: string
  token: string
  addresses: ConnectionAddress[]
}): PairingPayload {
  return {
    v: 1,
    name: input.name,
    token: input.token,
    urls: input.addresses.map(a => a.url).slice(0, MAX_URLS),
  }
}

export function encodePairing(payload: PairingPayload, scheme = APP_SCHEME): string {
  const d = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  return `${scheme}://pair?d=${d}`
}

/** Reads `<any scheme>://pair?d=...` or raw JSON. Used by tests and tools. */
export function decodePairing(text: string): PairingPayload | null {
  const s = text.trim()
  let json: string | null = null
  const m = /^[a-z][a-z0-9+.-]*:\/\/pair\?(?:.*&)?d=([A-Za-z0-9_-]+=*)/i.exec(s)
  if (m) json = Buffer.from(m[1]!, 'base64url').toString('utf8')
  else if (s.startsWith('{')) json = s
  if (!json) return null
  try {
    const p = JSON.parse(json) as PairingPayload
    if (p && p.v === 1 && typeof p.token === 'string' && Array.isArray(p.urls)) return p
  } catch {}
  return null
}

/** Everything the status page and pair.ts need, in one call. */
export async function pairingInfo(opts: { token: string; port?: number; publicUrl?: string; skipTailscaleCli?: boolean }) {
  const port = opts.port ?? DEFAULT_PORT
  const addresses = await discoverAddresses({ port, publicUrl: opts.publicUrl, skipTailscaleCli: opts.skipTailscaleCli })
  const name = computerName()
  const payload = buildPairingPayload({ name, token: opts.token, addresses })
  const qr = encodePairing(payload)
  const tailscaleFound = addresses.some(a => a.kind === 'tailscale')
  return { name, port, addresses, payload, qr, tailscaleFound }
}
