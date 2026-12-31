// Gives credits by hand, for a store reviewer or a customer who had bad luck. Run it on the machine of the studio:
//   node src/cloud/give.ts <user id> <credits> <why>     (a minus number takes them back)
//   node src/cloud/give.ts <user id>                     (shows the account)
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { homeDir } from '../config.ts'
import { fileDb } from './file.ts'
import { Ledger } from './ledger.ts'

const [, , user, amount, ...why] = process.argv
const file = join(homeDir(), 'cloud.db')
const n = Number(amount ?? 0)
if (!user || !Number.isInteger(n) || Math.abs(n) > 1000 || (n && !why.length)) {
  console.error('node src/cloud/give.ts <user id> <credits> <why>')
  process.exit(1)
}
if (!existsSync(file)) {
  console.error(`There is no ${file}. Set YAPPERBOARD_HOME to the folder of the studio.`)
  process.exit(1)
}
const ledger = new Ledger(fileDb(file))
if (!ledger.exists(user)) {
  console.error('Nobody has that user id.')
  process.exit(1)
}
if (n) ledger.gift(user, n, why.join(' '))
for (const r of ledger.history(user)) console.log(`${new Date(r.at).toISOString()}  ${r.delta > 0 ? '+' : ''}${r.delta}  ${r.reason}  ${r.ref}${r.pot ? `  (month ${r.pot}${r.until ? `, until ${new Date(r.until).toISOString()}` : ''})` : ''}`)
console.log(`${ledger.balance(user)} credits`)
