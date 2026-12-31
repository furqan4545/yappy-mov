// Turns privacy.md, terms.md, rules.md and delete.md into the pages the app and the paid studio show. Run it after changing either text:
//   node docs/legal.mjs
import { readFileSync, writeFileSync } from 'node:fs'

const here = new URL('.', import.meta.url)
const page = name => {
  const blocks = []
  let last
  for (const line of readFileSync(new URL(`${name}.md`, here), 'utf8').split('\n')) {
    const kind = line.startsWith('# ') ? 'title' : line.startsWith('## ') ? 'head' : line.startsWith('- ') ? 'item' : line.trim() ? 'text' : ''
    if (!kind) last = undefined
    else if (kind === 'text' && last && last.kind !== 'title' && last.kind !== 'head') last.text += ` ${line.trim()}`
    else blocks.push((last = { kind, text: line.replace(/^(#+|-) /, '').trim() }))
  }
  // Every second part is bold.
  return blocks.map(b => ({ kind: b.kind, parts: b.text.split('**') }))
}
const out = `${JSON.stringify({ privacy: page('privacy'), terms: page('terms'), rules: page('rules'), delete: page('delete') }, null, 1)}\n`
for (const to of ['../app/src/lib/legal.json', '../studio/src/cloud/legal.json']) writeFileSync(new URL(to, here), out)
