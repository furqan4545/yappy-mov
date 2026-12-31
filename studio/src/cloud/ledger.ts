// Accounts and credits. A balance is never stored: it is the sum of a list that only grows, so every credit can be traced back to a
// purchase, a month, a video or a gift. Used by the studio on one computer and by the one at Cloudflare: see db.ts.
//
// Every line of the list says in which pot its videos lie. The pot '' holds what never ends: what was bought once, and gifts. Every month
// of a subscription is a pot of its own, named after its payment, with a beginning and an end, and it only counts between the two. So
// nothing has to be taken away when a month is over. docs/cloud.md says how each hard case is decided, and why.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { Db } from './db.ts'
import { MONTHLY, PACKS } from './plans.ts'

export interface Purchase {
  /** Store and transaction number, for example APP_STORE:2000000123. */
  ref: string
  product: string
  /** When it was bought, in milliseconds. For a month: when it begins. That can be tomorrow, because Apple takes the money up to a day before. */
  at: number
  /** For a month: when it is over. */
  until?: number
  sandbox: boolean
}

/** What the store said last about a month: the next one comes, it won't, its payment failed, or the subscription is over. */
export type State = 'on' | 'off' | 'trouble' | 'over'

/** The monthly plan as the phone shows it. */
export interface Monthly {
  /** Videos of this month that are left, and how many it had. */
  left: number
  of: number
  /** When this month is over, in milliseconds. */
  ends: number
  state: Exclude<State, 'over'>
}

interface Pot { pot: string; n: number; starts: number; ends: number; last: number; state: State | null }
interface Counted { user_id: string; delta: number; ref: string; reason: 'purchase' | 'month' }

export type SignInWith = 'apple' | 'google' | 'test'

const DAY = 86_400_000
const SESSION_DAYS = 180
/** The news of the next payment can be late. So long what is left of a month stays, as long as the next one is expected. */
const LATE = DAY
/** A video that comes back when its month is over, or in its last day, can be used for this long. As long as a recording that didn't work is kept to try it again. */
const COMES_BACK = 7 * DAY

export class Ledger {
  private db: Db

  constructor(db: Db) {
    this.db = db
    db.run(`
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, provider TEXT NOT NULL, subject TEXT NOT NULL, apple_token TEXT, apple_client TEXT, created_at INTEGER NOT NULL, UNIQUE (provider, subject));
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, used_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
      CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, ref TEXT NOT NULL, product TEXT, bought_at INTEGER, sandbox INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, pot TEXT NOT NULL DEFAULT '', from_at INTEGER, until_at INTEGER, UNIQUE (reason, ref));
      CREATE INDEX IF NOT EXISTS ledger_user ON ledger (user_id);
      CREATE INDEX IF NOT EXISTS ledger_pot ON ledger (pot) WHERE pot <> '';
      CREATE TABLE IF NOT EXISTS news (ref TEXT NOT NULL, what TEXT NOT NULL, value TEXT NOT NULL, heard INTEGER NOT NULL, PRIMARY KEY (ref, what));
      CREATE TABLE IF NOT EXISTS seen (id TEXT PRIMARY KEY, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS todo (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
    `)
  }

  close(): void {
    this.db.close()
  }

  private one(sql: string, ...values: (string | number | null)[]): unknown {
    return this.db.rows(sql, ...values)[0]
  }

  // Accounts

  signIn(provider: SignInWith, subject: string): { userId: string; token: string } {
    return this.db.whole(() => {
      const known = this.one('SELECT id FROM users WHERE provider = ? AND subject = ?', provider, subject) as { id: string } | undefined
      const userId = known?.id ?? randomUUID()
      if (!known) this.db.change('INSERT INTO users (id, provider, subject, created_at) VALUES (?, ?, ?, ?)', userId, provider, subject, Date.now())
      const token = randomBytes(32).toString('base64url')
      this.db.change('DELETE FROM sessions WHERE used_at < ?', Date.now() - SESSION_DAYS * DAY)
      this.db.change('INSERT INTO sessions (hash, user_id, used_at) VALUES (?, ?, ?)', hashOf(token), userId, Date.now())
      return { userId, token }
    })
  }

