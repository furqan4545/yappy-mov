// The paid studio end to end over real HTTP: signing in, buying, paying for videos, refunds and leaving.
// Apple, Google and RevenueCat are stand-ins; the keys and signatures are real.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, createHmac, generateKeyPairSync, type webcrypto } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test, type TestContext } from 'node:test'
import { SignJWT, createLocalJWKSet, exportJWK, exportPKCS8, generateKeyPair, type JWTVerifyGetKey } from 'jose'

process.env.YAPPERBOARD_HOME = mkdtempSync(join(tmpdir(), 'yap-cloud-'))
const { setCloud } = await import('../src/config.ts')
setCloud(true)
const { makeCloud, readSettings, SettingsError } = await import('../src/cloud/index.ts')
const { Ledger } = await import('../src/cloud/ledger.ts')
const { fileDb } = await import('../src/cloud/file.ts')
const { takeEvent } = await import('../src/cloud/revenuecat.ts')
const { LONGEST_RECORDING } = await import('../src/cloud/plans.ts')
const { seal, unseal } = await import('../src/cloud/signin.ts')
const { bill, makeServer } = await import('../src/server.ts')
const { Store } = await import('../src/store.ts')
const { SPEED } = await import('../src/pipeline/finish.ts')
type CryptoKey = webcrypto.CryptoKey
type Studio = Awaited<ReturnType<typeof makeCloud>>

const HOOK = 'Bearer a-long-value-nobody-guesses'
const SIGNING = 'whsec_test'
const APP = 'com.example.yapperboard'
const WEB = 'web.apps.googleusercontent.com'

let applePrivate: CryptoKey
let keys: { apple: JWTVerifyGetKey; google: JWTVerifyGetKey }
let p8 = ''
/** What RevenueCat would say, and everything we asked other services. */
const bought: Record<string, Record<string, object[]>> = {}
const subscribed: Record<string, Record<string, object>> = {}
const asked: { method: string; url: string; body: string; auth: string }[] = []
let down = false
const others = (async (url: string | URL | Request, o?: RequestInit) => {
  asked.push({ method: o?.method ?? 'GET', url: String(url), body: String(o?.body ?? ''), auth: (o?.headers as Record<string, string>)?.authorization ?? '' })
  if (down) throw new TypeError('fetch failed')
  if (String(url).endsWith('/auth/token')) return Response.json({ refresh_token: 'apple-refresh-1' })
  if (String(url).endsWith('/auth/revoke')) return new Response('')
  const user = decodeURIComponent(String(url).split('/').pop()!)
  return Response.json(o?.method === 'DELETE' ? { deleted: true } : { request_date_ms: Date.now(), subscriber: { non_subscriptions: bought[user] ?? {}, subscriptions: subscribed[user] ?? {} } })
}) as typeof fetch

const live = (more: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  NODE_ENV: 'production', ANTHROPIC_API_KEY: 'sk-ant-x', YAPPERBOARD_SECRET: 's'.repeat(40), REVENUECAT_SECRET_KEY: 'sk_x', REVENUECAT_WEBHOOK_AUTH: HOOK, REVENUECAT_WEBHOOK_SECRET: SIGNING,
  APPLE_BUNDLE_ID: APP, APPLE_TEAM_ID: 'TEAM', APPLE_KEY_ID: 'KEY', APPLE_PRIVATE_KEY: p8.replaceAll('\n', '\\n'), GOOGLE_CLIENT_IDS: `${WEB}, ios.apps.googleusercontent.com`, ...more,
})

interface Running {
  cloud: Studio
  url: string
  store: InstanceType<typeof Store>
  forgotten: string[]
  stop(): void
}
const open: Running[] = []
async function run(env: NodeJS.ProcessEnv): Promise<Running> {
  const store = new Store()
  const forgotten: string[] = []
  const cloud = await makeCloud({
    env, file: ':memory:', fetch: others, keys, blanks: [],
    forgetUser: user => {
      forgotten.push(user)
      for (const v of store.list(user)) store.remove(v.id)
    },
  })
  const runner = { add: (id: string) => void store.update(id, { state: 'queued' }), cancel() {}, busy: false }
  const server = makeServer({ store, runner: runner as never, token: '', cloud })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const r = { cloud, store, forgotten, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, stop: () => (server.closeAllConnections(), server.close(), cloud.close()) }
  open.push(r)
  return r
}
const quiet = { log: console.log, error: console.error }
before(async () => {
  console.log = console.error = () => {}
  const pair = await generateKeyPair('RS256')
  applePrivate = pair.privateKey as CryptoKey
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k', alg: 'RS256' }] })
  keys = { apple: jwks, google: jwks }
  p8 = await exportPKCS8((await generateKeyPair('ES256', { extractable: true })).privateKey)
})
after(() => {
  Object.assign(console, quiet)
  for (const r of open) r.stop()
})

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const idToken = (iss: string, aud: string, more: object = {}, o: { sub?: string; exp?: string; key?: CryptoKey } = {}) =>
  new SignJWT({ ...more }).setProtectedHeader({ alg: 'RS256', kid: 'k' }).setSubject(o.sub ?? 'person-1').setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime(o.exp ?? '5m').sign(o.key ?? applePrivate)
