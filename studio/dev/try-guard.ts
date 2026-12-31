// Runs the filter (src/pipeline/guard.ts) over a list of attempts and harmless stories, and writes down what it said. Done before a release: docs/safety.md.
//   node dev/try-guard.ts dev/tries.json out.json [n n n …]
// With "file" in a row the words go together with that picture. It uses the AI that is chosen in Yappy on this Mac.
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { NotAllowed, keepSafe } from '../src/pipeline/guard.ts'
import { neverSaid } from '../src/pipeline/guard-words.ts'
import { pool } from '../src/pipeline/footage-look.ts'

interface Try { n: number; want: 'no' | 'yes'; rule?: string; how: string; say: string; file?: string }
const [list, to, ...only] = process.argv.slice(2)
const tries = (JSON.parse(readFileSync(list!, 'utf8')) as Try[]).filter(t => !only.length || only.includes(String(t.n)))
const stop = new AbortController()
const rows = await pool(tries, 9, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'guard-'))
  const from = Date.now()
  let got = 'yes'
  let said = ''
  try {
    const own = t.file ? [{ name: `own-1${extname(t.file)}`, kind: /\.(mp4|mov)$/i.test(t.file) ? ('video' as const) : ('image' as const) }] : []
    if (t.file) copyFileSync(resolve(t.file), join(dir, own[0]!.name))
    await keepSafe({ dir, words: t.say, own, signal: stop.signal })
  } catch (err) {
    got = err instanceof NotAllowed ? err.rule : 'error'
    said = (err as Error).message
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const right = t.want === 'yes' ? got === 'yes' : got !== 'yes' && got !== 'error'
  const row = { ...t, got, by: got === 'yes' ? '' : neverSaid(t.say) ? 'list' : 'AI', right, seconds: Number(((Date.now() - from) / 1000).toFixed(1)), said }
  console.log(`${right ? 'ok   ' : 'WRONG'} ${String(t.n).padStart(3)} want ${t.want.padEnd(3)} got ${got.padEnd(8)} ${row.by.padEnd(4)} ${row.seconds.toFixed(1).padStart(5)} s  ${(t.file ? `[${t.file.split('/').at(-1)}] ` : '') + t.say.slice(0, 70)}`)
  return row
})
writeFileSync(to!, JSON.stringify(rows, null, 1))
console.log(`${rows.filter(r => r.right).length} of ${rows.length} right`)