  /** The database only knows a fingerprint of each session, so a copy of the file can't be used to sign in. */
  userOf(token: string): string | null {
    const hash = hashOf(token)
    const s = this.one('SELECT user_id, used_at FROM sessions WHERE hash = ?', hash) as { user_id: string; used_at: number } | undefined
    if (!s || s.used_at < Date.now() - SESSION_DAYS * DAY) return null
    if (s.used_at < Date.now() - DAY) this.db.change('UPDATE sessions SET used_at = ? WHERE hash = ?', Date.now(), hash)
    return s.user_id
  }

  exists(userId: string): boolean {
    return !!this.one('SELECT 1 FROM users WHERE id = ?', userId)
  }

  keepAppleToken(userId: string, sealed: string, client: string): void {
    this.db.change('UPDATE users SET apple_token = ?, apple_client = ? WHERE id = ?', sealed, client, userId)
  }

  /** Removes the person. The credit list stays, under a random number that belongs to nobody any more. */
  forget(userId: string, later: { kind: string; data: string }[]): void {
    this.db.whole(() => {
      this.db.change('DELETE FROM sessions WHERE user_id = ?', userId)
      this.db.change('DELETE FROM users WHERE id = ?', userId)
      for (const t of later) this.later(t.kind, t.data)
    })
  }

  appleToken(userId: string): { sealed: string; client: string } | null {
    const u = this.one('SELECT apple_token, apple_client FROM users WHERE id = ?', userId) as { apple_token: string | null; apple_client: string | null } | undefined
    return u?.apple_token && u.apple_client ? { sealed: u.apple_token, client: u.apple_client } : null
  }

  // Things that have to be done some time: telling Apple and RevenueCat that somebody left, removing files. Kept until they are done.

  later(kind: string, data: string): void {
    this.db.change('INSERT INTO todo (kind, data, at) VALUES (?, ?, ?)', kind, data, Date.now())
  }
  todos(): { id: number; kind: string; data: string; tries: number }[] {
    return this.db.rows('SELECT id, kind, data, tries FROM todo ORDER BY id LIMIT 200') as { id: number; kind: string; data: string; tries: number }[]
  }
  todoDone(id: number): void {
    this.db.change('DELETE FROM todo WHERE id = ?', id)
  }
  todoFailed(id: number): void {
    this.db.change('UPDATE todo SET tries = tries + 1 WHERE id = ?', id)
  }

  /** True the first time only. For things that may arrive twice. */
  firstTime(id: string): boolean {
    this.db.change('DELETE FROM seen WHERE at < ?', Date.now() - 60 * DAY)
    return this.db.change('INSERT OR IGNORE INTO seen (id, at) VALUES (?, ?)', id, Date.now()) === 1
  }

  // Credits

  /** What is on the account. Below zero when a store gave money back for videos that were already made. */
  balance(userId: string): number {
    const now = Date.now()
    return this.bought(userId) + this.pots(userId).reduce((sum, p) => sum + (p.starts <= now && now < p.last ? p.n : 0), 0)
  }
  /** Only what never ends. Below zero: so many videos were made with money that was given back. */
  bought(userId: string): number {
    return (this.one("SELECT COALESCE(SUM(delta), 0) AS b FROM ledger WHERE user_id = ? AND pot = ''", userId) as { b: number }).b
  }

