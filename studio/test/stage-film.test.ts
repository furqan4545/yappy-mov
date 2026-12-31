import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { KIT_DIR } from '../src/config.ts'
import type { Cut } from '../src/pipeline/cut.ts'
import type { Plan } from '../src/pipeline/plan.ts'
import { wanted } from '../src/pipeline/plan.ts'
import { luminance } from '../src/pipeline/project.ts'
import type { Real } from '../src/pipeline/real/types.ts'
import { inPlainWords, stageTools, tryFilm } from '../src/pipeline/stage/desk.ts'
import { fetchIcons, grounds, inActs, linesProblem, readBook, saveAct, saveLines, writeFilm } from '../src/pipeline/stage/film.ts'
import { searchIcons } from '../src/pipeline/stage/icons.ts'
import { stageKit } from '../src/pipeline/stage/sound.ts'

const spoken = (text: string, each = 0.4): Cut['words'] => text.split(' ').map((w, i) => ({ i, src: i, text: w, start: 0.3 + i * each, end: 0.3 + i * each + each * 0.8 }))
const page = (id: string, states = 1): Real => ({ id, kind: 'page', what: id, title: id, source: 'https://example.org/', credit: null, scale: 3, states: Array.from({ length: states }, (_, n) => ({ file: `assets/real/${id}-${n + 1}.png`, w: 430, h: 2400, spots: [{ text: 'Shopify name generator', tag: 'a', x: 40, y: 400, w: 200, h: 20 }] })) })
const film = (words: Cut['words'], seconds: number, reals: Real[] = []) => writeFilm({ dir: mkdtempSync(join(tmpdir(), 'yap-film-')), plan: { look: { ground: '#14804f' } } as Plan, cut: { seconds, words } as Cut, language: 'en', reals })

test('who asks for an explainer gets the approved look', () => {
  assert.equal(wanted('explainer'), 'real')
  assert.equal(wanted('cartoon'), 'cartoon')
})

test('white words stand out on every ground', () => {
  for (const c of ['#ffffff', '#ffe600', '#000000', '#14804f', '#e31837', '#1877f2']) for (const g of grounds(c)) assert.ok(1.05 / (luminance(g) + 0.05) > 3.2, `${c} gives ${g}`)
})

test('the words on screen are the words of the voice, all of them, once', () => {
  const said = spoken('Shopify is for online stores. So why does it do that?')
  assert.equal(linesProblem(['Shopify is for *online stores.*', 'So why does it *do that?*'], said), null)
  assert.match(linesProblem(['Shopify is for *online shops.*', 'So why does it do that?'], said)!, /"shops\.".*"stores\."/)
  assert.match(linesProblem(['Shopify is for online stores.'], said)!, /goes on.*So why/)
  assert.match(linesProblem(['Shopify is for *online stores.', 'So why does it do that?'], said)!, /star/)
})

test('a film that is only half written already runs, and a mistake is told with its place in the act', async () => {
  const root = film(spoken('Cookies are good for you and for me too'), 4)
  saveLines(root, ['Cookies are *good*', 'for you and *for me* too'])
  saveAct(root, { n: 1, from: 0, to: 4 }, 'B.emoji("ck", { src: E("cookie"), size: 400 }).come(0.1)\nT.get("nobody").go(2)')
  await fetchIcons(root)
  const r = await tryFilm(root)
  assert.match(r.error!, /Act 1, line 2/)
  assert.deepEqual(inPlainWords(r).length, 1)
  saveAct(root, { n: 1, from: 0, to: 4 }, 'B.emoji("ck", { src: E("cookie"), size: 400 }).come(0.1)')
  const ok = await tryFilm(root)
  assert.equal(ok.error, null)
  // One cookie that then only sits there for four seconds is what the user called boring.
  assert.ok(ok.quiet.length, 'the hole is found')
  assert.match(inPlainWords(ok, { from: 0, to: 4 }).join(' '), /Nothing happens from/)
  assert.equal(inActs(root, 'No place here.'), 'No place here.')
})

test('an act can’t reach the internet, the clock or the stage itself', async () => {
  const root = film(spoken('One two three'), 3)
  const tools = stageTools({ root, scenes: [], mine: [], real: join(root, '..', 'real.json'), only: 'stage' })
  const write = tools.find(t => t.name === 'write_act')!
  for (const bad of ['fetch("/x")', 'const i = new Image(); i.src = "https://evil.example/x.png"', 'Math.random()', 'Date.now()', 'setTimeout(f, 1)', 'B.play()', 'B.tell(["x"])', '</script><script>']) {
    const r = await write.run({ n: 1, from: 0, to: 3, js: bad })
    assert.ok(r.failed, bad)
    assert.match(r.text, /Not saved/)
  }
  assert.equal(readBook(root).acts.length, 0)
})

test('the approved film runs from the kit without a mistake or a hole, and all its icons and sounds are there', async () => {
  const dir = join(KIT_DIR, 'stage', 'example')
  const { acts, words, lines } = JSON.parse(readFileSync(join(dir, 'film.json'), 'utf8')) as { acts: { n: number; from: number; to: number }[]; words: string; lines: string[] }
  const said = [...words.matchAll(/(\S+)\(([\d.]+)\)/g)].map((m, i) => ({ i, src: i, text: m[1]!, start: Number(m[2]), end: Number(m[2]) + 0.25 }))
  const code = acts.map(a => readFileSync(join(dir, `act${a.n}.js`), 'utf8'))
  const ids = new Set(code.join('\n').match(/(?<=\b[RL]\(['"])[a-z-]+/g))
  for (const m of ['gymshark', 'allbirds', 'feastables', 'glossier', 'liquid-death', 'kylie', 'magic-spoon', 'olipop', 'colourpop', 'death-wish-coffee', 'steve-madden', 'mudwtr', 'hubspot', 'indeed', 'quickbooks', 'buffer', 'medium', 'neilpatel']) ids.add(m).add(`${m}-logo`)
  const root = film(said, 75.4, [...ids].map(id => page(id, 3)))
  assert.equal(linesProblem(lines, said), null)
  saveLines(root, lines)
  acts.forEach((a, k) => saveAct(root, a, code[k]!))
  // The icons themselves are tested elsewhere; here their names have to be right, also without the internet.
  for (const n of new Set(code.join('\n').match(/(?<=E\(')[a-z0-9-]+/g))) assert.ok(searchIcons(n.replaceAll('-', ' '), 40).some(i => i.name === n), n)
  await fetchIcons(root)
  const r = await tryFilm(root)
  assert.equal(r.error, null)
  assert.deepEqual(r.quiet, [])
  const known = new Set(stageKit().sounds.map(s => s.name))
  assert.deepEqual([...new Set(r.cues.map(c => c.what))].filter(w => !known.has(w)), [])
  assert.ok(r.cues.length / 75.4 > 4, `${r.cues.length} sounds`)
})
