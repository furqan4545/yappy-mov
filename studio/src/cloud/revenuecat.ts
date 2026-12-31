// What people bought, as RevenueCat tells it: once when the phone asks, once through the webhook. Written after RevenueCat's own pages
// (docs/integrations/webhooks/event-types-and-fields, .../event-flows and docs/api-v1/customer-info-model, read on 28 Dec 2026).
import { createHmac, timingSafeEqual } from 'node:crypto'
import { HttpError } from '../http.ts'
import type { Ledger, Purchase, State } from './ledger.ts'
import { MONTHLY, PACKS, productOf } from './plans.ts'
import type { Settings } from './settings.ts'
import type { Fetch } from './signin.ts'

interface Bought {
  id?: string
  store?: string
  /** A text for some stores and a number for others. */
  store_transaction_id?: string | number | null
  is_sandbox?: boolean
  purchase_date?: string
}
/** Only the latest month of each subscription. The ones before it aren't in the answer. */
interface Subscribed extends Bought {
  expires_date?: string | null
  grace_period_expires_date?: string | null
  billing_issues_detected_at?: string | null
  unsubscribe_detected_at?: string | null
  /** Google only: it is paused, and goes on by itself on that day. */
  auto_resume_date?: string | null
  refunded_at?: string | null
  period_type?: string
  ownership_type?: string
}
interface Answer {
  request_date_ms?: number
  subscriber?: { non_subscriptions?: Record<string, Bought[]>; subscriptions?: Record<string, Subscribed> }
}

/** Test purchases cost nothing, so a live studio may not count them. RevenueCat's Test Store never counts there. */
const counts = (s: Settings, sandbox: boolean, store: string): boolean => {
  if (store === 'TEST_STORE') return s.allowSandbox && !s.production
  return !sandbox || s.allowSandbox
}

const failed = () => new HttpError(502, 'store_down', 'The store isn’t answering right now. What you bought is safe, try again in a minute.')
const time = (date: string | null | undefined): number => Date.parse(date ?? '') || 0

/** Asks what this person bought and adds what isn't on the account yet. */
export async function syncPurchases(s: Settings, ledger: Ledger, fetcher: Fetch, userId: string): Promise<void> {
  if (!s.revenuecat.key) throw new HttpError(503, 'store_off', 'Buying isn’t set up yet.')
  let answer: Answer
  try {
    const r = await fetcher(`${s.revenuecat.url}/v1/subscribers/${encodeURIComponent(userId)}`, { headers: { authorization: `Bearer ${s.revenuecat.key}` }, signal: AbortSignal.timeout(12_000) })
    if (!r.ok) {
      console.error(new Date().toISOString(), `RevenueCat answered ${r.status}.${r.status === 401 || r.status === 403 ? ' Check REVENUECAT_SECRET_KEY.' : ''}`)
      throw failed()
    }
    answer = (await r.json()) as Answer
  } catch (err) {
    if (err instanceof HttpError) throw err
    console.error(new Date().toISOString(), 'RevenueCat could not be reached:', (err as Error).message)
    throw failed()
  }
  /** Null when it doesn't count, or when it has no number and waits for the webhook. */
  const payment = (product: string, b: Bought): Purchase | null => {
    const store = String(b.store ?? '').toUpperCase()
    if (!b.store_transaction_id || !store) {
      console.error(new Date().toISOString(), `A ${product} purchase came without a store number and waits for the webhook.`)
      return null
    }
    return counts(s, !!b.is_sandbox, store) ? { ref: `${store}:${b.store_transaction_id}`, product, at: time(b.purchase_date), sandbox: !!b.is_sandbox } : null
  }
  for (const [id, list] of Object.entries(answer.subscriber?.non_subscriptions ?? {})) {
    const product = productOf(id)
    if (!PACKS[product]) continue
    for (const b of list) {
      const p = payment(product, b)
      if (p) ledger.buy(userId, p)
    }
  }
  const asked = answer.request_date_ms ?? Date.now()
  for (const [id, b] of Object.entries(answer.subscriber?.subscriptions ?? {})) {
    const product = productOf(id)
    // A trial isn't paid for, and a month belongs to the one who pays, not to the whole family.
    if (!MONTHLY[product] || b.period_type?.toLowerCase() === 'trial' || b.ownership_type?.toUpperCase() === 'FAMILY_SHARED') continue
    const bought = payment(product, b)
    if (!bought) continue
    const until = time(b.expires_date)
    const grace = time(b.grace_period_expires_date)
    const p = { ...bought, until }
    // Over by the clock isn't over yet when nobody cancelled and no payment failed: RevenueCat may hear of the next month a little later than it begins.
    const over = !!until && Math.max(until, grace) + (b.billing_issues_detected_at || b.unsubscribe_detected_at || b.auto_resume_date ? 0 : 86_400_000) <= asked
    const state: State = over ? 'over' : b.billing_issues_detected_at ? 'trouble' : b.unsubscribe_detected_at || b.auto_resume_date ? 'off' : 'on'
    // While a payment is failing, nothing new was paid. Google may already name the next order then, so the number says nothing.
    if (b.billing_issues_detected_at) ledger.said(userId, p, state, asked, Math.max(until, grace))
    else ledger.month(userId, p, state, asked, true)
    // Dated with the refund itself: this mark may still stand there after the refund was taken back.
    if (b.refunded_at) ledger.moneyBack(userId, p, time(b.refunded_at))
  }
}

