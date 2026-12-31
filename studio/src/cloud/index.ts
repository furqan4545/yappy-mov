// The paid cloud studio on one computer: hangs the calls for accounts into its web server. What they do is in accounts.ts, the calls
// are written down in docs/protocol.md ("Cloud only"), the settings in docs/cloud.md. The one people pay for runs at Cloudflare
// (cloudflare/, docs/paid-studio.md) with the same rules.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { clientOf } from '../auth.ts'
import { homeDir } from '../config.ts'
import { HttpError, readJson, readText, sendJson } from '../http.ts'
import { takeApiKey } from '../pipeline/api.ts'
import type { Cloud } from '../server.ts'
import { Accounts } from './accounts.ts'
import { fileDb } from './file.ts'
import { Ledger } from './ledger.ts'
import { LEGAL, legalBlanks, legalPage, pageHeaders } from './pages.ts'
import { LONGEST_RECORDING, TOO_LONG } from './plans.ts'
import { SettingsError, hideSecrets, readSettings as readAccountSettings, type SettingsReport } from './settings.ts'
import { liveKeys, type Fetch, type Keys } from './signin.ts'

export { SettingsError } from './settings.ts'

export interface CloudOptions {
  /** Stops and deletes every video of somebody who deletes their account. */
  forgetUser: (userId: string) => void
  /** For tests. */
  env?: NodeJS.ProcessEnv
  file?: string
  fetch?: Fetch
  keys?: Keys
  blanks?: string[]
}

export interface CloudStudio extends Cloud {
  ledger: Ledger
  /** Tells Apple and RevenueCat about people who left, when they didn't answer the first time. */
  tidyUp(): Promise<void>
  close(): void
}

/** The settings of the accounts, and the key this studio asks Claude with. */
export function readSettings(env: NodeJS.ProcessEnv = process.env): SettingsReport {
  const r = readAccountSettings(env)
  if (!takeApiKey(env)) (r.settings.testAccounts ? r.notes : r.wrong).push('ANTHROPIC_API_KEY is missing. Claude can’t edit any video without it. It comes from the Claude Console, not from a Claude plan.')
  return r
}

export async function makeCloud(o: CloudOptions): Promise<CloudStudio> {
  const env = o.env ?? process.env
  const { settings: s, wrong, notes } = readSettings(env)
  if (wrong.length) throw new SettingsError(`The cloud studio can’t start yet:\n${wrong.map(w => `  - ${w}`).join('\n')}\nSee docs/cloud.md.`)
  const blanks = o.blanks ?? legalBlanks()
  if (blanks.length) {
    const what = `docs/privacy.md and docs/terms.md still have blanks (${blanks.join(', ')}). Fill them in and run node docs/legal.mjs.`
    if (env.NODE_ENV === 'production') throw new SettingsError(`The cloud studio can’t start yet:\n  - ${what}`)
    notes.push(what)
  }
  for (const n of notes) console.log(`Note: ${n}`)
  hideSecrets(env)

  const ledger = new Ledger(fileDb(o.file ?? join(homeDir(), 'cloud.db')))
  const accounts = new Accounts({
    settings: s, ledger, fetch: o.fetch ?? fetch, keys: o.keys ?? liveKeys(), forgetUser: o.forgetUser,
    keepReport: r => appendFileSync(join(homeDir(), 'reports.jsonl'), `${JSON.stringify(r)}\n`, { mode: 0o600 }),
  })

  /** Who is asking. Behind a host's own proxy every visitor would otherwise look like the same address. */
  const address = (req: IncomingMessage): string => {
    const told = s.addressHeader ? req.headers[s.addressHeader] : undefined
    return told ? String(told).split(',').pop()!.trim() : clientOf(req)
  }
  const userOf = (req: IncomingMessage) => accounts.userOf(req.headers.authorization)
  const body = (req: IncomingMessage) => readJson<Record<string, unknown>>(req)

  const calls: Record<string, (req: IncomingMessage) => unknown> = {
    'POST /v1/auth/apple': async req => accounts.apple(await body(req), address(req)),
    'POST /v1/auth/google': async req => accounts.google(await body(req), address(req)),
    'POST /v1/auth/test': async req => accounts.test(await body(req), address(req)),
    'POST /v1/reports': async req => (accounts.report(await body(req), address(req)), { ok: true }),
    'GET /v1/me': req => accounts.me(userOf(req)),
    'POST /v1/credits/sync': req => accounts.sync(userOf(req)),
    'DELETE /v1/me': req => {
      accounts.leave(userOf(req))
      setImmediate(() => void accounts.tidyUp())
      return { ok: true }
    },
    'POST /webhooks/revenuecat': async req => {
      if (accounts.hook(await readText(req, 512 * 1024), req.headers.authorization ?? '', String(req.headers['x-revenuecat-webhook-signature'] ?? ''), address(req))) setImmediate(() => void accounts.tidyUp())
      return { ok: true }
    },
  }

  const timer = setInterval(() => void accounts.tidyUp(), 3600_000)
  timer.unref()

  return {
    ledger,
    userOf,
    async route(req: IncomingMessage, res: ServerResponse, path: string) {
      const page = req.method === 'GET' ? LEGAL[path] : undefined
      if (page) {
        res.writeHead(200, pageHeaders).end(legalPage(page))
        return true
      }
      const call = calls[`${req.method} ${path}`]
      if (!call) return false
      try {
        sendJson(res, 200, await call(req))
      } catch (err) {
        if (err instanceof HttpError && err.status === 429) res.setHeader('retry-after', '60')
        throw err
      }
      return true
    },
    canPay: user => accounts.canPay(user),
    longest: { seconds: LONGEST_RECORDING, message: TOO_LONG },
    charge: (user, videoId) => accounts.charge(user, videoId),
    refund: (user, videoId) => accounts.refund(user, videoId),
    tidyUp: () => accounts.tidyUp(),
    close() {
      clearInterval(timer)
      ledger.close()
    },
  }
}