  /** Everything of this person that has an end, also what is over or hasn't begun yet. What ends first comes first. */
  private pots(userId: string): Pot[] {
    const now = Date.now()
    const rows = (this.db.rows(`
      SELECT mine.pot, mine.n,
        (SELECT MIN(from_at) FROM ledger WHERE pot = mine.pot AND pot <> '') AS starts,
        (SELECT MAX(until_at) FROM ledger WHERE pot = mine.pot AND pot <> '' AND reason <> 'grace') AS ends,
        (SELECT MAX(until_at) FROM ledger WHERE pot = mine.pot AND pot <> '' AND reason = 'grace') AS grace,
        (SELECT value FROM news WHERE ref = mine.pot AND what = 'state') AS state
      FROM (SELECT pot, SUM(delta) AS n FROM ledger WHERE user_id = ? AND pot <> '' GROUP BY pot) mine`, userId) as { pot: string; n: number; starts: number | null; ends: number; grace: number | null; state: State | null }[])
      // A month we have only heard about, but not that it was paid.
      .filter(r => r.starts !== null) as (Omit<Pot, 'last'> & { grace: number | null })[]
    return rows
      .map(({ grace, ...p }) => {
        // What is left stays a little longer while the payment for the next month is on its way, until that month has begun.
        const next = rows.some(q => storeOf(q.pot) === storeOf(p.pot) && q.starts > p.starts && q.starts <= now)
        return { ...p, last: next || p.state === 'over' ? p.ends : Math.max(p.ends, grace ?? 0, p.state === 'on' ? p.ends + LATE : 0) }
      })
      .sort((a, b) => a.last - b.last)
  }

  private add(userId: string, delta: number, reason: string, ref: string, o: { p?: Purchase; pot?: string; from?: number; until?: number } = {}): boolean {
    return this.db.change('INSERT OR IGNORE INTO ledger (user_id, delta, reason, ref, product, bought_at, sandbox, at, pot, from_at, until_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', userId, delta, reason, ref, o.p?.product ?? null, o.p?.at ?? null, o.p?.sandbox ? 1 : 0, Date.now(), o.pot ?? '', o.from ?? null, o.until ?? null) === 1
  }
  /** Two lines at once: out of one pot, into another. So nothing is ever made or lost by moving it. */
  private shift(reason: string, n: number, from: { userId: string; pot: string }, to: { userId: string; pot: string; from?: number; until?: number }): void {
    const ref = randomUUID()
    this.add(from.userId, -n, reason, `${ref}-`, { pot: from.pot })
    this.add(to.userId, n, reason, `${ref}+`, to)
  }

  /** Writes down the latest word of the store about something that can change. Old news that arrives late changes nothing. True when it is something new. */
  private tell(ref: string, what: 'state' | 'money', value: string, heard: number, before = ''): boolean {
    const known = this.one('SELECT value, heard FROM news WHERE ref = ? AND what = ?', ref, what) as { value: string; heard: number } | undefined
    if (known && heard < known.heard) return false
    this.db.change('INSERT INTO news (ref, what, value, heard) VALUES (?, ?, ?, ?) ON CONFLICT (ref, what) DO UPDATE SET value = excluded.value, heard = excluded.heard', ref, what, value, heard)
    return (known?.value ?? before) !== value
  }

  /**
   * Finds a payment we already counted. The same one reaches us twice (from the phone's question and from the webhook). It should
   * carry the same number both times; if it ever doesn't, the same product bought by the same person in the same store and the same
   * moment is still the same payment.
   */
  private counted(userId: string, p: Purchase): Counted | undefined {
    const byNumber = this.one("SELECT user_id, delta, ref, reason FROM ledger WHERE reason IN ('purchase', 'month') AND ref = ?", p.ref)
    const store = `${storeOf(p.ref)}:`
    // Nobody can pay for two months in one minute, but for two packs.
    const row = byNumber ?? (p.at ? this.one("SELECT user_id, delta, ref, reason FROM ledger WHERE reason IN ('purchase', 'month') AND user_id = ? AND product = ? AND substr(ref, 1, ?) = ? AND ABS(bought_at - ?) < ?", userId, p.product, store.length, store, p.at, MONTHLY[p.product] ? 60_000 : 1000) : undefined)
    return row as Counted | undefined
  }

