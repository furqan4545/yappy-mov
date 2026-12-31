// The accounts in one SQLite file on this computer.
import { chmodSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { Db } from './db.ts'

export function fileDb(file: string): Db {
  const db = new DatabaseSync(file)
  if (file !== ':memory:') chmodSync(file, 0o600)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = FULL;
  `)
  return {
    run: sql => db.exec(sql),
    rows: (sql, ...values) => db.prepare(sql).all(...values),
    change: (sql, ...values) => Number(db.prepare(sql).run(...values).changes),
    /** One at a time, also when a second program has the file open. */
    whole(work) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const r = work()
        db.exec('COMMIT')
        return r
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    },
    close: () => db.close(),
  }
}
