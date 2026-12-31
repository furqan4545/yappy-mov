// The film checks itself. Small films with one mistake each, played in the real Chrome, and a small video that stops moving.
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { KIT_DIR } from '../src/config.ts'
import { ffmpeg } from '../src/exec.ts'
import { openChrome } from '../src/pipeline/real/chrome.ts'
import { inspectFilm, stillness } from '../src/pipeline/stage/inspect.ts'

const dir = mkdtempSync(join(tmpdir(), 'yap-inspect-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const chrome = await openChrome().catch(() => null)
await chrome?.close()
const skip = chrome ? false : 'no Chrome here'

const LENGTH = 8
let made = 0
/** A film of eight seconds in a folder of its own. */
function film(js: string, end = 'B.play()'): string {
  const root = join(dir, `film${++made}`)
  for (const d of ['lib', 'compositions', 'assets']) mkdirSync(join(root, d), { recursive: true })
  for (const f of ['kit.js', 'page.js', 'board.js']) cpSync(join(KIT_DIR, 'lib', f), join(root, 'lib', f))
  cpSync(join(dirname(createRequire(import.meta.url).resolve('gsap')), 'gsap.min.js'), join(root, 'lib', 'gsap.min.js'))
  cpSync(join(KIT_DIR, 'stage', 'fonts'), join(root, 'fonts'), { recursive: true })
  for (const n of ['cookie', 'speech-balloon']) cpSync(join(KIT_DIR, 'stage', 'icons', `${n}.png`), join(root, 'assets', `${n}.png`))
  writeFileSync(join(root, 'index.html'), `<html><head>${['gsap.min', 'kit', 'page', 'board'].map(f => `<script src="lib/${f}.js"></script>`).join('')}
    <style>@font-face { font-family: "Instrument Sans"; src: url("fonts/InstrumentSans.ttf"); font-weight: 400 700; } * { margin: 0; padding: 0; box-sizing: border-box; }</style></head></html>`)
  writeFileSync(join(root, 'compositions', 'film.html'), `<template>
  <div id="root" data-composition-id="film"><div id="film-art"></div></div>
  <script>
    const tl = gsap.timeline({ paused: true })
    const B = Board.stage(tl, 'film-art', { length: ${LENGTH} })
${js}
    ${end}
    window.__timelines['film'] = tl
  </script>
</template>`)
  return root
}
/** The line of the file in which the code of the test begins. */
const LINE = 6
const inspect = (js: string, end?: string) => inspectFilm(film(js, end), LENGTH)

/** Something big that never stops: every other film stands on it. */
const BUSY = `
    // The rest of the tall picture: a counter down to the lower edge.
    B.card('counter', { w: 1200, h: 900, x: 540, y: 1520, z: 1, rad: 0, color: '#0c2a24', float: 0 }).come(-1)
    const big = B.emoji('big', { src: 'assets/cookie.png', size: 460, x: 540, y: 520 })
    big.come(-0.3)
    for (let k = 0; k < 16; k++) big.to(k * 0.5 + 0.1, { x: k % 2 ? 480 : 600 }, 'pop')`

test('a film that keeps moving has nothing to fix, and says what can be heard', { skip }, async () => {
  const r = await inspect(`${BUSY}
    B.tag('a', 'Batchly', { x: 300, y: 900 }).come(1).go(3)
    B.tag('b', 'Doughjoy', { x: 780, y: 900 }).come(1.2).go(3.2)
    B.link('a', 'b', { at: 1.5, until: 2.8 })
    B.hear(1, 'pop-a', -3)
    B.hear(1.2, 'tick-b')
    B.say([{ from: 0.3, to: 4, words: [['Two', 0.3], ['good names', 0.8, 1]] }])`)
  assert.deepEqual(r, { error: null, cues: [{ at: 1, what: 'pop-a', level: -3 }, { at: 1.2, what: 'tick-b', level: 0 }], quiet: [], hollow: [], faults: [], clips: [] })
})

test('floating, blinking, a slow camera and new words in the caption are not enough', { skip }, async () => {
  const r = await inspect(`
    B.emoji('big', { src: 'assets/cookie.png', size: 460, x: 540, y: 520, float: 8 }).come(0.1).to(3, { x: 700 }).beat(5, 0.1).to(6.9, { y: 700 })
    B.badge('big', 'ok', { src: 'assets/speech-balloon.png', at: 0.3 })
    const card = B.card('card', { w: 500, h: 160, x: 540, y: 1000 }).come(0.4)
    card.layer(0, 99, l => {
      l.innerHTML = '<div style="position:absolute;left:40px;top:40px;width:5px;height:80px;background:#123"></div>'
      card.draws.push(t => (l.firstChild.style.opacity = t % 0.6 < 0.3 ? 1 : 0))
    })
    B.look(4, { z: 1.05, y: 812 }, [1.6, 1])
    B.say([{ from: 0.2, to: 7, words: [['One', 0.2], ['word', 2], ['after', 4.2], ['the', 5], ['other', 5.8]] }])`)
  assert.equal(r.quiet.length, 2, JSON.stringify(r.quiet))
  const [a, b] = r.quiet
  assert.ok(a!.from > 0.4 && a!.from < 1.2 && Math.abs(a!.to - 3) < 0.11, JSON.stringify(a))
  assert.ok(b!.from > 3.2 && b!.from < 4 && Math.abs(b!.to - 6.9) < 0.11, JSON.stringify(b))
})

test('typing, a page that turns, a badge and a number that counts are something', { skip }, async () => {
  const r = await inspect(`
    const s = B.screen('s', { states: [1, 2, 3].map(() => ({ file: 'assets/cookie.png', w: 430, h: 860 })), w: 800, h: 900, x: 540, y: 640 })
    s.come(-0.5)
    s.view(0.7, { y: 200 })
    s.type(1.4, 3, 'homemade cookies', 1, { x: 16, y: 300, w: 398, h: 56 })
    s.turn(3.7, 2)
    B.badge('s', 'ok', { src: 'assets/cookie.png', at: 4.5 })
    const c = B.card('c', { w: 400, h: 200, x: 300, y: 1180, z: 30 }).come(5)
    c.layer(0, 99, l => {
      l.innerHTML = '<div style="position:absolute;left:30px;top:30px;font:600 120px/140px sans-serif">0</div>'
      c.draws.push(t => (l.firstChild.textContent = t < 5.6 ? 0 : Math.min(99, Math.floor((t - 5.6) * 40))))
    })
    c.kick(7.99, 0, 90)`)
  assert.equal(r.error, null)
  assert.deepEqual(r.quiet, [])
})

test('every mistake a viewer would see is found, with its time and its things', { skip }, async () => {
  const r = await inspect(`${BUSY}
    B.tag('under', 'Batchly', { x: 400, y: 950 }).come(0.2).go(1.8)
    B.tag('over', 'Doughjoy', { x: 480, y: 960 }).come(0.3).go(1.8)
    B.tag('cut', 'Crumbliss', { x: 540, y: 1100 }).come(0.2).to(0.5, { x: 1040 }, 'snap').go(1.8)
    B.tag('blink', 'Cookieva', { x: 300, y: 1200 }).come(2).go(2.1)
    B.tag('left', 'Here', { x: 200, y: 900 }).come(2.4).go(4)
    B.tag('right', 'There', { x: 860, y: 900 }).come(3.4).go(4)
    B.link('left', 'right', { at: 2.8, until: 3.9 })
    B.tile('low', { src: 'assets/cookie.png', size: 420, x: 540, y: 1470 }).come(4.2).go(5.6)
    B.say([{ from: 4, to: 5.6, words: [['White', 4.1], ['words', 4.3]] }])
    const s = B.screen('page', { states: [{ file: 'assets/cookie.png', w: 430, h: 860 }], w: 500, h: 420, x: 540, y: 1080, z: 5 }).come(5.8)
    s.press(6.6, { x: 20, y: 20, w: 100, h: 40 })
    B.pointer([{ at: 6, x: 900, y: 1200 }, { at: 6.1, x: 740, y: 1240, press: 6.6 }])
    big.come(6.8, { x: 540 })
    for (const t of [7, 7.2, 7.4]) B.jolt(t)
    B.look(7.4, { x: 1100 }, [0.5, 1])
    B.emoji('gone', { src: 'assets/no-such.png' })`)
  assert.equal(r.error, null)
  const said = (what: RegExp, from: number, to: number) => {
    const f = r.faults.find(x => what.test(x))
    assert.ok(f, `${what} is missing in\n${r.faults.join('\n')}`)
    const t = parseFloat(f)
    assert.ok(t >= from && t <= to, f)
  }
  said(/tag "over" lies on the words of the tag "under"/, 0.3, 1)
  said(/tag "cut" is cut off by the right edge/, 0.5, 1.2)
  said(/tag "blink" comes and is gone again/, 1.95, 2.15)
  said(/line from "left" to "right" is shown while "right" is not there/, 2.8, 3)
  said(/tile "low" rests behind the caption "White words"/, 4.2, 4.9)
  said(/pointer presses \d+ dots away from the place on "page"/, 6.6, 6.6)
  said(/"big" is asked to come, but it is still there/, 6.8, 6.8)
  said(/picture shakes: 3 jolts/, 7, 7)
  said(/camera moves \d+ dots a second/, 7.4, 7.6)
  assert.match(r.faults[0]!, /picture "assets\/no-such\.png" is not there/)
  assert.equal(r.faults.length, 10, r.faults.join('\n'))
})

test('an empty picture is a mistake', { skip }, async () => {
  const r = await inspect(`B.emoji('big', { src: 'assets/cookie.png', size: 460, y: 520 }).come(0).go(3).come(5)`)
  assert.match(r.faults.join('\n'), /^3\.\d s: the picture is nearly empty for 1\.\d seconds\.$/)
})

test('a quarter of the tall picture that stays empty is found, from the upper edge to the lower one', { skip }, async () => {
  const r = await inspect(`
    B.emoji('big', { src: 'assets/cookie.png', size: 560, y: 765, float: 0 }).come(-0.3)
    B.card('table', { w: 1200, h: 700, y: 1600, color: '#0c2a24' }).come(3)
    B.tag('small', 'Up here', { y: 200 }).come(0.2)
    B.card('sign', { w: 900, h: 300, y: 200 }).come(6)`)
  assert.deepEqual(r.hollow.map(h => [h.where.split(' (')[0], Math.round(h.from), Math.round(h.to)]), [['the upper quarter', 0, 6], ['the lower quarter', 0, 3]])
})

test('words may stand behind a caption only when both can be read', { skip }, async () => {
  const low = (thing: string) => inspect(`${BUSY}
    ${thing}.come(1).go(4)
    B.say([{ from: 0.5, to: 4.4, words: [['Some', 0.5], ['words', 0.7], ['stand', 0.9], ['here', 1.1]] }])`)
  const [bright, dark, words, plate] = await Promise.all([
    low(`B.card('c', { w: 800, h: 300, y: 1460, color: '#f4e9d8' })`),
    low(`B.card('c', { w: 800, h: 300, y: 1460, color: '#0c3a28' })`),
    low(`B.tag('c', 'These are dark', { look: 'dark', size: 70, y: 1463 })`),
    low(`B.plate(0.4, 4.4).card('c', { w: 800, h: 300, y: 1460, color: '#f4e9d8' })`),
  ])
  assert.match(bright!.faults.join('\n'), /card "c" rests behind the caption/)
  assert.deepEqual(dark!.faults, [])
  assert.deepEqual(plate!.faults, [])
  assert.match(words!.faults.join('\n'), /tag "c" rests behind the caption/)
})

test('a mistake in the code comes back with its line', { skip }, async () => {
  const error = async (js: string, end?: string) => (await inspect(js, end)).error ?? 'nothing was said'
  const [typo, name, late, noPlay] = await Promise.all([
    error(`    const a = 1\n    const b = = 2`),
    error(`    const a = 1\n    B.things.get('nobody').go(3)`),
    error(`    B.tile('a', { src: 'assets/cookie.png' }).come(0)\n    B.link('a', 'nobody', { at: 3 })`),
    error(BUSY, ''),
  ])
  assert.ok(typo!.includes(` Line ${LINE + 1}: const b = = 2`), typo)
  assert.ok(name!.includes(` Line ${LINE + 1}: B.things.get('nobody').go(3)`), name)
  assert.match(late!, /there is no "nobody".*It happens 3\.\d+ seconds into the film/)
  assert.match(noPlay!, /B\.play\(\) is missing/)
  assert.match((await inspectFilm(join(dir, 'nothing'), 3)).error!, /not there/)
})

test('the film can reach nothing outside itself', { skip }, async () => {
  // Each of these works in an ordinary page. What still works here is said in the error.
  const tries = {
    'data by request': `const x = new XMLHttpRequest(); x.open('GET', 'data:text/plain,hello', false); x.send()`,
    file: `const x = new XMLHttpRequest(); x.open('GET', 'file:///etc/hosts', false); x.send()`,
    network: `const x = new XMLHttpRequest(); x.open('GET', 'http://192.0.2.1/', false); x.send()`,
    'the page around it': `parent.document.title`,
    'the address': `top.location.href = 'http://192.0.2.1/'`,
    storage: `localStorage.setItem('a', '1')`,
    calls: `new RTCPeerConnection()`,
    sockets: `new WebSocket('ws://192.0.2.1/')`,
    'a frame': `const f = document.createElement('iframe'); document.body.append(f); f.contentWindow.document.title`,
  }
  const r = await inspect(`    const open = []\n${Object.entries(tries).map(([what, js]) => `    try { ${js}; open.push('${what}') } catch {}`).join('\n')}\n    throw new Error('open: ' + open.join(', ') + '.')`)
  assert.match(r.error!, /^open: \. /)
  assert.match((await inspect(`${BUSY}\n    location.href = 'http://192.0.2.1/'`)).error!, /leaves its page/)
})

test('a film that never ends stops when the work is cancelled', { skip, timeout: 20_000 }, async () => {
  const stop = new AbortController()
  const waiting = assert.rejects(inspectFilm(film('    while (true) {}'), LENGTH, stop.signal))
  setTimeout(() => stop.abort(), 1500)
  await waiting
})

test('a video that stops moving is found out', async () => {
  const file = join(dir, 'stops.mp4')
  // Two seconds that move, two that stand still, two that move.
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=270x480:r=30:d=4', '-vf', "loop=loop=60:size=1:start=60,setpts=N/30/TB", '-t', '6', '-pix_fmt', 'yuv420p', file])
  const r = await stillness(file)
  assert.equal(r.spans.length, 1, JSON.stringify(r))
  assert.ok(Math.abs(r.spans[0]!.from - 2) < 0.21 && Math.abs(r.spans[0]!.to - 4) < 0.21, JSON.stringify(r.spans))
  assert.ok(Math.abs(r.still - 1 / 3) < 0.06 && r.low >= r.still, JSON.stringify(r))
})
