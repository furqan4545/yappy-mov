// Settings shared by every part of the studio. One place for the app's name, port and folders.
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const APP_NAME = 'Yappy.mov'
export const APP_SCHEME = 'yapperboard'
export const VERSION = '1.0.0'
export const DEFAULT_PORT = 18830

export const STUDIO_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
export const KIT_DIR = join(STUDIO_DIR, 'kit')

export function getPort(): number {
  const raw = process.env.YAPPERBOARD_PORT?.trim() || (isCloud() ? process.env.PORT?.trim() : undefined)
  if (!raw) return DEFAULT_PORT
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`YAPPERBOARD_PORT must be a port number, got "${raw}"`)
  return n
}

let cloud = false
export function setCloud(on: boolean): void {
  cloud = on
}
export function isCloud(): boolean {
  return cloud
}

/** ~/.yapperboard, or YAPPERBOARD_HOME. Holds the pairing key, the speech model and every video. */
export function homeDir(): string {
  const dir = process.env.YAPPERBOARD_HOME?.trim() || join(homedir(), '.yapperboard')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

export function videosDir(): string {
  const dir = join(homeDir(), 'videos')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

export function modelsDir(): string {
  const dir = join(homeDir(), 'models')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Downloaded music and clips are kept here, so the next video doesn't fetch them again. */
export function cacheDir(name: string): string {
  const dir = join(homeDir(), 'cache', name)
  mkdirSync(dir, { recursive: true })
  return dir
}

const SECRET_RE = /^[A-Za-z0-9_-]{32,256}$/

/** Reads a saved secret (only this user can read the file), or makes a new one. */
function loadOrCreateSecret(name: string): string {
  const file = join(homeDir(), name)
  try {
    const existing = readFileSync(file, 'utf8').trim()
    if (SECRET_RE.test(existing)) {
      if ((statSync(file).mode & 0o077) !== 0) chmodSync(file, 0o600)
      return existing
    }
  } catch {}
  const secret = randomBytes(16).toString('hex')
  writeFileSync(file, secret + '\n', { mode: 0o600 })
  chmodSync(file, 0o600)
  return secret
}

/** The pairing key: 128 random bits. Whoever has it can send voice notes to this computer. */
export const loadToken = (): string => {
  const env = process.env.YAPPERBOARD_TOKEN?.trim()
  if (env) {
    if (!SECRET_RE.test(env)) throw new Error('YAPPERBOARD_TOKEN must be at least 32 letters, digits, - or _')
    return env
  }
  return loadOrCreateSecret('.token')
}

/** Opens the pairing page on this computer. Kept apart from the pairing key. */
export const loadPageKey = (): string => loadOrCreateSecret('.pagekey')

/** 3D is drawn by the graphics chip. A Mac has one; a rented server mostly doesn't, and would need half an hour per video. */
export const can3d = (): boolean => !isCloud() || process.env.YAPPERBOARD_3D === '1'
