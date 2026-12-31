// Shows Claude a few pictures and asks one short question about them. Uses the same small tool as the "clips" style.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isCloud } from '../../config.ts'
import { askClaude } from '../claude.ts'
import { footageTools, saveList, type FootageBook, type Numbered } from '../footage-tools.ts'

export interface Look {
  /** An empty folder of its own. */
  dir: string
  pictures: string[]
  list: Numbered[]
  system: string
  prompt: string
  schema: object
  signal: AbortSignal
}

export async function look<T>(o: Look): Promise<Partial<T>> {
  const book: FootageBook = { dir: o.dir, own: o.dir, sheets: o.pictures }
  saveList(book, o.list)
  const file = join(o.dir, 'book.json')
  writeFileSync(file, JSON.stringify(book))
  const { data } = await askClaude({
    dir: o.dir, system: o.system, prompt: o.prompt, schema: o.schema, effort: 'low', quick: true, timeoutMs: 45_000, signal: o.signal,
    kit: { command: process.execPath, args: [join(import.meta.dirname, '../footage-mcp.ts'), file], env: {} },
    ...(isCloud() ? { tools: footageTools(book) } : {}),
  })
  return (data ?? {}) as Partial<T>
}
