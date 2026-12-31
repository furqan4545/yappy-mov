// Tells the phone a video is ready while its app is closed, through Expo's free push service.
// Works once the app was built with an Expo project id; until then no phone registers and this stays quiet.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homeDir } from './config.ts'
import type { Video } from './types.ts'

type Phones = Record<string, string[]>
const file = () => join(homeDir(), 'phones.json')
const load = (): Phones => (existsSync(file()) ? (JSON.parse(readFileSync(file(), 'utf8')) as Phones) : {})

export function rememberPhone(token: string, owner = 'me'): void {
  const all = load()
  all[owner] = [...new Set([...(all[owner] ?? []), token])].slice(-5)
  writeFileSync(file(), JSON.stringify(all), { mode: 0o600 })
}

/** Somebody deleted their account. */
export function forgetPhones(owner: string): void {
  const all = load()
  if (!(owner in all)) return
  delete all[owner]
  writeFileSync(file(), JSON.stringify(all), { mode: 0o600 })
}

export async function pushNews(v: Video): Promise<void> {
  const phones = load()[v.owner ?? 'me'] ?? []
  if (!phones.length) return
  const done = v.state === 'done'
  const messages = phones.map(to => ({ to, title: done ? 'Your video is ready' : 'Your video needs you', body: done && v.title ? `“${v.title}” is waiting for you.` : (v.error?.message ?? 'Tap to see it.'), sound: 'default', priority: 'high', channelId: 'ready', data: { id: v.id } }))
  await fetch('https://exp.host/--/api/v2/push/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(messages), signal: AbortSignal.timeout(10_000) }).catch(() => {})
}
