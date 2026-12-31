// Signing in, credits, buying, and leaving again: what each call does, without saying how it arrived. The studio on one computer
// (index.ts) and the one at Cloudflare (cloudflare/src/ledger.ts) both answer with this, so the rules exist once.
import { sameText } from '../auth.ts'
import { HttpError } from '../http.ts'
import type { Ledger, Monthly } from './ledger.ts'
import { forgetCustomer, signatureOk, syncPurchases, takeEvent, type StoreEvent } from './revenuecat.ts'
import type { Settings } from './settings.ts'
import { appleRefreshToken, checkApple, checkGoogle, endAppleSignIn, seal, unseal, type Fetch, type Keys } from './signin.ts'

export interface Report { at: string; id: string; reason: string; style: string; route: string; title: string }

/** What the phone shows of an account. */
export interface Balance {
  /** Every video that can be made right now. */
  credits: number
  /** Those of them that never end. */
  bought: number
  /** Videos that were made with money the store gave back since. The next ones pay for them first. */
  owed: number
  /** The monthly plan, or null. */
  monthly: Monthly | null
}
export interface Welcome extends Balance { token: string; userId: string }

export interface AccountsOptions {
  settings: Settings
  ledger: Ledger
  fetch: Fetch
  keys: Keys
  /** Stops and deletes every video of somebody who deletes their account. */
  forgetUser: (userId: string) => void
  /** Writes down that a video was reported. */
  keepReport: (r: Report) => void
  /** Other things on the list of what is still to be done, by their kind. True when done. */
  chores?: Record<string, (data: string) => Promise<boolean>>
}

/** At most `max` calls a minute for each key. */
export function limiter(max: number): (key: string) => boolean {
  const calls = new Map<string, { count: number; until: number }>()
  return key => {
    const now = Date.now()
    if (calls.size > 10_000) for (const [k, c] of calls) if (c.until < now) calls.delete(k)
    const c = calls.get(key)
    if (!c || c.until < now) calls.set(key, { count: 1, until: now + 60_000 })
    else if (++c.count > max) return false
    return true
  }
}

/** Whoever answers with this also says "retry-after: 60". */
export const tooMany = () => new HttpError(429, 'wait', 'Too many tries. Wait a minute.')
const say = (text: string) => console.log(new Date().toISOString(), text)

type Body = Record<string, unknown>

export class Accounts {
  private o: AccountsOptions
  private signIns = limiter(20)
  private syncs = limiter(30)
  /** When somebody's next month is late, RevenueCat is asked at most this often by itself. */
  private lateAsks = new Map<string, number>()
  private wrongHooks = limiter(20)
  private reports = limiter(10)
  private tidying = false
  private onceMore = false

  constructor(o: AccountsOptions) {
    this.o = o
  }

  /** Who is asking, by what stands in the Authorization line. */
  userOf(authorization: string | null | undefined): string {
    const token = /^Bearer ([\w-]{20,200})$/.exec(authorization ?? '')?.[1]
    const user = token ? this.o.ledger.userOf(token) : null
    if (!user) throw new HttpError(401, 'sign_in', 'Sign in again to go on.')
    return user
  }
  credits(user: string): number {
    return Math.max(0, this.o.ledger.balance(user))
  }
  private balance(user: string): Balance {
    const never = this.o.ledger.bought(user)
    return { credits: this.credits(user), bought: Math.max(0, never), owed: Math.max(0, -never), monthly: this.o.ledger.monthly(user) }
  }
  private welcome(r: { userId: string; token: string }): Welcome {
    return { token: r.token, userId: r.userId, ...this.balance(r.userId) }
  }

  // Signing in. `from` is the address of whoever asks: only so many tries a minute.

  async apple(b: Body, from: string): Promise<Welcome> {
    const { settings: s, ledger, keys, fetch } = this.o
    if (!this.signIns(from)) throw tooMany()
    const who = await checkApple(s, keys, b.identityToken, b.rawNonce)
    if (!ledger.firstTime(`nonce:${String(b.rawNonce).slice(0, 200)}`)) throw new HttpError(401, 'sign_in', 'That sign-in was already used. Try again.')
    const r = ledger.signIn('apple', who.subject)
    const token = await appleRefreshToken(s, fetch, who.client, b.authorizationCode)
    if (token && s.secret) ledger.keepAppleToken(r.userId, seal(s.secret, token), who.client)
    return this.welcome(r)
  }
  async google(b: Body, from: string): Promise<Welcome> {
    if (!this.signIns(from)) throw tooMany()
    return this.welcome(this.o.ledger.signIn('google', await checkGoogle(this.o.settings, this.o.keys, b.idToken)))
  }
  test(b: Body, from: string): Welcome {
    if (!this.o.settings.testAccounts) throw new HttpError(404, 'not_found', 'Nothing here.')
    if (!this.signIns(from)) throw tooMany()
    if (typeof b.name !== 'string' || !/^[\w -]{1,40}$/.test(b.name)) throw new HttpError(400, 'bad_name', 'A test account needs a short name.')
    return this.welcome(this.o.ledger.signIn('test', b.name))
  }

  // Credits

