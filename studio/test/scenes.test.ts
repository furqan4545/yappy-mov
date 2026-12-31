import assert from 'node:assert/strict'
import { existsSync, mkdtempSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { run } from '../src/exec.ts'
import { sceneProblems, setProblems } from '../src/pipeline/tools.ts'

const scene = (inside: string) => `<template><div id="root" data-composition-id="scene1" data-width="1080" data-height="1920">${inside}</div><script>window.__timelines["scene1"] = gsap.timeline({ paused: true })</script></template>`

test('a clean scene passes', () => assert.deepEqual(sceneProblems('scene1', scene('<svg xmlns="http://www.w3.org/2000/svg"></svg><img src="assets/a.jpg">')), []))

test('a scene can’t reach the internet, the disk or the clock', () => {
  for (const bad of ['<img src="https://evil.example/x.png">', '<img src="//evil.example/x">', '<script>fetch("/x")</script>', '<img src="file:///etc/passwd">', '<img src="/Users/me/x.png">', '<img src="../../x">', '<img src="./../../../a.png">', '<img src="assets/../../../../a.png">', '<video src=/Users/me/Movies/x.mp4>', '<style>#a{background:url(/x.png)}</style>', '<script>Date.now()</script>', '<script>Math.random()</script>', '<iframe></iframe>', '<style>#a{background:url(https://evil.example/x)}</style>', '<script>import("https://evil.example/x.js")</script>', '<script>setTimeout(f,1)</script>']) assert.ok(sceneProblems('scene1', scene(bad)).length, bad)
})

test('a shared drawing with a mistake in it is found before anybody uses it', async () => {
  const first = async (js: string) => (await setProblems(js))[0]!
  assert.deepEqual(await setProblems('window.Set_ = { car(o) { return `<path d="M${o.x} ${o.y}h10"/>` } }'), [])
  assert.match(await first('window.Set_ = { car(o) { return `<path d="M${o.x + o.width} 0"/>` } }'), /NaN/)
  assert.match(await first('window.Set_ = { car(o) { return o.no.thing } }'), /fails/)
  assert.match(await first('window.Set_ = {'), /run/)
  assert.match(await first('window.Set_ = { make: { house(w) { return w.nope.bricks(oops) } } }'), /make\.house fails/)
  // The kit can be called, looked into and counted with; and the set may use its own drawings by their short name.
  assert.deepEqual(await setProblems('window.Set_ = { a(o) { return `<g>${Kit.part("bed")({ x: o.x })}${Kit.random(3)() * 2}</g>` }, b(o) { return Set_.a(o) } }'), [])
})

test('a shared drawing that never ends is stopped and named, and nothing else has to wait for it', async () => {
  let ticks = 0
  const clock = setInterval(() => ticks++, 100)
  const said = await setProblems('window.Set_ = { ok(o) { return "" }, fence(o) { let x = o.x; while (x != o.end) x += 40 } }')
  clearInterval(clock)
  assert.match(said[0]!, /never ends.*Set_\.fence/)
  assert.ok(ticks > 20, String(ticks))
})

test('a shared drawing that breaks out of its box finds nothing there', async () => {
  const mark = join(mkdtempSync(join(tmpdir(), 'yap-set-')), 'mark')
  const out = 'window.constructor.constructor("return process")()'
  const tries = {
    program: `${out}.getBuiltinModule("child_process").execSync("/usr/bin/touch ${mark}")`,
    write: `${out}.getBuiltinModule("fs").writeFileSync("${mark}", "x")`,
    read: `${out}.getBuiltinModule("fs").readFileSync("/etc/hosts", "utf8")`,
    database: `${out}.getBuiltinModule("sqlite").DatabaseSync`,
    signal: `${out}.kill(${process.pid}, 0)`,
    worker: `new (${out}.getBuiltinModule("worker_threads").Worker)("1", { eval: true })`,
    settings: `if (Object.keys(${out}.env).some(k => !/^(PATH|__CF.*)$/.test(k))) throw new Error("sees settings"); throw new Error("Access to this API has been restricted")`,
  }
  for (const [what, js] of Object.entries(tries)) assert.match((await setProblems(`window.Set_ = { a() { ${js}; return "" } }`))[0] ?? 'nothing was refused', /restricted|disallowed|undefined/i, what)
  // Going online: somebody listens here, and nobody may call.
  let calls = 0
  const listener = createServer(c => (calls++, c.destroy()))
  await new Promise<void>(r => listener.listen(0, '127.0.0.1', r))
  const port = (listener.address() as AddressInfo).port
  await setProblems(`window.Set_ = { a() { ${out}.getBuiltinModule("net").connect(${port}, "127.0.0.1").on("error", () => {}); return "" } }`)
  await setProblems(`window.Set_ = { a() { ${out}.getBuiltinModule("http").get("http://127.0.0.1:${port}/").on("error", () => {}); return "" } }`)
  assert.equal(calls, 0)
  // The same call without the box does arrive, so the check above means something.
  await run(process.execPath, ['-e', `require("net").connect(${port}, "127.0.0.1").on("close", () => {})`])
  assert.equal(calls, 1)
  listener.close()
  assert.equal(existsSync(mark), false)
})
