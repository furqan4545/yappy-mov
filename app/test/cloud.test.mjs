// Our paid studio: a credit is never lost, never spent twice, and running out is said out loud.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { boot, sleep } from './stand-ins/boot.mjs'

// Only so that the shop opens. No such key exists.
process.env.EXPO_PUBLIC_RC_IOS_KEY = 'appl_test'
const studio = file => import(new URL(`../../studio/src/${file}`, import.meta.url).href)
const { HttpError, sendJson } = await studio('http.ts')
const plans = await studio('cloud/plans.ts')
let balance = 1
const paid = new Set()
/** The real accounts of the studio, for the tests about buying. Before that, a number is enough. */
let accounts
const cloud = {
  longest: { seconds: plans.LONGEST_RECORDING, message: plans.TOO_LONG },
  canPay: u => (accounts ? accounts.canPay(u) : balance > 0),
  userOf: q => (accounts ? accounts.userOf(q) : 'u'),
  route: async (q, s, p) => (accounts ? accounts.route(q, s, p) : p === '/v1/me' ? (sendJson(s, 200, { userId: 'u', credits: balance }), true) : false),
  charge: (u, id) => {
    if (accounts) return accounts.charge(u, id)
    if (paid.has(id)) return
    if (balance < 1) throw new HttpError(402, 'no_credits', 'none')
    balance--
    paid.add(id)
  },
  refund: (u, id) => (accounts ? accounts.refund(u, id) : void (paid.delete(id) && balance++)),
}
let k
before(async () => ((k = await boot({ cloud, credits: 1 })), k.sync.startSync()))
after(() => (k.close(), accounts?.close(), setTimeout(() => process.exit(), 50)))
const phoneSays = () => k.cloud.session.get()?.credits

test('running out is said out loud, and the next tap offers more', async () => {
  const one = await k.record()
  k.fail = true
  k.sync.makeIt(one, 'auto', 'cloud')
  await k.until(() => k.item(one).phase === 'failed')
  await k.until(() => phoneSays() === 1, 'the credit coming back')
  k.fail = false
  k.sync.tryAgain(one)
  await k.until(() => k.item(one).phase === 'ready')
  await k.until(() => phoneSays() === 0, 'the phone knowing')
  k.cloud.session.set({ ...k.cloud.session.get(), credits: 1 }) // an old number
  const two = await k.record()
  k.app.go('background')
  k.sync.makeIt(two, 'auto', 'cloud')
  await k.until(() => k.item(two).problem === 'no_credits')
  await sleep(30)
  assert.equal(phoneSays(), 0)
  assert.equal(k.notes.filter(n => /isn’t being made/.test(n[2])).length, 1)
  k.app.go('active')
})

test('Stop gives the video back, also right before making it again', async () => {
  balance = 1
  k.makeMs = 3000
  k.closeMs = 500
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'cloud')
  await k.until(() => k.item(id).phase === 'making' && k.made.length)
  assert.equal(balance, 0)
  k.sync.stopMaking(id)
  await k.until(() => balance === 1, 'getting it back')
  k.makeMs = 60
  k.sync.makeIt(id, 'cartoon', 'cloud')
  await k.until(() => k.item(id).phase === 'ready')
  assert.equal(k.film(id), 'film as cartoon')
  assert.equal(balance, 0)
  k.closeMs = 0
})

test('Stop without a connection reaches the studio later, and nothing is lost', async () => {
  balance = 1
  k.makeMs = 3000
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'cloud')
  await k.until(() => k.item(id).phase === 'making' && k.store.get(k.item(id).job)?.state === 'working')
  const { job } = k.item(id)
  await k.offline(async () => (k.sync.stopMaking(id), await sleep(80)))
  assert.equal(k.item(id).phase, 'draft')
  k.reopen()
  await k.until(() => !k.store.get(job), 'the studio stopping')
  assert.equal(balance, 1)
  await k.until(() => phoneSays() === 1, 'the phone knowing')
})

test('Stop that comes too late: it was paid for, so the person gets the film', async () => {
  balance = 1
  k.makeMs = 300
  const id = await k.record()
  k.sync.makeIt(id, 'sketch', 'cloud')
  await k.until(() => k.item(id).phase === 'making' && k.store.get(k.item(id).job)?.state === 'working')
  const { job } = k.item(id)
  await k.offline(async () => {
    k.sync.stopMaking(id)
    await k.until(() => k.store.get(job).state === 'done')
  })
  k.reopen()
  await k.until(() => k.item(id).phase === 'ready', 'getting the film')
  assert.equal(k.film(id), 'film as sketch')
})