  async me(user: string): Promise<Balance & { userId: string }> {
    // The month is over and nobody has told us of the next one: the webhook got lost, or it is still on its way. So we ask ourselves.
    if (this.o.ledger.overdue(user) && Date.now() - (this.lateAsks.get(user) ?? 0) > 10 * 60_000) {
      if (this.lateAsks.size > 10_000) this.lateAsks.clear()
      this.lateAsks.set(user, Date.now())
      // Without an answer the phone gets what we know.
      await syncPurchases(this.o.settings, this.o.ledger, this.o.fetch, user).catch(() => {})
    }
    return { userId: user, ...this.balance(user) }
  }
  async sync(user: string): Promise<Balance> {
    if (!this.syncs(user)) throw tooMany()
    await syncPurchases(this.o.settings, this.o.ledger, this.o.fetch, user)
    return this.balance(user)
  }
  canPay(user: string): boolean {
    return this.credits(user) > 0
  }
  /** Takes one credit for this video. Safe to call twice. */
  charge(user: string, videoId: string): void {
    if (!this.o.ledger.exists(user)) throw new HttpError(401, 'sign_in', 'Sign in again to go on.')
    if (!this.o.ledger.charge(user, videoId)) throw new HttpError(402, 'no_credits', 'You have no videos left. Get more to go on.')
  }
  refund(user: string, videoId: string): void {
    this.o.ledger.refund(user, videoId)
  }

  /** What RevenueCat tells us, with the exact text it came in: the signature is made over that. True when it left something to do right now: call tidyUp() then. */
  hook(raw: string, authorization: string, signature: string, from: string): boolean {
    const { settings: s, ledger } = this.o
    const known = !!s.revenuecat.webhookAuth && sameText(authorization, s.revenuecat.webhookAuth)
    const signed = !s.revenuecat.webhookSecret || signatureOk(s.revenuecat.webhookSecret, signature, raw)
    if (!known || !signed) {
      if (!this.wrongHooks(from)) throw tooMany()
      console.error(new Date().toISOString(), `A webhook was turned away: the ${known ? 'signature' : 'Authorization value'} is wrong.`)
      throw new HttpError(401, 'not_allowed', 'Not allowed.')
    }
    let e: StoreEvent | undefined
    try {
      e = (JSON.parse(raw) as { event?: StoreEvent }).event
    } catch {}
    if (!e || typeof e !== 'object') throw new HttpError(400, 'bad_json', 'That request could not be read.')
    say(`webhook ${e.type} ${e.product_id ?? ''} ${e.store ?? ''}: ${takeEvent(s, ledger, e)}`)
    return e.type === 'TRANSFER'
  }

  /** Google Play wants people to be able to report a video from inside the app, with or without an account. */
  report(b: Body, from: string): void {
    if (!this.reports(from)) throw tooMany()
    const text = (k: string, max: number) => (typeof b[k] === 'string' ? b[k].replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max) : '')
    const r = { at: new Date().toISOString(), id: text('id', 60), reason: text('reason', 60), style: text('style', 20), route: text('route', 10), title: text('title', 120) }
    if (!r.reason) throw new HttpError(400, 'bad_report', 'Pick what is wrong with the video.')
    this.o.keepReport(r)
    say(`report: ${r.reason} (${r.style}, ${r.route}, video ${r.id})`)
  }

  // Leaving

  /** Removes the person and their videos at once. Apple and RevenueCat hear about it with the next tidyUp(). */
  leave(user: string): void {
    const { settings: s, ledger } = this.o
    this.o.forgetUser(user)
    const apple = ledger.appleToken(user)
    ledger.forget(user, [...(apple ? [{ kind: 'apple', data: JSON.stringify(apple) }] : []), ...(s.revenuecat.canDelete ? [{ kind: 'revenuecat', data: user }] : [])])
  }

  /** Does what is still to be done, and tells Apple and RevenueCat about people who left when they didn't answer the first time. */
  async tidyUp(): Promise<void> {
    // Something new was put on the list meanwhile: another round at the end.
    if (this.tidying) return void (this.onceMore = true)
    this.tidying = true
    const { settings: s, ledger, fetch } = this.o
    const chores: Record<string, (data: string) => Promise<boolean>> = {
      ...this.o.chores,
      apple: data => {
        const { sealed, client } = JSON.parse(data) as { sealed: string; client: string }
        return endAppleSignIn(s, fetch, client, unseal(s.secret, sealed))
      },
      revenuecat: data => forgetCustomer(s, fetch, data),
      // A subscription moved to this account. Somebody who has left meanwhile needs nothing any more.
      sync: async data => (ledger.exists(data) && (await syncPurchases(s, ledger, fetch, data)), true),
    }
    const tried = new Set<number>()
    try {
      do {
        this.onceMore = false
        for (const t of ledger.todos().filter(t => !tried.has(t.id))) {
          tried.add(t.id)
          let done = false
          try {
            done = (await chores[t.kind]?.(t.data)) ?? false
          } catch (err) {
            console.error(new Date().toISOString(), `Something that was left to do (${t.kind}) failed:`, (err as Error).message)
          }
          // Tried every hour for a month. After that nobody is going to answer.
          if (done || t.tries > 24 * 30) ledger.todoDone(t.id)
          else ledger.todoFailed(t.id)
        }
      } while (this.onceMore)
    } finally {
      this.tidying = false
    }
  }
}