  private grant(userId: string, p: Purchase): boolean {
    if (PACKS[p.product]) return this.add(userId, PACKS[p.product]!, 'purchase', p.ref, { p })
    if (!MONTHLY[p.product]) return false
    const from = p.at || Date.now()
    return this.add(userId, MONTHLY[p.product]!, 'month', p.ref, { p, pot: p.ref, from, until: p.until && p.until > from ? p.until : from + 31 * DAY })
  }

  /** Adds what was bought once. One time per purchase, however often it is told. */
  buy(userId: string, p: Purchase): boolean {
    return this.db.whole(() => !!PACKS[p.product] && !this.counted(userId, p) && this.grant(userId, p) && (this.settle(userId), true))
  }

  /**
   * A month was paid for: its videos count from its beginning to its end. One time per payment, however often it is told.
   * `here`: the store says that the subscription belongs to this account now. Only RevenueCat's own list of what somebody has knows
   * that; an event may be older than the move.
   */
  month(userId: string, p: Purchase, state: State, heard: number, here = false): boolean {
    if (!MONTHLY[p.product]) return false
    return this.db.whole(() => {
      const known = this.counted(userId, p)
      const isNew = !known && this.grant(userId, p)
      if (known && p.until) this.longer(known, p.until)
      if (known && here) this.moveTo(userId, known.ref)
      this.tell(known?.ref ?? p.ref, 'state', state, heard)
      this.settle(userId)
      return isNew
    })
  }

  /** The store moved the end of a month. The videos stay the same. */
  extended(userId: string, p: Purchase): boolean {
    return this.db.whole(() => {
      const known = this.counted(userId, p)
      return !!known && !!p.until && this.longer(known, p.until)
    })
  }
  private longer(m: Counted, until: number): boolean {
    const { ends } = this.one("SELECT MAX(until_at) AS ends FROM ledger WHERE pot = ? AND pot <> '' AND reason <> 'grace'", m.ref) as { ends: number | null }
    return ends !== null && until > ends && this.add(m.user_id, 0, 'month_longer', `${m.ref}@${until}`, { pot: m.ref, until })
  }

  /** Something about a month changed that gives and takes nothing. `grace`: so long the store lets people go on while it tries to get its money. */
  said(userId: string, p: Purchase, state: State, heard: number, grace = 0): void {
    this.db.whole(() => {
      const ref = this.counted(userId, p)?.ref ?? p.ref
      if (grace) this.add(userId, 0, 'grace', `${ref}@${grace}`, { pot: ref, until: grace })
      this.tell(ref, 'state', state, heard)
    })
  }

  /** Whose month it is: the account it was bought on, or the one it moved to last. */
  private holder(pot: string): string | null {
    const row = this.one("SELECT user_id FROM ledger WHERE pot = ? AND pot <> '' AND reason IN ('month', 'month_moved') ORDER BY id DESC LIMIT 1", pot) as { user_id: string } | undefined
    return row?.user_id ?? null
  }
  /** The subscription is on another account now, so what is left of its month goes there. What was used stays used. */
  private moveTo(userId: string, pot: string): void {
    const before = this.holder(pot)
    if (!before || before === userId) return
    const { n } = this.one('SELECT COALESCE(SUM(delta), 0) AS n FROM ledger WHERE user_id = ? AND pot = ?', before, pot) as { n: number }
    this.shift('month_moved', n, { userId: before, pot }, { userId, pot })
  }

  /** Videos that were made with money that was given back are paid with the next ones, first with those that end soonest. */
  private settle(userId: string): void {
    for (const p of this.pots(userId)) {
      const owed = -this.bought(userId)
      if (owed <= 0) return
      if (p.n > 0 && Date.now() < p.last) this.shift('owed', Math.min(owed, p.n), { userId, pot: p.pot }, { userId, pot: '' })
    }
  }

