// Every setting of the accounts, and what is missing, in plain words. docs/cloud.md says where to get each one. The studio at
// Cloudflare reads the same ones and a few of its own (cloudflare/src/settings.ts).
import { existsSync, readFileSync } from 'node:fs'
import { PRICES, knownModel } from './models.ts'

export interface Settings {
  production: boolean
  /** Turns the made-up accounts on, for testing on a simulator. */
  testAccounts: boolean
  /** Counts purchases that weren't paid with real money. */
  allowSandbox: boolean
  /** Locks the Apple tokens in the database. */
  secret: string
  revenuecat: { url: string; key: string; canDelete: boolean; webhookAuth: string; webhookSecret: string }
  apple: { bundleIds: string[]; teamId: string; keyId: string; privateKey: string }
  google: { clientIds: string[] }
  /** The header in which the host in front of us puts the visitor's address. */
  addressHeader: string
}

/** A start that can't work. The message is meant to be read by the person starting the studio. */
export class SettingsError extends Error {}

const list = (v: string) => v.split(',').map(s => s.trim()).filter(Boolean)

export interface SettingsReport {
  settings: Settings
  /** The studio must not start with these. */
  wrong: string[]
  /** Works, but something is off or can't be used. */
  notes: string[]
}

export function readSettings(env: NodeJS.ProcessEnv = process.env): SettingsReport {
  const get = (name: string) => env[name]?.trim() ?? ''
  const on = (name: string) => get(name) === '1'
  const wrong: string[] = []
  const notes: string[] = []

  const production = get('NODE_ENV') === 'production'
  const testAccounts = on('YAPPERBOARD_TEST_ACCOUNTS')
  const allowSandbox = on('YAPPERBOARD_ALLOW_SANDBOX')
  if (testAccounts && production) wrong.push('YAPPERBOARD_TEST_ACCOUNTS is on while NODE_ENV is production. Anybody could then sign in without an account. Remove one of the two.')
  if (allowSandbox && production) notes.push('YAPPERBOARD_ALLOW_SANDBOX is on: App Store and Play sandbox purchases give real videos away. Only for the days of the store review.')

  // While testing, a missing setting only switches one thing off. Live, it stops the start.
  const need = (name: string, why: string): string => {
    const v = get(name)
    if (!v) (testAccounts ? notes : wrong).push(`${name} is missing. ${why}`)
    return v
  }

  for (const [name, model] of [['YAPPERBOARD_MODEL', get('YAPPERBOARD_MODEL')], ['YAPPERBOARD_SCENE_MODEL', get('YAPPERBOARD_SCENE_MODEL')], ['YAPPERBOARD_QUICK_MODEL', get('YAPPERBOARD_QUICK_MODEL')]])
    try {
      if (model) knownModel(model)
    } catch {
      wrong.push(`${name} is ${model}, and its price isn’t known here, so its spending can’t be limited. Use one of: ${Object.keys(PRICES).join(', ')}.`)
    }
  const cap = get('YAPPERBOARD_MAX_USD')
  if (cap && !(Number(cap) > 0)) wrong.push(`YAPPERBOARD_MAX_USD must be an amount in dollars, like 1.25. It is “${cap}”.`)

  const secret = need('YAPPERBOARD_SECRET', 'It locks the Apple sign-in tokens in the database. Make one with: openssl rand -hex 32')
  if (secret && secret.length < 32) wrong.push('YAPPERBOARD_SECRET is too short. Make one with: openssl rand -hex 32')

  const testKey = allowSandbox && !production ? get('REVENUECAT_TEST_KEY') : ''
  const rcSecret = testKey && !get('REVENUECAT_SECRET_KEY') ? '' : need('REVENUECAT_SECRET_KEY', 'Without it the studio can’t see what people bought.')
  if (rcSecret && !rcSecret.startsWith('sk_')) wrong.push('REVENUECAT_SECRET_KEY should start with sk_. The keys that start with appl_, goog_ or test_ belong in the app.')
  const webhookAuth = need('REVENUECAT_WEBHOOK_AUTH', 'It is the Authorization value you typed in RevenueCat’s webhook settings. Without it nobody hears about refunds.')
  if (webhookAuth && webhookAuth.length < 20) wrong.push('REVENUECAT_WEBHOOK_AUTH is too easy to guess. Use at least 20 characters.')
  const webhookSecret = get('REVENUECAT_WEBHOOK_SECRET')
  if (!webhookSecret && production) notes.push('REVENUECAT_WEBHOOK_SECRET is not set, so webhooks are only checked by their Authorization value.')

  const bundleIds = list(get('APPLE_BUNDLE_ID'))
  const clientIds = list(get('GOOGLE_CLIENT_IDS'))
  if (!bundleIds.length && !clientIds.length && !testAccounts) wrong.push('Nobody can sign in. Set APPLE_BUNDLE_ID for iPhone and GOOGLE_CLIENT_IDS for Android.')
  else {
    if (!bundleIds.length) notes.push('APPLE_BUNDLE_ID is not set, so Sign in with Apple is off.')
    if (!clientIds.length) notes.push('GOOGLE_CLIENT_IDS is not set, so signing in with Google is off.')
  }
  let privateKey = get('APPLE_PRIVATE_KEY').replaceAll('\\n', '\n')
  const keyFile = get('APPLE_PRIVATE_KEY_FILE')
  if (!privateKey && keyFile) {
    if (existsSync(keyFile)) privateKey = readFileSync(keyFile, 'utf8')
    else wrong.push(`APPLE_PRIVATE_KEY_FILE points to ${keyFile}, and there is no file there.`)
  }
  const teamId = get('APPLE_TEAM_ID')
  const keyId = get('APPLE_KEY_ID')
  if (bundleIds.length) {
    const gone = [!teamId && 'APPLE_TEAM_ID', !keyId && 'APPLE_KEY_ID', !privateKey && 'APPLE_PRIVATE_KEY'].filter(Boolean)
    if (gone.length) (testAccounts ? notes : wrong).push(`${gone.join(', ')} missing. Apple wants its sign-in to end when somebody deletes their account, and that needs this key.`)
    if (privateKey && !privateKey.includes('BEGIN PRIVATE KEY')) wrong.push('APPLE_PRIVATE_KEY is not a .p8 key. It starts with -----BEGIN PRIVATE KEY-----.')
  }

  return {
    wrong,
    notes,
    settings: {
      production,
      testAccounts,
      allowSandbox,
      secret,
      revenuecat: { url: get('REVENUECAT_URL') || 'https://api.revenuecat.com', key: rcSecret || testKey, canDelete: !!rcSecret, webhookAuth, webhookSecret },
      apple: { bundleIds, teamId, keyId, privateKey },
      google: { clientIds },
      addressHeader: get('YAPPERBOARD_ADDRESS_HEADER').toLowerCase(),
    },
  }
}

/** The programs we start (Chrome, ffmpeg, Whisper) open files from strangers. They never get to see our keys. */
export function hideSecrets(env: NodeJS.ProcessEnv = process.env): void {
  for (const name of Object.keys(env)) if (/^(REVENUECAT_|APPLE_|GOOGLE_|YAPPERBOARD_SECRET$|ANTHROPIC_(API_KEY|AUTH_TOKEN)$)/.test(name)) delete env[name]
}