/** `t=<seconds>,v1=<hex>`, made over "<seconds>.<the exact text>". Good for five minutes. */
export function signatureOk(secret: string, header: string | undefined, raw: string, now = Date.now()): boolean {
  const t = /(?:^|,)\s*t=(\d+)/.exec(header ?? '')?.[1]
  const v1 = /(?:^|,)\s*v1=([0-9a-f]{64})/i.exec(header ?? '')?.[1]
  if (!t || !v1 || Math.abs(now / 1000 - Number(t)) > 300) return false
  return timingSafeEqual(createHmac('sha256', secret).update(`${t}.${raw}`).digest(), Buffer.from(v1, 'hex'))
}

export interface StoreEvent {
  id?: string
  type?: string
  /** When it happened, in milliseconds. Repeats of the same event carry the same time. */
  event_timestamp_ms?: number
  product_id?: string
  transaction_id?: string
  store?: string
  environment?: string
  app_user_id?: string
  original_app_user_id?: string
  aliases?: string[]
  /** For a month of the App Store this can be tomorrow: Apple takes the money up to a day before the month begins. */
  purchased_at_ms?: number
  expiration_at_ms?: number | null
  grace_period_expiration_at_ms?: number | null
  period_type?: string
  is_family_share?: boolean
  cancel_reason?: string
  /** Dollars. Below zero when money was given back. */
  price?: number | null
  transferred_to?: string[]
}

/** Returns what was done, for the log. */
export function takeEvent(s: Settings, ledger: Ledger, e: StoreEvent): string {
  // Says only who has it now, not what. So we ask for that, see the "sync" chore in accounts.ts.
  if (e.type === 'TRANSFER') {
    const to = (e.transferred_to ?? []).filter(id => typeof id === 'string' && ledger.exists(id))
    for (const id of to) ledger.later('sync', id)
    return to.length ? 'moved to another account, asking what is there' : 'nobody we know'
  }
  const known = ['NON_RENEWING_PURCHASE', 'INITIAL_PURCHASE', 'RENEWAL', 'CANCELLATION', 'UNCANCELLATION', 'BILLING_ISSUE', 'EXPIRATION', 'SUBSCRIPTION_PAUSED', 'SUBSCRIPTION_EXTENDED', 'REFUND_REVERSED']
  // PRODUCT_CHANGE too: only a payment gives videos, and that comes as a RENEWAL or an INITIAL_PURCHASE of its own.
  if (!known.includes(e.type ?? '')) return 'nothing to do'
  const store = String(e.store ?? '').toUpperCase()
  const product = productOf(e.product_id ?? '')
  const monthly = !!MONTHLY[product]
  if ((!monthly && !PACKS[product]) || !e.transaction_id) return 'not one of our products'
  const sandbox = e.environment !== 'PRODUCTION'
  if (!counts(s, sandbox, store)) return 'a test purchase, not counted'
  if (e.is_family_share) return 'shared by the family, not counted'
  if (e.period_type === 'TRIAL') return 'a trial, nothing is paid yet'
  const user = [e.app_user_id, e.original_app_user_id, ...(e.aliases ?? [])].find(id => typeof id === 'string' && ledger.exists(id))
  if (!user) return 'nobody we know'
  const p: Purchase = { ref: `${store}:${e.transaction_id}`, product, at: Number(e.purchased_at_ms) || 0, sandbox, ...(monthly ? { until: Number(e.expiration_at_ms) || 0 } : {}) }
  const when = Number(e.event_timestamp_ms) || Date.now()

  if (e.type === 'REFUND_REVERSED') return ledger.moneyBackUndone(user, p, when) ? 'credits returned' : 'nothing new'
  if (!monthly) {
    if (e.type === 'NON_RENEWING_PURCHASE') return ledger.buy(user, p) ? 'credits added' : 'already counted'
    // What is bought once can't be cancelled, so this is always a refund.
    if (e.type === 'CANCELLATION') return ledger.moneyBack(user, p, when) ? 'credits taken back' : 'nothing new'
    return 'nothing to do'
  }
  switch (e.type) {
    case 'INITIAL_PURCHASE':
    case 'RENEWAL':
      return ledger.month(user, p, 'on', when) ? 'a new month' : 'already counted'
    case 'CANCELLATION':
      // A refund. Whether the next month comes is said separately.
      if (e.cancel_reason === 'CUSTOMER_SUPPORT' || Number(e.price) < 0) return ledger.moneyBack(user, p, when) ? 'credits taken back' : 'nothing new'
      // Paid for a year in months: the payments go on.
      if (e.cancel_reason === 'COMMITMENT_UNSUBSCRIBE') return 'nothing to do'
      ledger.said(user, p, e.cancel_reason === 'BILLING_ERROR' ? 'trouble' : 'off', when)
      return e.cancel_reason === 'BILLING_ERROR' ? 'the payment failed' : 'no next month'
    case 'BILLING_ISSUE':
      ledger.said(user, p, 'trouble', when, Number(e.grace_period_expiration_at_ms) || 0)
      return 'the payment failed'
    case 'UNCANCELLATION':
      ledger.said(user, p, 'on', when)
      return 'it goes on after all'
    case 'SUBSCRIPTION_PAUSED':
      ledger.said(user, p, 'off', when)
      return 'no next month for now'
    case 'EXPIRATION':
      ledger.said(user, p, 'over', when)
      return 'it is over'
    case 'SUBSCRIPTION_EXTENDED':
      return ledger.extended(user, p) ? 'the month got longer' : 'nothing new'
    default:
      return 'nothing to do'
  }
}

/** True when RevenueCat has forgotten this person, or never knew them. */
export async function forgetCustomer(s: Settings, fetcher: Fetch, userId: string): Promise<boolean> {
  const r = await fetcher(`${s.revenuecat.url}/v1/subscribers/${encodeURIComponent(userId)}`, { method: 'DELETE', headers: { authorization: `Bearer ${s.revenuecat.key}` }, signal: AbortSignal.timeout(12_000) })
  return r.ok || r.status === 404
}