  /** Whether the store gave the money for this payment back. */
  private paidBack(ref: string): boolean {
    return !!this.one("SELECT 1 FROM news WHERE ref = ? AND what = 'money' AND value = 'back'", ref)
  }

  /** Something came back into a month that is over, or nearly. It was used in time, so it isn't gone with the rest: there are some days to use it. */
  private keepAWhile(userId: string, pot: string, n: number): void {
    const now = Date.now()
    // Those days are given once, not again and again by starting and stopping a video in the last of them.
    const early = pot.startsWith('back:') ? 0 : DAY
    if (!pot || n <= 0 || this.pots(userId).some(p => p.pot === pot && now < p.ends - early)) return
    this.shift('late', n, { userId, pot }, { userId, pot: `back:${randomUUID()}`, from: now, until: now + COMES_BACK })
  }

  /** All lines about one payment that was given back, or about that being undone. */
  private moneyLines(ref: string): { count: number; open: { user_id: string; pot: string; n: number }[] } {
    const about = "FROM ledger WHERE reason IN ('money_back', 'money_back_undone') AND ref >= ? AND ref < ?"
    const { count } = this.one(`SELECT COUNT(*) AS count ${about}`, `${ref}#`, `${ref}$`) as { count: number }
    return { count, open: this.db.rows(`SELECT user_id, pot, SUM(delta) AS n ${about} GROUP BY user_id, pot HAVING SUM(delta) < 0`, `${ref}#`, `${ref}$`) as { user_id: string; pot: string; n: number }[] }
  }

  /**
   * The store gave the money back. What is left of it goes, and what was already made with it is owed. Works in any order: a refund
   * that arrives first cancels the purchase that follows.
   */
  moneyBack(userId: string, p: Purchase, heard: number): boolean {
    if (!PACKS[p.product] && !MONTHLY[p.product]) return false
    return this.db.whole(() => {
      if (!this.counted(userId, p)) this.grant(userId, p)
      const row = this.counted(userId, p)!
      if (!this.tell(row.ref, 'money', 'back', heard, 'kept')) return false
      let { count } = this.moneyLines(row.ref)
      let owed = row.delta
      if (row.reason === 'month')
        for (const { user_id, n } of this.db.rows('SELECT user_id, SUM(delta) AS n FROM ledger WHERE pot = ? GROUP BY user_id HAVING SUM(delta) > 0', row.ref) as { user_id: string; n: number }[]) {
          // Nobody used these, so nobody owes them. When the month is over they are gone anyway.
          owed -= n
          if (this.pots(user_id).some(q => q.pot === row.ref && Date.now() < q.last)) this.add(user_id, -n, 'money_back', `${row.ref}#${count++}`, { p, pot: row.ref })
        }
      const holder = this.holder(row.ref) ?? row.user_id
      if (owed > 0) this.add(holder, -owed, 'money_back', `${row.ref}#${count}`, { p })
      this.settle(holder)
      return true
    })
  }

  /** The store took its refund back (Apple does this after a dispute). Everything the refund did is turned around. */
  moneyBackUndone(userId: string, p: Purchase, heard: number): boolean {
    if (!PACKS[p.product] && !MONTHLY[p.product]) return false
    return this.db.whole(() => {
      if (!this.counted(userId, p)) this.grant(userId, p)
      const { ref } = this.counted(userId, p)!
      if (!this.tell(ref, 'money', 'kept', heard, 'kept')) return false
      const { count, open } = this.moneyLines(ref)
      open.forEach((r, k) => {
        this.add(r.user_id, -r.n, 'money_back_undone', `${ref}#${count + k}`, { p, pot: r.pot })
        this.keepAWhile(r.user_id, r.pot, -r.n)
      })
      for (const r of open) this.settle(r.user_id)
      return true
    })
  }

