// The little the accounts need from a database, so that the very same rules run on one computer (a SQLite file, see file.ts)
// and at Cloudflare (the SQLite inside a Durable Object, cloudflare/src/ledger.ts).

export type Value = string | number | null
export type Row = Record<string, unknown>

export interface Db {
  /** Several statements that give nothing back. */
  run(sql: string): void
  rows(sql: string, ...values: Value[]): Row[]
  /** Says how many rows it changed. */
  change(sql: string, ...values: Value[]): number
  /** All or nothing. */
  whole<T>(work: () => T): T
  close(): void
}