test('Stop that comes too late, and the recording is already becoming another video: the paid film stands next to it', async () => {
  balance = 2
  k.makeMs = 300
  const id = await k.record()
  k.sync.makeIt(id, 'sketch', 'cloud')
  await k.until(() => k.item(id).phase === 'making' && k.store.get(k.item(id).job)?.state === 'working')
  const { job } = k.item(id)
  const before = k.lib.library.get().length
  await k.offline(async () => {
    k.sync.stopMaking(id)
    await k.until(() => k.store.get(job).state === 'done')
  })
  k.makeMs = 60
  k.sync.makeIt(id, 'cartoon', 'cloud')
  await k.until(() => k.item(id).phase === 'ready', 'the second film')
  await k.until(() => k.lib.library.get().length === before + 1 && k.lib.library.get().every(i => i.phase !== 'making'), 'the first film')
  assert.equal(k.film(id), 'film as cartoon')
  const other = k.lib.library.get().find(i => i.job === job)
  assert.equal(k.film(other.id), 'film as sketch')
  assert.equal(balance, 0)
})

test('Stop reaches the studio by itself once the signal is back, with the app left open', async () => {
  balance = 1
  k.makeMs = 20_000
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'cloud')
  await k.until(() => k.item(id).phase === 'making' && k.store.get(k.item(id).job)?.state === 'working')
  const { job } = k.item(id)
  await k.offline(async () => (k.sync.stopMaking(id), await sleep(80)))
  await k.until(() => !k.store.get(job), 'the studio stopping')
  assert.equal(balance, 1)
  k.makeMs = 60
})

test('a payment that took its time shows up when the app comes back', async () => {
  balance = 0
  k.cloud.session.set({ ...k.cloud.session.get(), credits: 0 })
  balance = 20
  k.reopen()
  await k.until(() => phoneSays() === 20, 'the phone knowing')
})

// Buying: the app's real code, the studio's real accounts, and a stand-in for the store (stand-ins/purchases.mjs) and for RevenueCat's list.

const DAY = 86_400_000
/** RevenueCat's list: what was paid, by whom. */
const list = {}
const has = u => (list[u] ??= { non_subscriptions: {}, subscriptions: {} })
const product = (identifier, price, priceString, subscriptionPeriod = null) => ({ product: { identifier, price, priceString, currencyCode: 'USD', subscriptionPeriod } })
const month = (n, more) => ({ monthly_20: { store: 'app_store', store_transaction_id: `m${n}`, purchase_date: new Date(Date.now() - DAY).toISOString(), expires_date: new Date(Date.now() + 29 * DAY).toISOString(), is_sandbox: true, ...more } })
const pack = n => ({ store: 'app_store', store_transaction_id: `p${n}`, purchase_date: new Date(Date.now() - n * 60_000).toISOString(), is_sandbox: true })
let shop
const me = () => k.cloud.session.get()

test('the two ways to pay come from the store, with what one video costs', async () => {
  shop = (await import('./stand-ins/purchases.mjs')).shop
  const { makeCloud } = await studio('cloud/index.ts')
  accounts = await makeCloud({
    env: { YAPPERBOARD_TEST_ACCOUNTS: '1', YAPPERBOARD_ALLOW_SANDBOX: '1', REVENUECAT_TEST_KEY: 'test_x' }, file: ':memory:', blanks: [], forgetUser() {},
    fetch: async url => Response.json({ request_date_ms: Date.now(), subscriber: has(decodeURIComponent(url.split('/').pop())) }),
  })
  await k.cloud.signInForTesting()
  assert.deepEqual([me().credits, me().monthly, me().owed], [0, null, 0])

  shop.offers = [product('videos_40', 30.99, '$30.99'), product('something_else', 1, '$1.00'), product('monthly_20:monthly', 12.99, '$12.99', 'P1M')]
  const packs = await k.cloud.loadPacks()
  assert.deepEqual(packs.map(({ id, videos, price, each }) => [id, videos, price, each.replace('US', '')]), [['monthly', 20, '$12.99', '$0.65'], ['once', 40, '$30.99', '$0.77']])
  assert.deepEqual(shop.calls, [`open appl_test ${me().userId}`], 'a purchase always belongs to the account')
  // The numbers of the phone are those of the studio.
  assert.deepEqual(packs.map(p => p.videos), [plans.MONTHLY.monthly_20, plans.PACKS.videos_40])
  // We say "a month", so nothing else is offered under that name.
  shop.offers = [product('monthly_20', 99, '$99.00', 'P1Y')]
  assert.deepEqual(await k.cloud.loadPacks(), [])
  shop.allowed = false
  await assert.rejects(k.cloud.loadPacks(), /isn’t allowed to buy/)
  shop.allowed = true
})

