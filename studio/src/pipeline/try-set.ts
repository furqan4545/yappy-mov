// Tries out the shared drawings Claude wrote (lib/set.js). They are code, so they run here, in a program of their own that
// Node gives no rights at all: no files, no other programs, no network, no settings, and only a few seconds.
// tools.ts starts it. In: the code. Out: a JSON list of what is wrong with it.
import { Script, createContext } from 'node:vm'

let js = ''
process.stdin.setEncoding('utf8')
for await (const part of process.stdin) js += part

const out: string[] = []
// Stands in for the whole kit: it can be called, looked into and used as a number, and never complains.
const any: unknown = new Proxy(function () {}, { apply: () => any, construct: () => ({}), get: (_, k) => (k === Symbol.toPrimitive ? () => 0.5 : any) })
const window: Record<string, unknown> = { Kit: any }
try {
  const context = createContext({ window, Kit: window.Kit, Math, document: undefined })
  new Script(js).runInContext(context)
  // In a browser window.Set_ is also just Set_.
  context.Set_ = window.Set_
  const set = window.Set_ as Record<string, unknown> | undefined
  const make = (set as { make?: Record<string, unknown> } | undefined)?.make
  // In 3D the functions that build things sit one level deeper and get the world they build in.
  if (make && typeof make === 'object')
    for (const [name, fn] of Object.entries(make)) {
      if (typeof fn !== 'function') continue
      process.stderr.write(`${name}\n`)
      try {
        ;(fn as (...a: unknown[]) => unknown)(any, 1)
      } catch (err) {
        if (!/document|querySelector|createElement/.test((err as Error).message)) out.push(`- Set_.make.${name} fails: ${(err as Error).message}`)
      }
    }
  if (!set || typeof set !== 'object') out.push('- Put the drawings on window.Set_, for example: window.Set_ = { car(o) { … } }')
  else
    for (const [name, fn] of Object.entries(set)) {
      // What moves a drawing takes the timeline first. It has nothing to draw here, and trying it like a drawing refused whole sets.
      if (typeof fn !== 'function' || /^[^(]*\(\s*tl\b/.test(String(fn)) || /^tl\s*=>/.test(String(fn))) continue
      // Says which drawing is being tried, so an endless loop can be named.
      process.stderr.write(`${name}\n`)
      try {
        const drawn = String((fn as (o: object) => unknown)({ id: 'try', x: 500, y: 900, scale: 1 }) ?? '')
        const wrong = /NaN|undefined|\[object|(?:\sd="[^"]*(?:MM|LL|CC|,,))/.exec(drawn)
        if (wrong) out.push(`- Set_.${name} draws something broken: "${drawn.slice(Math.max(0, wrong.index - 40), wrong.index + 40)}". Give every setting a default.`)
      } catch (err) {
        if (!/document|querySelector|createElement/.test((err as Error).message)) out.push(`- Set_.${name}({ id, x, y, scale }) fails: ${(err as Error).message}`)
      }
    }
} catch (err) {
  out.push(`- It doesn't run: ${(err as Error).message}`)
}
process.stdout.write(JSON.stringify(out))
