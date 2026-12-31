import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { test } from 'node:test'

// The Mac app has nothing of src/cloud in it. Once something the app needs asked for a file from there, and the app didn't start.
test('nothing the Mac app starts with needs the paid studio', () => {
  const src = join(import.meta.dirname, '..', 'src')
  const seen = new Set<string>()
  const wrong: string[] = []
  const follow = (file: string, from: string): void => {
    if (seen.has(file)) return
    seen.add(file)
    const name = relative(src, file)
    if (name.startsWith('cloud/')) return void wrong.push(`${from} -> ${name}`)
    assert.ok(existsSync(file), `${from} asks for ${name}, which isn't there`)
    for (const m of readFileSync(file, 'utf8').matchAll(/^(?:import|export)\s(?!type\b)[^'"]*?from\s+'(\.[^']+)'|^import\s+'(\.[^']+)'/gm)) follow(join(dirname(file), (m[1] ?? m[2])!), name)
  }
  for (const f of ['cli.ts', 'pipeline/kit-mcp.ts', 'pipeline/footage-mcp.ts', 'pipeline/brain-test-mcp.ts']) follow(join(src, f), 'the start')
  assert.deepEqual(wrong, [])
  assert.ok(seen.size > 40)
})