test('paying for a month, for a pack, and for nothing', async () => {
  shop.offers = [product('monthly_20', 12.99, '$12.99', 'P1M'), product('videos_40', 30.99, '$30.99')]
  const [monthly, once] = await k.cloud.loadPacks()
  shop.pay = async () => '1'
  assert.equal(await k.cloud.buy(monthly), 'cancelled')
  shop.pay = async () => void (has(me().userId).subscriptions = month(1))
  assert.equal(await k.cloud.buy(monthly), 'bought')
  assert.deepEqual([me().credits, me().bought, me().monthly.left, me().monthly.of, me().monthly.state], [20, 0, 20, 20, 'on'])
  shop.pay = async () => void (has(me().userId).non_subscriptions = { videos_40: [pack(1)] })
  assert.equal(await k.cloud.buy(once), 'bought')
  assert.deepEqual([me().credits, me().bought, me().monthly.left], [60, 40, 20])

  // Still being checked: nothing yet, and later it is there.
  const before = me()
  shop.pay = async () => '20'
  assert.equal(await k.cloud.buy(once), 'pending')
  assert.equal(await k.cloud.checkPayment('once', before), false)
  has(me().userId).non_subscriptions.videos_40.push(pack(9))
  assert.equal(await k.cloud.checkPayment('once', before), true)
  assert.equal(me().credits, 100)

  // Nobody is told that they weren't charged when we can't know it.
  shop.pay = async () => '10'
  await assert.rejects(k.cloud.buy(once), e => /didn’t go through/.test(e.message) && !/weren’t charged/.test(e.message))
  shop.pay = async () => '6'
  await assert.rejects(k.cloud.buy(monthly), /Restore purchases/)
})

test('a video is made with this month’s, and the phone knows it', async () => {
  k.makeMs = 30
  const id = await k.record(138)
  k.sync.makeIt(id, 'auto', 'cloud')
  await k.until(() => k.item(id).phase === 'ready')
  await k.until(() => me().monthly.left === 19, 'the phone knowing')
  assert.equal(me().bought, 80)
})

test('longer than 2 minutes of video: the phone says it, and the studio refuses it before anything is sent', async () => {
  assert.equal(k.cloud.CLOUD_SECONDS, plans.LONGEST_RECORDING)
  assert.equal(k.cloud.tooLongForCloud(138), null)
  assert.match(k.cloud.tooLongForCloud(138.2), /This recording is 2:19 long\. .*up to 2:18/)
  assert.match(k.cloud.tooLongForCloud(605), /10:05 long/)
  const id = await k.record(300)
  let sent = 0
  k.net.beforeUpload = async () => void sent++
  k.sync.makeIt(id, 'auto', 'cloud')
  await k.until(() => k.item(id).phase === 'failed')
  k.net.beforeUpload = null
  assert.match(k.item(id).problem, /up to 2 minutes/)
  assert.deepEqual([sent, me().monthly.left], [0, 19])
})

test('restoring brings the plan here, and cancelling is always possible', async () => {
  const first = me()
  const plan = has(first.userId).subscriptions
  // Another account on the same phone. The store moves the plan when it is restored.
  await k.cloud.signOut()
  const { token, userId } = accounts.ledger.signIn('test', 'second')
  k.cloud.session.set({ token, userId, credits: 0 })
  shop.restore = async () => ((has(first.userId).subscriptions = {}), void (has(userId).subscriptions = plan))
  const now = await k.cloud.restore()
  assert.deepEqual([now.credits, now.bought, now.monthly.left], [19, 0, 19])
  assert.deepEqual([accounts.ledger.balance(first.userId), accounts.ledger.monthly(first.userId)], [80, null], 'what was bought once stays there')

  // On this phone: the store's page opens right here. Bought on another kind of phone: its address.
  assert.equal(await k.cloud.managePlan(), null)
  assert.equal(shop.calls.at(-1), 'manage')
  shop.managementURL = 'https://play.google.com/store/account/subscriptions'
  assert.equal(await k.cloud.managePlan(), shop.managementURL)
  Object.assign(plan.monthly_20, { unsubscribe_detected_at: new Date().toISOString() })
  await k.cloud.askForNews()
  assert.deepEqual([me().monthly.state, me().monthly.left], ['off', 19])
})