const ask = async (r: Running, method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) => {
  const res = await fetch(r.url + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
  return { status: res.status, body: (await res.json()) as Record<string, any> }
}
let nonces = 0
const withApple = async (r: Running, sub = 'person-1') => {
  const rawNonce = `nonce-number-${++nonces}-aaaa`
  return ask(r, 'POST', '/v1/auth/apple', { identityToken: await idToken('https://appleid.apple.com', APP, { nonce: sha(rawNonce) }, { sub }), authorizationCode: 'code-1', rawNonce })
}
const hook = (r: Running, event: object, o: { auth?: string; sign?: string; at?: number } = {}) => {
  const raw = JSON.stringify({ api_version: '1.0', event })
  const t = Math.floor((o.at ?? Date.now()) / 1000)
  return ask(r, 'POST', '/webhooks/revenuecat', raw, undefined, { authorization: o.auth ?? HOOK, 'x-revenuecat-webhook-signature': `t=${t},v1=${createHmac('sha256', o.sign ?? SIGNING).update(`${t}.${raw}`).digest('hex')}` })
}
const sale = (user: string, more: object = {}) => ({ id: 'e1', type: 'NON_RENEWING_PURCHASE', product_id: 'videos_40', transaction_id: '2000000123', store: 'APP_STORE', environment: 'PRODUCTION', app_user_id: user, purchased_at_ms: 1798000000500, ...more })

test('signs in with Apple, and with nothing that only looks like it', async () => {
  const r = await run(live())
  const ok = await withApple(r)
  assert.equal(ok.status, 200)
  assert.deepEqual(Object.keys(ok.body).sort(), ['bought', 'credits', 'monthly', 'owed', 'token', 'userId'])
  assert.equal(ok.body.credits, 0)
  assert.equal((await withApple(r)).body.userId, ok.body.userId, 'the same person comes back to the same account')
  assert.notEqual((await withApple(r, 'person-2')).body.userId, ok.body.userId)
  assert.deepEqual((await ask(r, 'GET', '/v1/me', undefined, ok.body.token)).body, { userId: ok.body.userId, credits: 0, bought: 0, owed: 0, monthly: null })

  const rawNonce = 'another-raw-nonce-1'
  const nonce = sha(rawNonce)
  const apple = 'https://appleid.apple.com'
  const stranger = (await generateKeyPair('RS256')).privateKey as CryptoKey
  const bad: [string, object][] = [
    ['another app', { identityToken: await idToken(apple, 'com.other', { nonce }), rawNonce }],
    ['another sender', { identityToken: await idToken('https://accounts.google.com', APP, { nonce }), rawNonce }],
    ['an old token', { identityToken: await idToken(apple, APP, { nonce }, { exp: '-1m' }), rawNonce }],
    ['another nonce', { identityToken: await idToken(apple, APP, { nonce }), rawNonce: 'not-the-same-nonce' }],
    ['no nonce', { identityToken: await idToken(apple, APP) }],
    ['another key', { identityToken: await idToken(apple, APP, { nonce }, { key: stranger }), rawNonce }],
    ['not a token', { identityToken: 'x.y.z', rawNonce }],
    ['nothing', {}],
  ]
  for (const [what, body] of bad) {
    const a = await ask(r, 'POST', '/v1/auth/apple', body)
    assert.equal(a.status, 401, what)
    assert.equal(a.body.error, 'sign_in', what)
    assert.ok(a.body.message, what)
  }
  const once = { identityToken: await idToken(apple, APP, { nonce }), rawNonce }
  assert.equal((await ask(r, 'POST', '/v1/auth/apple', once)).status, 200)
  assert.equal((await ask(r, 'POST', '/v1/auth/apple', once)).status, 401, 'a sign-in works once')
})

test('signs in with Google for any of our client ids', async () => {
  const r = await run(live())
  for (const [iss, aud, status] of [['https://accounts.google.com', WEB, 200], ['accounts.google.com', 'ios.apps.googleusercontent.com', 200], ['https://accounts.google.com', 'someone-else', 401]] as const)
    assert.equal((await ask(r, 'POST', '/v1/auth/google', { idToken: await idToken(iss, aud) })).status, status)
})

test('a session is a secret only the phone knows', async () => {
  const r = await run(live())
  const { token } = (await withApple(r)).body
  for (const t of [undefined, 'x'.repeat(43), `${token}x`]) {
    const a = await ask(r, 'GET', '/v1/me', undefined, t)
    assert.deepEqual([a.status, a.body.error], [401, 'sign_in'])
  }
  assert.equal((await ask(r, 'GET', '/v1/videos', undefined, 'x'.repeat(43))).status, 401)
})

test('counts a purchase once, whoever tells it first and however often', async () => {
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  const credits = async () => (await ask(r, 'GET', '/v1/me', undefined, token)).body.credits
  assert.equal((await hook(r, sale(userId))).status, 200)
  await hook(r, sale(userId))
  await hook(r, sale(userId, { id: 'e2' }))
  assert.equal(await credits(), 40)
  bought[userId] = {
    videos_40: [
      { id: 'a', store: 'app_store', store_transaction_id: 2000000123, is_sandbox: false, purchase_date: '2026-12-23T04:26:40Z' },
      { id: 'b', store: 'app_store', store_transaction_id: '2000000124', is_sandbox: false, purchase_date: '2026-12-23T05:00:00Z' },
    ],
    something_else: [{ id: 'c', store: 'app_store', store_transaction_id: '9', is_sandbox: false }],
  }
  assert.deepEqual((await ask(r, 'POST', '/v1/credits/sync', {}, token)).body, { credits: 80, bought: 80, owed: 0, monthly: null })
  assert.equal(asked.at(-1)!.auth, 'Bearer sk_x')
  await hook(r, sale(userId, { id: 'e3', transaction_id: '2000000124' }))
  assert.equal(await credits(), 80)
  // Should a store ever use two numbers for one purchase, the moment gives it away.
  await hook(r, sale(userId, { id: 'e4', transaction_id: 'another', purchased_at_ms: Date.parse('2026-12-23T05:00:00Z') + 400 }))
  assert.equal(await credits(), 80)
  // Restored on a second account: what was bought once stays where it was bought, and doesn't come twice.
  const second = (await withApple(r, 'person-2')).body
  bought[second.userId] = bought[userId]!
  assert.deepEqual((await ask(r, 'POST', '/v1/credits/sync', {}, second.token)).body.credits, 0)
})

test('takes credits back when the store gives the money back, in any order', async () => {
  const r = await run(live())
  const { userId } = (await withApple(r)).body
  await hook(r, sale(userId))
  await hook(r, sale(userId, { id: 'c1', type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT' }))
  await hook(r, sale(userId, { id: 'c1', type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT' }))
  assert.equal(r.cloud.ledger.balance(userId), 0)
  await hook(r, sale(userId, { id: 'c2', type: 'REFUND_REVERSED' }))
  await hook(r, sale(userId, { id: 'c3', type: 'REFUND_REVERSED' }))
  assert.equal(r.cloud.ledger.balance(userId), 40)
  await hook(r, sale(userId, { id: 'c4', type: 'CANCELLATION', transaction_id: 'late', purchased_at_ms: 1 }))
  await hook(r, sale(userId, { id: 'c5', transaction_id: 'late', purchased_at_ms: 1 }))
  assert.equal(r.cloud.ledger.balance(userId), 40, 'the refund came before the purchase')
  // Already used up: the account goes below zero, the phone just sees none.
  const other = (await withApple(r, 'person-2')).body
  await hook(r, sale(other.userId, { transaction_id: 'u1' }))
  r.cloud.charge(other.userId, 'video-aaaa')
  await hook(r, sale(other.userId, { transaction_id: 'u1', type: 'CANCELLATION' }))
  assert.equal(r.cloud.ledger.balance(other.userId), -1)
  assert.deepEqual((await ask(r, 'GET', '/v1/me', undefined, other.token)).body, { userId: other.userId, credits: 0, bought: 0, owed: 1, monthly: null })
})

test('believes only RevenueCat', async () => {
  const r = await run(live())
  const { userId } = (await withApple(r)).body
  assert.equal((await hook(r, sale(userId), { auth: 'Bearer wrong' })).status, 401)
  assert.equal((await hook(r, sale(userId), { sign: 'wrong' })).status, 401)
  assert.equal((await hook(r, sale(userId), { at: Date.now() - 10 * 60_000 })).status, 401, 'an old signature')
  assert.equal((await ask(r, 'POST', '/webhooks/revenuecat', { event: sale(userId) }, undefined, { authorization: HOOK })).status, 401, 'no signature')
  assert.equal(r.cloud.ledger.balance(userId), 0)
  assert.equal((await hook(r, { id: 't', type: 'TEST' })).status, 200)
  assert.equal((await hook(r, sale('nobody'))).status, 200)
  // The event may name an older id of the same person.
  await hook(r, sale('$RCAnonymousID:1', { aliases: ['x', userId] }))
  assert.equal(r.cloud.ledger.balance(userId), 40)
})

test('play money buys nothing in the live studio', async () => {
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  await hook(r, sale(userId, { environment: 'SANDBOX' }))
  await hook(r, sale(userId, { store: 'TEST_STORE', environment: 'SANDBOX', transaction_id: 'x' }))
  await hook(r, sale(userId, { store: 'TEST_STORE', transaction_id: 'y' }))
  bought[userId] = { videos_40: [{ store: 'test_store', store_transaction_id: 'z', is_sandbox: true }, { store: 'app_store', store_transaction_id: 'q', is_sandbox: true }] }
  assert.equal((await ask(r, 'POST', '/v1/credits/sync', {}, token)).body.credits, 0)
  // For the store review: the stores' own sandboxes count, RevenueCat's Test Store still doesn't.
  const review = await run(live({ YAPPERBOARD_ALLOW_SANDBOX: '1' }))
  const me = (await withApple(review)).body
  bought[me.userId] = bought[userId]!
  assert.equal((await ask(review, 'POST', '/v1/credits/sync', {}, me.token)).body.credits, 40)
})

// The monthly plan. The clock is moved by hand, everything else is real.

const DAY = 86_400_000
const HOUR = 3_600_000
/** The first month begins. Every month here has 30 days. */
const START = Date.parse('2027-01-05T10:00:00Z')
const begins = (n: number) => START + 30 * DAY * n
const clockOf = (t: TestContext, at = START) => {
  t.mock.timers.enable({ apis: ['Date'], now: at })
  return (to: number) => t.mock.timers.setTime(to)
}
/** The payment for month n, as the webhook tells it. */
const paid = (user: string, n: number, more: object = {}) => ({ id: `m${n}`, type: n ? 'RENEWAL' : 'INITIAL_PURCHASE', product_id: 'monthly_20', transaction_id: `90${n}`, original_transaction_id: '900', store: 'APP_STORE', environment: 'PRODUCTION', period_type: 'NORMAL', is_family_share: false, app_user_id: user, purchased_at_ms: begins(n), expiration_at_ms: begins(n + 1), event_timestamp_ms: begins(n), price: 12.99, ...more })
/** The same month in RevenueCat's own list of what somebody has. */
const listed = (n: number, more: object = {}) => ({ monthly_20: { store: 'app_store', store_transaction_id: 900 + n, purchase_date: new Date(begins(n)).toISOString(), expires_date: new Date(begins(n + 1)).toISOString(), original_purchase_date: new Date(START).toISOString(), is_sandbox: false, period_type: 'normal', ownership_type: 'PURCHASED', grace_period_expires_date: null, billing_issues_detected_at: null, unsubscribe_detected_at: null, refunded_at: null, auto_resume_date: null, ...more } })
const account = async (r: Running, token: string) => (await ask(r, 'GET', '/v1/me', undefined, token)).body
/** Makes this many videos. */
const use = (r: Running, user: string, name: string, n: number) => {
  for (let k = 0; k < n; k++) r.cloud.charge(user, `${name}-${k}`)
}

test('a month brings 20 videos, they are used before the bought ones, and what is left is gone when the next 20 come', async t => {
  const to = clockOf(t)
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  await hook(r, paid(userId, 0))
  await hook(r, paid(userId, 0))
  await hook(r, sale(userId))
  assert.deepEqual(await account(r, token), { userId, credits: 60, bought: 40, owed: 0, monthly: { left: 20, of: 20, ends: begins(1), state: 'on' } })
  use(r, userId, 'jan', 3)
  assert.deepEqual([(await account(r, token)).monthly.left, (await account(r, token)).bought], [17, 40])

  // Apple takes the money up to a day before the month begins. Until then the new videos don't count.
  to(begins(1) - 20 * HOUR)
  await hook(r, paid(userId, 1, { event_timestamp_ms: Date.now() }))
  assert.equal((await account(r, token)).credits, 57)
  to(begins(1) + 1000)
  assert.deepEqual(await account(r, token), { userId, credits: 60, bought: 40, owed: 0, monthly: { left: 20, of: 20, ends: begins(2), state: 'on' } })

  use(r, userId, 'feb', 21)
  assert.deepEqual([(await account(r, token)).monthly.left, (await account(r, token)).bought], [0, 39])
  // Each goes back to where it came from.
  r.cloud.refund(userId, 'feb-20')
  r.cloud.refund(userId, 'feb-5')
  r.cloud.refund(userId, 'feb-5')
  assert.deepEqual([(await account(r, token)).monthly.left, (await account(r, token)).bought], [1, 40])
})

test('the phone tells it first, the webhook later: a month counts once, also from Google', async t => {
  clockOf(t)
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  const sync = async () => (await ask(r, 'POST', '/v1/credits/sync', {}, token)).body.credits
  subscribed[userId] = listed(0)
  assert.deepEqual([await sync(), await sync()], [20, 20])
  await hook(r, paid(userId, 0))
  // The same payment under another number.
  await hook(r, paid(userId, 0, { transaction_id: 'other', purchased_at_ms: START + 700 }))
  assert.equal(await sync(), 20)

  // Google's webhook names the base plan too, RevenueCat's list doesn't.
  const g = (await withApple(r, 'person-2')).body
  await hook(r, paid(g.userId, 0, { store: 'PLAY_STORE', product_id: 'monthly_20:monthly', transaction_id: 'GPA.1-2-3' }))
  subscribed[g.userId] = listed(0, { store: 'play_store', store_transaction_id: 'GPA.1-2-3' })
  assert.equal((await ask(r, 'POST', '/v1/credits/sync', {}, g.token)).body.credits, 20)
})

test('cancelled: what is left stays until the month is over, and not longer', async t => {
  const to = clockOf(t)
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  await hook(r, paid(userId, 0))
  to(START + 3 * DAY)
  await hook(r, paid(userId, 0, { id: 'x1', type: 'CANCELLATION', cancel_reason: 'UNSUBSCRIBE', price: 0, event_timestamp_ms: Date.now() }))
  assert.deepEqual((await account(r, token)).monthly, { left: 20, of: 20, ends: begins(1), state: 'off' })
  // Changed their mind. The news of cancelling comes once more, late: it is old.
  await hook(r, paid(userId, 0, { id: 'x2', type: 'UNCANCELLATION', price: 0, event_timestamp_ms: Date.now() + 5000 }))
  await hook(r, paid(userId, 0, { id: 'x1', type: 'CANCELLATION', cancel_reason: 'UNSUBSCRIBE', price: 0, event_timestamp_ms: Date.now() }))
  assert.equal((await account(r, token)).monthly.state, 'on')
  await hook(r, paid(userId, 0, { id: 'x3', type: 'CANCELLATION', cancel_reason: 'UNSUBSCRIBE', price: 0, event_timestamp_ms: Date.now() + 9000 }))
  to(begins(1) - 1000)
  assert.equal((await account(r, token)).credits, 20)
  // The store gives them a day more. It is the same month, only longer.
  await hook(r, paid(userId, 0, { id: 'x4', type: 'SUBSCRIPTION_EXTENDED', price: 0, expiration_at_ms: begins(1) + DAY, event_timestamp_ms: Date.now() }))
  assert.deepEqual((await account(r, token)).monthly, { left: 20, of: 20, ends: begins(1) + DAY, state: 'off' })
  to(begins(1) + DAY)
  assert.deepEqual(await account(r, token), { userId, credits: 0, bought: 0, owed: 0, monthly: null })
})

test('the next payment is late or fails: nothing is lost, and nothing is given before it is paid', async t => {
  const to = clockOf(t)
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  await hook(r, paid(userId, 0))
  use(r, userId, 'jan', 15)
  // The month is over and the news of the next one isn't here yet.
  to(begins(1) + HOUR)
  subscribed[userId] = listed(0)
  assert.equal((await account(r, token)).credits, 5, 'what is left stays until the next 20 come')
  // The store can't get its money and lets them go on for 16 days. Google may already name the order that isn't paid.
  const grace = begins(1) + 16 * DAY
  await hook(r, paid(userId, 0, { id: 'b1', type: 'BILLING_ISSUE', price: 0, grace_period_expiration_at_ms: grace, event_timestamp_ms: Date.now() }))
  await hook(r, paid(userId, 0, { id: 'b2', type: 'CANCELLATION', cancel_reason: 'BILLING_ERROR', price: 0, event_timestamp_ms: Date.now() }))
  subscribed[userId] = listed(1, { store_transaction_id: 'not-paid', expires_date: new Date(grace).toISOString(), billing_issues_detected_at: new Date().toISOString() })
  to(begins(1) + 10 * DAY)
  assert.equal((await ask(r, 'POST', '/v1/credits/sync', {}, token)).body.credits, 5)
  assert.deepEqual((await account(r, token)).monthly, { left: 5, of: 20, ends: begins(1), state: 'trouble' })
  // Paid after all. The month begins when it should have.
  await hook(r, paid(userId, 1, { event_timestamp_ms: Date.now() }))
  assert.deepEqual((await account(r, token)).monthly, { left: 20, of: 20, ends: begins(2), state: 'on' })
  assert.equal((await account(r, token)).credits, 20)

  // Without such days, and without a payment, it is over.
  to(begins(2) + 1000)
  await hook(r, paid(userId, 1, { id: 'b3', type: 'BILLING_ISSUE', price: 0, grace_period_expiration_at_ms: null, event_timestamp_ms: Date.now() }))
  await hook(r, paid(userId, 1, { id: 'b4', type: 'EXPIRATION', expiration_reason: 'BILLING_ERROR', price: 0, event_timestamp_ms: Date.now() }))
  subscribed[userId] = {}
  assert.deepEqual([(await account(r, token)).credits, (await account(r, token)).monthly], [0, null])
})

test('the webhook got lost: the studio notices that a month is late, and asks by itself', async t => {
  const to = clockOf(t)
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  await hook(r, paid(userId, 0))
  use(r, userId, 'jan', 20)
  to(begins(1) + 2 * HOUR)
  asked.length = 0
  down = true
  assert.equal((await account(r, token)).credits, 0, 'no answer: the phone still gets what we know')
  down = false
  subscribed[userId] = listed(1)
  await account(r, token)
  assert.equal(asked.length, 1, 'not at every call')
  to(begins(1) + 3 * HOUR)
  assert.equal((await account(r, token)).credits, 20)
  await account(r, token)
  assert.equal(asked.length, 2)
  await hook(r, paid(userId, 1))
  assert.equal((await account(r, token)).credits, 20)
})

test('a video that fails after its month is over can be used for 7 more days', async t => {
  const to = clockOf(t)
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  await hook(r, paid(userId, 0))
  use(r, userId, 'late', 2)
  await hook(r, paid(userId, 0, { id: 'x', type: 'CANCELLATION', cancel_reason: 'UNSUBSCRIBE', price: 0, event_timestamp_ms: START + 1 }))
  to(begins(1) + HOUR)
  assert.equal((await account(r, token)).credits, 0)
  r.cloud.refund(userId, 'late-0')
  r.cloud.refund(userId, 'late-0')
  assert.deepEqual([(await account(r, token)).credits, (await account(r, token)).monthly], [1, null])
  // Tried again and failed again: still that one video.
  r.cloud.charge(userId, 'late-0')
  assert.equal((await account(r, token)).credits, 0)
  r.cloud.refund(userId, 'late-0')
  to(begins(1) + 7 * DAY)
  assert.equal((await account(r, token)).credits, 1)
  // It goes before the new month's and before the bought ones, because it ends first.
  await hook(r, sale(userId))
  r.cloud.charge(userId, 'last-one')
  assert.equal((await account(r, token)).bought, 40)
  r.cloud.refund(userId, 'last-one')
  to(begins(1) + 7 * DAY + 2 * HOUR)
  assert.equal((await account(r, token)).credits, 40, 'over')
})

test('a video that fails minutes before the month ends isn’t lost either', async t => {
  const to = clockOf(t)
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  await hook(r, paid(userId, 0))
  use(r, userId, 'jan', 20)
  to(begins(1) - 2 * DAY)
  r.cloud.refund(userId, 'jan-0')
  to(begins(1) - 60_000)
  r.cloud.refund(userId, 'jan-1')
  assert.equal((await account(r, token)).credits, 2)
  to(begins(1) + 60_000)
  await hook(r, paid(userId, 1))
  assert.equal((await account(r, token)).credits, 21, 'the new 20, and the one that failed too late to be used')
  to(begins(1) + 8 * DAY)
  assert.equal((await account(r, token)).credits, 20)
})

test('a month is paid back: what is left goes, what was made is paid with the next videos, and all of it can be undone', async t => {
  const to = clockOf(t)
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  await hook(r, paid(userId, 0))
  use(r, userId, 'jan', 15)
  to(START + 5 * DAY)
  const back = paid(userId, 0, { id: 'c1', type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT', price: -12.99, event_timestamp_ms: Date.now() })
  await hook(r, back)
  await hook(r, back)
  const now = async () => (({ credits, bought, owed, monthly }) => [credits, bought, owed, monthly?.left])(await account(r, token) as any)
  assert.deepEqual(await now(), [0, 0, 15, 0])
  // One of the 15 was still being made, and fails. It isn't owed any more.
  r.cloud.refund(userId, 'jan-14')
  assert.deepEqual(await now(), [0, 0, 14, 0])
  await hook(r, sale(userId))
  assert.deepEqual(await now(), [26, 26, 0, 0])
  // And one more, after the bought ones have paid for it: it comes back as a bought one.
  r.cloud.refund(userId, 'jan-13')
  assert.deepEqual(await now(), [27, 27, 0, 0])
  // Apple takes its refund back. The news of the refund comes once more after that: it is old.
  to(START + 6 * DAY)
  await hook(r, paid(userId, 0, { id: 'c2', type: 'REFUND_REVERSED', event_timestamp_ms: Date.now() }))
  await hook(r, back)
  subscribed[userId] = listed(0, { refunded_at: new Date(START + 5 * DAY).toISOString() })
  await ask(r, 'POST', '/v1/credits/sync', {}, token)
  assert.deepEqual(await now(), [47, 42, 0, 5], '40 bought and 20 of the month, 13 of them used')

  // A debt is paid once, also with the videos of a month. The month after that is whole again.
  const m = (await withApple(r, 'person-2')).body
  await hook(r, sale(m.userId, { transaction_id: 'pack-2', event_timestamp_ms: Date.now() }))
  use(r, m.userId, 'made', 12)
  await hook(r, sale(m.userId, { transaction_id: 'pack-2', type: 'CANCELLATION', event_timestamp_ms: Date.now() }))
  assert.equal((await account(r, m.token)).owed, 12)
  await hook(r, paid(m.userId, 0, { transaction_id: 'm-0' }))
  assert.deepEqual([(await account(r, m.token)).credits, (await account(r, m.token)).owed], [8, 0])
  to(begins(1) + 1000)
  await hook(r, paid(m.userId, 1, { transaction_id: 'm-1' }))
  assert.equal((await account(r, m.token)).credits, 20)
})

test('the subscription moves to another account: what is left goes with it, once', async t => {
  const to = clockOf(t)
  const r = await run(live())
  const [a, b] = [(await withApple(r)).body, (await withApple(r, 'person-2')).body]
  await hook(r, paid(a.userId, 0))
  await hook(r, sale(a.userId))
  use(r, a.userId, 'jan', 6)
  const both = async () => [(await account(r, a.token)).credits, (await account(r, b.token)).credits]
  assert.deepEqual(await both(), [54, 0])
  // The webhook only says who. What it is stands in the list, and RevenueCat doesn't answer at first.
  subscribed[a.userId] = {}
  subscribed[b.userId] = listed(0)
  down = true
  assert.equal((await hook(r, { id: 't1', type: 'TRANSFER', event_timestamp_ms: Date.now(), transferred_from: [a.userId], transferred_to: [b.userId], store: 'APP_STORE', environment: 'PRODUCTION' })).status, 200)
  while (r.cloud.ledger.todos().some(x => !x.tries)) await new Promise(ok => setTimeout(ok, 5))
  assert.deepEqual(await both(), [54, 0])
  down = false
  await r.cloud.tidyUp()
  assert.deepEqual(await both(), [40, 14], 'what was bought once stays')
  assert.deepEqual([(await account(r, a.token)).monthly, (await account(r, b.token)).monthly.left], [null, 14])
  // Late news about the first account, and the phone asking again: nothing moves twice.
  await hook(r, paid(a.userId, 0))
  await ask(r, 'POST', '/v1/credits/sync', {}, b.token)
  assert.deepEqual(await both(), [40, 14])
  // One that was being made on the first account fails there, and is theirs.
  r.cloud.refund(a.userId, 'jan-5')
  assert.deepEqual(await both(), [41, 14])
  // The next month comes to the second one. And back again, with everything that is left.
  to(begins(1) + 25 * HOUR)
  await hook(r, paid(b.userId, 1))
  assert.deepEqual(await both(), [40, 20])
  use(r, b.userId, 'feb', 1)
  subscribed[a.userId] = listed(1)
  await ask(r, 'POST', '/v1/credits/sync', {}, a.token)
  assert.deepEqual(await both(), [59, 0])
})

test('no month without a payment of their own', async t => {
  clockOf(t)
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  for (const more of [{ period_type: 'TRIAL', price: 0 }, { is_family_share: true }, { environment: 'SANDBOX' }, { product_id: 'monthly_99' }, { type: 'PRODUCT_CHANGE', new_product_id: 'monthly_20' }, { type: 'UNCANCELLATION' }, { type: 'BILLING_ISSUE', grace_period_expiration_at_ms: begins(2) }, { type: 'SUBSCRIPTION_EXTENDED' }, { type: 'EXPIRATION' }, { type: 'TEMPORARY_ENTITLEMENT_GRANT' }])
    assert.equal((await hook(r, paid(userId, 0, more))).status, 200)
  for (const more of [{ period_type: 'trial' }, { ownership_type: 'FAMILY_SHARED' }, { is_sandbox: true }]) {
    subscribed[userId] = listed(0, more)
    assert.equal((await ask(r, 'POST', '/v1/credits/sync', {}, token)).body.credits, 0, JSON.stringify(more))
  }
  assert.deepEqual(r.cloud.ledger.history(userId).filter(h => h.delta), [])
})

test('the same news in any order, and as often as it likes, ends with the same videos', t => {
  clockOf(t, begins(2) + 5 * DAY)
  const { settings } = readSettings(live())
  const stories: [string, number, (user: string) => any[]][] = [
    ['paid three times, cancelled, and changed their mind', 60, u => [paid(u, 0), paid(u, 1), paid(u, 2),
      paid(u, 1, { type: 'CANCELLATION', cancel_reason: 'UNSUBSCRIBE', price: 0, event_timestamp_ms: begins(1) + DAY }), paid(u, 1, { type: 'UNCANCELLATION', price: 0, event_timestamp_ms: begins(1) + 2 * DAY }), sale(u, { event_timestamp_ms: 1 })]],
    ['the last month was paid back', 40, u => [paid(u, 1), paid(u, 2), paid(u, 2, { type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT', price: -12.99, event_timestamp_ms: begins(2) + DAY }), paid(u, 2, { type: 'EXPIRATION', price: 0, event_timestamp_ms: begins(2) + DAY + 1 }), sale(u, { event_timestamp_ms: 1 })]],
    ['paid back, and that was undone, for both', 60, u => [
      ...[paid(u, 2), sale(u, { event_timestamp_ms: begins(2) })],
      ...[paid(u, 2), sale(u)].flatMap(e => [{ ...e, type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT', event_timestamp_ms: begins(2) + DAY }, { ...e, type: 'REFUND_REVERSED', event_timestamp_ms: begins(2) + 2 * DAY }])]],
    ['a payment that failed and then worked', 20, u => [paid(u, 1), paid(u, 1, { type: 'BILLING_ISSUE', price: 0, grace_period_expiration_at_ms: begins(2) + 16 * DAY, event_timestamp_ms: begins(2) }), paid(u, 1, { type: 'CANCELLATION', cancel_reason: 'BILLING_ERROR', price: 0, event_timestamp_ms: begins(2) }), paid(u, 2, { event_timestamp_ms: begins(2) + 4 * DAY })]],
  ]
  let seed = 7
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (const [what, credits, story] of stories)
    for (let k = 0; k < 40; k++) {
      const ledger = new Ledger(fileDb(':memory:'))
      const { userId } = ledger.signIn('test', 'x')
      const news = story(userId)
      // Everything at least once, some of it again, in any order.
      const order = [...news, ...news.filter(() => random(2))].map(e => ({ e, at: random(1e6) })).sort((a, b) => a.at - b.at).map(x => x.e)
      for (const e of order) takeEvent(settings, ledger, e)
      assert.equal(ledger.balance(userId), credits, `${what}: ${order.map(e => `${e.type} ${e.transaction_id}`).join(', ')}`)
      ledger.close()
    }
})

test('whatever happens, no video is given twice or lost', t => {
  const to = clockOf(t)
  const { settings } = readSettings(live())
  let seed = 11
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let round = 0; round < 25; round++) {
    const db = fileDb(':memory:')
    const ledger = new Ledger(db)
    const users = ['a', 'b'].map(n => ledger.signIn('test', n).userId)
    const running: [string, string][] = []
    let now = START
    let paidFor = 0
    let made = 0
    let packs = 0
    let months = 0
    to(now)
    for (let step = 0; step < 120; step++) {
      now += random(2 * DAY)
      t.mock.timers.setTime(now)
      const user = users[random(2)]!
      const what = random(10)
      if (what === 0) {
        takeEvent(settings, ledger, sale(user, { transaction_id: `p${packs++}`, purchased_at_ms: now, event_timestamp_ms: now }))
        paidFor += 40
      } else if (what === 1) {
        takeEvent(settings, ledger, paid(user, 0, { transaction_id: `m${months++}`, purchased_at_ms: now, expiration_at_ms: now + 30 * DAY, event_timestamp_ms: now }))
        paidFor += 20
      } else if (what < 7) {
        const id = `v${round}-${step}`
        const before = ledger.balance(user)
        const ok = ledger.charge(user, id)
        assert.equal(ok, before > 0)
        assert.equal(ledger.balance(user), ok ? before - 1 : before)
        if (ok) running.push([user, id])
      } else if (running.length) {
        const [who, id] = running.splice(random(running.length), 1)[0]!
        if (what === 7) made++
        else {
          const before = ledger.balance(who)
          assert.ok(ledger.refund(who, id))
          assert.equal(ledger.balance(who), before + 1, 'what comes back can always be used')
        }
      }
      // Every line that moves something has its other half: what was paid for is what is there, being made, or done.
      const { sum } = db.rows('SELECT COALESCE(SUM(delta), 0) AS sum FROM ledger')[0] as { sum: number }
      assert.equal(sum, paidFor - made - running.length)
      assert.ok(users.reduce((n, u) => n + Math.max(0, ledger.balance(u)), 0) <= sum)
    }
    ledger.close()
  }
})

test('a recording for more than 2 minutes of video is refused before anything is sent or paid', async () => {
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  r.cloud.ledger.gift(userId, 1, 'test')
  const send = (id: string, seconds: number) => ask(r, 'POST', '/v1/videos', { id, styleChoice: 'auto', seconds, files: [{ name: 'voice.m4a', kind: 'voice', bytes: 4 }] }, token)
  assert.equal(LONGEST_RECORDING, 138)
  assert.ok(Math.round(LONGEST_RECORDING / SPEED) <= 120, 'played as fast as every film is, that is 2 minutes at most')
  const long = await send('long-video-1', 138.2)
  assert.deepEqual([long.status, long.body.error], [400, 'bad_length'])
  assert.match(long.body.message, /up to 2 minutes and 18 seconds/)
  assert.equal(r.store.list(userId).length, 0)
  assert.equal((await send('long-video-2', 138)).status, 200)
  assert.equal(r.cloud.ledger.balance(userId), 1)
})

test('one credit for one video: twice asked, tried again, stopped', async () => {
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
  const video = { id, styleChoice: 'auto', seconds: 12, files: [{ name: 'voice.m4a', kind: 'voice', bytes: 4 }] }
  const go = (what: string) => ask(r, 'POST', `/v1/videos/${id}/${what}`, {}, token)
  const upload = (vid: string, who: string) => fetch(`${r.url}/v1/videos/${vid}/files/voice.m4a`, { method: 'PUT', headers: { authorization: `Bearer ${who}` }, body: 'abcd' })
  // Without a credit nothing is even uploaded.
  const none = await ask(r, 'POST', '/v1/videos', video, token)
  assert.deepEqual([none.status, none.body.error], [402, 'no_credits'])
  assert.equal(r.store.list(userId).length, 0)

  // Two videos announced with one credit: the second can't start.
  const poor = (await withApple(r, 'person-3')).body
  r.cloud.ledger.gift(poor.userId, 1, 'test')
  for (const vid of ['poor-video-1', 'poor-video-2']) {
    assert.equal((await ask(r, 'POST', '/v1/videos', { ...video, id: vid }, poor.token)).status, 200)
    assert.equal((await upload(vid, poor.token)).status, 200)
  }
  assert.equal((await ask(r, 'POST', '/v1/videos/poor-video-1/start', {}, poor.token)).status, 200)
  assert.equal((await ask(r, 'POST', '/v1/videos/poor-video-2/start', {}, poor.token)).status, 402)
  assert.equal(r.store.get('poor-video-2')!.state, 'uploading')

  await hook(r, sale(userId))
  assert.equal((await ask(r, 'POST', '/v1/videos', video, token)).status, 200)
  assert.equal((await upload(id, token)).status, 200)
  const balance = () => r.cloud.ledger.balance(userId)
  await Promise.all([go('start'), go('start'), go('start')])
  assert.equal(balance(), 39)
  await go('cancel')
  await go('cancel')
  assert.equal(balance(), 40)
  await go('retry')
  await go('retry')
  assert.equal(balance(), 39)
  // What cli.ts does when the video didn't work.
  const this1 = bill(r.store.get(id)!)
  r.cloud.refund(userId, this1)
  r.cloud.refund(userId, this1)
  assert.equal(balance(), 40)
  r.cloud.charge(userId, this1)
  r.cloud.charge(userId, this1)
  assert.equal(balance(), 39)
  r.cloud.refund(userId, 'never-paid-for')
  assert.equal(balance(), 39)
  // Somebody else can't see it, start it, or ride on its credit.
  const other = (await withApple(r, 'person-2')).body
  assert.equal((await ask(r, 'GET', `/v1/videos/${id}`, undefined, other.token)).status, 404)
  assert.throws(() => r.cloud.charge(other.userId, id), /no videos left/)
})

test('the same id again is a new video, and costs a new credit', async () => {
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  r.cloud.ledger.gift(userId, 2, 'test')
  const id = 'again-and-again'
  const statuses: number[] = []
  for (let k = 0; k < 3; k++) {
    statuses.push((await ask(r, 'POST', '/v1/videos', { id, styleChoice: 'auto', seconds: 5, files: [{ name: 'voice.m4a', kind: 'voice', bytes: 4 }] }, token)).status)
    await fetch(`${r.url}/v1/videos/${id}/files/voice.m4a`, { method: 'PUT', headers: { authorization: `Bearer ${token}` }, body: 'abcd' })
    statuses.push((await ask(r, 'POST', `/v1/videos/${id}/start`, {}, token)).status)
    if (r.store.get(id)) r.store.update(id, { state: 'done' })
    await ask(r, 'DELETE', `/v1/videos/${id}`, undefined, token)
    await new Promise(ok => setTimeout(ok, 5))
  }
  assert.deepEqual(statuses, [200, 200, 200, 200, 402, 404])
  assert.equal(r.cloud.ledger.balance(userId), 0)
})

test('one account can’t fill the disk, not even by stopping every video', async () => {
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  r.cloud.ledger.gift(userId, 5, 'test')
  const big = (k: number, bytes = 390e6) => ({ id: `big-video-${k}`, styleChoice: 'auto', seconds: 12, files: [{ name: 'voice.m4a', kind: 'voice', bytes: 4 }, { name: 'own-1.mov', kind: 'video', bytes }] })
  const said: number[] = []
  for (let k = 0; k < 7; k++) {
    said.push((await ask(r, 'POST', '/v1/videos', big(k), token)).status)
    await ask(r, 'POST', `/v1/videos/big-video-${k}/cancel`, {}, token)
  }
  assert.deepEqual(said, [200, 200, 200, 200, 200, 413, 413])
  // Saying a file is small and then sending a big one doesn't work either.
  assert.equal((await ask(r, 'POST', '/v1/videos', big(8, 10), token)).status, 200)
  assert.equal((await fetch(`${r.url}/v1/videos/big-video-8/files/own-1.mov`, { method: 'PUT', headers: { authorization: `Bearer ${token}` }, body: 'x'.repeat(1000) })).status, 413)
})

test('two programs at once can’t spend the same credit', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'yap-ledger-')), 'cloud.db')
  const ledger = new Ledger(fileDb(file))
  const { userId } = ledger.signIn('test', 'racer')
  ledger.gift(userId, 5, 'test')
  const from = (f: string) => JSON.stringify(new URL(`../src/cloud/${f}`, import.meta.url).href)
  const code = `import { Ledger } from ${from('ledger.ts')}
    import { fileDb } from ${from('file.ts')}
    const l = new Ledger(fileDb(${JSON.stringify(file)})); let n = 0
    for (let k = 0; k < 40; k++) { if (l.charge(${JSON.stringify(userId)}, 'own-' + process.argv[1] + '-' + k)) n++; l.charge(${JSON.stringify(userId)}, 'shared-video'); l.refund(${JSON.stringify(userId)}, 'shared-video') }
    console.log(n)`
  const counts = await Promise.all([1, 2, 3, 4].map(k => new Promise<number>((ok, no) => {
    const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', code, String(k)], { stdio: ['ignore', 'pipe', 'inherit'] })
    let out = ''
    p.stdout.on('data', d => (out += d))
    p.on('close', c => (c ? no(new Error(`stopped with ${c}`)) : ok(Number(out))))
  })))
  const spent = counts.reduce((a, b) => a + b, 0)
  assert.equal(ledger.balance(userId), 5 - spent)
  assert.ok(ledger.balance(userId) >= 0 && spent <= 5, `${spent} spent`)
  ledger.close()
})

test('leaving takes everything along, also when Apple is asleep', async () => {
  const r = await run(live())
  const { token, userId } = (await withApple(r)).body
  r.cloud.ledger.gift(userId, 1, 'test')
  await ask(r, 'POST', '/v1/videos', { id: 'video-to-forget', styleChoice: 'auto', seconds: 5, files: [{ name: 'voice.m4a', kind: 'voice', bytes: 4 }] }, token)
  assert.equal(r.store.list(userId).length, 1)
  const kept = r.cloud.ledger.appleToken(userId)!
  assert.ok(!kept.sealed.includes('apple-refresh-1') && !Buffer.from(kept.sealed, 'base64').includes('apple-refresh-1'))
  asked.length = 0
  down = true
  assert.deepEqual((await ask(r, 'DELETE', '/v1/me', undefined, token)).body, { ok: true })
  assert.deepEqual(r.forgotten, [userId])
  assert.equal(r.store.list(userId).length, 0)
  assert.equal((await ask(r, 'GET', '/v1/me', undefined, token)).status, 401)
  assert.throws(() => r.cloud.charge(userId, 'video-aaaa'), /Sign in/)
  while (r.cloud.ledger.todos().some(t => !t.tries)) await new Promise(ok => setTimeout(ok, 5))
  assert.equal(r.cloud.ledger.todos().length, 2, 'nobody answered, so it stays on the list')
  down = false
  asked.length = 0
  await r.cloud.tidyUp()
  assert.equal(r.cloud.ledger.todos().length, 0)
  const revoke = asked.find(a => a.url === 'https://appleid.apple.com/auth/revoke')!
  assert.equal(new URLSearchParams(revoke.body).get('token'), 'apple-refresh-1')
  assert.equal(new URLSearchParams(revoke.body).get('client_id'), APP)
  assert.ok(asked.some(a => a.method === 'DELETE' && a.url.endsWith(`/v1/subscribers/${userId}`)))
  assert.notEqual((await withApple(r)).body.userId, userId, 'a new start is a new account')
})

test('the lock on Apple tokens', () => {
  const locked = seal('one secret', 'token')
  assert.equal(unseal('one secret', locked), 'token')
  assert.notEqual(seal('one secret', 'token'), locked)
  assert.throws(() => unseal('another secret', locked))
})

test('says so when a service is down, instead of blaming the person', async () => {
  const r = await run(live())
  const { token } = (await withApple(r)).body
  down = true
  const a = await ask(r, 'POST', '/v1/credits/sync', {}, token)
  assert.deepEqual([a.status, a.body.error], [502, 'store_down'])
  down = false
  const away = (async () => {
    throw new TypeError('fetch failed')
  }) as unknown as JWTVerifyGetKey
  const cloud = await makeCloud({ env: live(), file: ':memory:', fetch: others, blanks: [], keys: { apple: away, google: away }, forgetUser() {} })
  const req = { method: 'POST', headers: {}, socket: {}, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ idToken: await idToken('accounts.google.com', WEB) })) } }
  await assert.rejects(cloud.route(req as never, {} as never, '/v1/auth/google'), (e: any) => e.status === 503 && /isn’t answering/.test(e.message))
  cloud.close()
})

test('too many sign-ins from one address have to wait', async () => {
  const r = await run(live({ YAPPERBOARD_ADDRESS_HEADER: 'Fly-Client-IP' }))
  const from = (ip: string) => ask(r, 'POST', '/v1/auth/google', { idToken: 'x' }, undefined, { 'fly-client-ip': ip })
  for (let k = 0; k < 20; k++) assert.equal((await from('203.0.113.7')).status, 401)
  const late = await from('203.0.113.7')
  assert.deepEqual([late.status, late.body.error], [429, 'wait'])
  assert.equal((await from('203.0.113.8')).status, 401, 'somebody else isn’t held up')
})

test('test accounts exist only while testing', async () => {
  const r = await run(live())
  assert.equal((await ask(r, 'POST', '/v1/auth/test', { name: 'simulator' })).status, 404)
  await assert.rejects(makeCloud({ env: live({ YAPPERBOARD_TEST_ACCOUNTS: '1' }), file: ':memory:', forgetUser() {} }), (e: Error) => e instanceof SettingsError && /Anybody could then sign in/.test(e.message))
  // On your own machine nothing else has to be set up.
  const t = await run({ YAPPERBOARD_TEST_ACCOUNTS: '1', YAPPERBOARD_ALLOW_SANDBOX: '1', REVENUECAT_TEST_KEY: 'test_abc' })
  const a = await ask(t, 'POST', '/v1/auth/test', { name: 'simulator' })
  assert.equal(a.status, 200)
  bought[a.body.userId] = { videos_40: [{ store: 'test_store', store_transaction_id: 'z', is_sandbox: true }] }
  assert.equal((await ask(t, 'POST', '/v1/credits/sync', {}, a.body.token)).body.credits, 40)
  assert.equal(asked.at(-1)!.auth, 'Bearer test_abc')
  assert.equal((await ask(t, 'POST', '/v1/auth/apple', {})).status, 503)
})

test('says in plain words what is missing', () => {
  const said = (env: NodeJS.ProcessEnv) => readSettings(env).wrong.join('\n')
  assert.equal(said(live()), '')
  const all = said({ NODE_ENV: 'production' })
  for (const name of ['YAPPERBOARD_SECRET', 'REVENUECAT_SECRET_KEY', 'REVENUECAT_WEBHOOK_AUTH', 'APPLE_BUNDLE_ID']) assert.match(all, new RegExp(name))
  assert.match(said(live({ APPLE_KEY_ID: '' })), /APPLE_KEY_ID missing/)
  assert.match(said(live({ REVENUECAT_SECRET_KEY: 'appl_x' })), /belong in the app/)
  assert.match(said(live({ YAPPERBOARD_SECRET: 'short' })), /too short/)
  assert.match(said(live({ YAPPERBOARD_MODEL: 'gpt-9' })), /price isn’t known/)
  assert.match(said(live({ APPLE_PRIVATE_KEY: '', APPLE_PRIVATE_KEY_FILE: '/nowhere.p8' })), /no file there/)
  const file = join(process.env.YAPPERBOARD_HOME!, 'key.p8')
  writeFileSync(file, generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }))
  assert.equal(said(live({ APPLE_PRIVATE_KEY: '', APPLE_PRIVATE_KEY_FILE: file })), '')
})

test('the programs we start never see a key', async () => {
  const env = live()
  await run(env)
  assert.deepEqual(Object.keys(env), ['NODE_ENV'])
})

test('privacy, terms and account deletion have their own pages, and nothing opens for real while they have blanks', async () => {
  const r = await run(live())
  for (const [path, words] of [['/privacy', 'Cloudflare'], ['/terms', 'Your videos are yours'], ['/delete-account', 'Delete account']] as const) {
    const res = await fetch(r.url + path)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') ?? '', /text\/html/)
    assert.match(await res.text(), new RegExp(words))
  }
  await assert.rejects(makeCloud({ env: live(), file: ':memory:', blanks: ['CONTACT_EMAIL'], forgetUser() {} }), (e: Error) => e instanceof SettingsError && /CONTACT_EMAIL/.test(e.message))
})

test('anybody can report a video, and it is written down as plain text', async () => {
  const r = await run(live())
  const send = (body: object) => fetch(`${r.url}/v1/reports`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await send({ id: 'video-1', reason: 'Sexual', style: 'cartoon', route: 'own', title: 'a\nb' })).status, 200)
  assert.equal((await send({ id: 'video-1' })).status, 400)
  const lines = readFileSync(join(process.env.YAPPERBOARD_HOME!, 'reports.jsonl'), 'utf8').trim().split('\n')
  assert.equal(lines.length, 1)
  assert.equal(JSON.parse(lines[0]!).title, 'a b')
})

test('the example settings file names every setting', () => {
  const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8')
  const code = ['settings.ts', '../pipeline/api.ts'].map(f => readFileSync(new URL(`../src/cloud/${f}`, import.meta.url), 'utf8')).join('\n')
  const names = new Set([...code.matchAll(/\b(?:get|on|need)\('([A-Z][A-Z_]+)'/g), ...code.matchAll(/process\.env\.([A-Z][A-Z_]+)/g)].map(m => m[1]!))
  for (const n of names) if (n !== 'NODE_ENV') assert.match(example, new RegExp(`^#? ?${n}=`, 'm'), n)
})