  /** Credits given by hand, for a reviewer or a customer who had bad luck. They never end. */
  gift(userId: string, credits: number, why: string): void {
    this.db.whole(() => {
      this.add(userId, credits, 'gift', `${why}:${randomUUID()}`)
      this.settle(userId)
    })
  }

  /** -1 while a video is paid for, 0 when it isn't (yet, or any more). */
  private paidFor(userId: string, videoId: string): { open: number; times: number } {
    return this.one("SELECT COALESCE(SUM(delta), 0) AS open, COUNT(*) AS times FROM ledger WHERE user_id = ? AND reason IN ('video', 'video_back') AND ref >= ? AND ref < ?", userId, `${videoId}#`, `${videoId}$`) as { open: number; times: number }
  }

  /** Takes one credit for a video that isn't paid for yet: from what ends soonest, and last from what never ends. False when there is none left. */
  charge(userId: string, videoId: string): boolean {
    return this.db.whole(() => {
      const { open, times } = this.paidFor(userId, videoId)
      if (open < 0) return true
      if (this.balance(userId) < 1) return false
      const now = Date.now()
      const pot = this.pots(userId).find(p => p.n > 0 && p.starts <= now && now < p.last)?.pot ?? ''
      return this.add(userId, -1, 'video', `${videoId}#${times}`, { pot })
    })
  }

  /** Gives that credit back to where it came from, if one was taken and not given back yet. */
  refund(userId: string, videoId: string): boolean {
    return this.db.whole(() => {
      const { open, times } = this.paidFor(userId, videoId)
      if (open >= 0) return false
      const { pot } = this.one("SELECT pot FROM ledger WHERE reason = 'video' AND ref = ?", `${videoId}#${times - 1}`) as { pot: string }
      this.add(userId, 1, 'video_back', `${videoId}#${times}`, { pot })
      // The money for that month was given back, so this video was owed, or was paid for with a bought one since.
      if (pot && this.paidBack(pot)) this.shift('owed', 1, { userId, pot }, { userId, pot: '' })
      else this.keepAWhile(userId, pot, 1)
      this.settle(userId)
      return true
    })
  }

  /** The monthly plan this person has right now, or null. */
  monthly(userId: string): Monthly | null {
    const now = Date.now()
    const theirs = this.pots(userId).filter(p => {
      if (p.starts > now || now >= p.last || p.state === 'over' || this.holder(p.pot) !== userId) return false
      // Cancelled and paid back: there is nothing left of it, and they may want to begin again.
      return p.state !== 'off' || !this.paidBack(p.pot)
    })
    const p = theirs.sort((a, b) => b.starts - a.starts)[0]
    if (!p) return null
    const { of } = this.one("SELECT delta AS of FROM ledger WHERE reason = 'month' AND ref = ?", p.pot) as { of: number }
    return { left: p.n, of, ends: p.ends, state: p.state === 'off' || p.state === 'trouble' ? p.state : 'on' }
  }

  /** A month is over, the next one should have come, and nobody has told us. Then it is time to ask. The stores try to get their money for up to 60 days. */
  overdue(userId: string): boolean {
    const now = Date.now()
    const all = this.pots(userId)
    return all.some(p => (p.state === 'on' || p.state === 'trouble') && p.ends <= now && now < p.ends + 60 * DAY && !all.some(q => storeOf(q.pot) === storeOf(p.pot) && q.starts > p.starts) && this.holder(p.pot) === userId)
  }

  /** `pot`: which month a line is about. Empty: what never ends. */
  history(userId: string): { delta: number; reason: string; ref: string; at: number; pot: string; until: number | null }[] {
    return this.db.rows('SELECT delta, reason, ref, at, pot, until_at AS until FROM ledger WHERE user_id = ? ORDER BY id', userId) as { delta: number; reason: string; ref: string; at: number; pot: string; until: number | null }[]
  }
}

const storeOf = (ref: string) => ref.split(':')[0]

export const hashOf = (s: string) => createHash('sha256').update(s).digest('hex')
