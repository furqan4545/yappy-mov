import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { cleanSvg, cutSvg, faceCrop, fits, iconsIn, whoIs } from '../src/pipeline/real/brand.ts'
import { googleResults, openChrome, privateHost, publicUrl } from '../src/pipeline/real/chrome.ts'
import { gatherReal, searches } from '../src/pipeline/real/find.ts'
import { findThing, lines, pageMark, readPage, tidyPage, toSpots, typedText, wall, whereIs, type PageFacts, type PageRead } from '../src/pipeline/real/look.ts'
import type { Want } from '../src/pipeline/real/types.ts'
import { anyGood, facts, pickOfficial, readHits, website, type Entity } from '../src/pipeline/real/wiki.ts'

test('the own computer and the home network are never opened', () => {
  for (const h of ['localhost', 'a.localhost', '127.0.0.1', '10.1.2.3', '192.168.0.1', '172.20.1.1', '169.254.169.254', '100.100.1.1', '0.0.0.0', '[::1]', '[fd00::1]', '[::ffff:192.168.0.1]', 'printer.local', 'router', 'nas.home.arpa']) assert.ok(privateHost(h), h)
  for (const h of ['shopify.com', '8.8.8.8', '172.32.0.1', '[2606:4700::1111]']) assert.ok(!privateHost(h), h)
  for (const u of ['file:///etc/passwd', 'http://localhost:3000', 'localhost:3000/a', 'http://2130706433/', 'http://0x7f.1/', 'https://me:pw@shopify.com', 'chrome://version', 'javascript:alert(1)']) assert.throws(() => publicUrl(u), u)
  assert.ok(googleResults('https://www.google.com/search?q=a') && googleResults('google.co.uk/search?q=a') && !googleResults('https://www.google.com/?hl=en') && !googleResults('https://a.com/google.com/search'))
  assert.equal(publicUrl('shopify.com/tools').href, 'https://shopify.com/tools')
})

test('a want that can not be opened is missing, with a plain reason', async () => {
  const root = mkdtempSync(join(tmpdir(), 'real-'))
  const want = (id: string, url: string): Want => ({ id, kind: 'page', what: 'x', url, steps: [], show: [] })
  const heard: string[] = []
  try {
    const g = await gatherReal({ root, wants: [want('home', 'http://192.168.1.1/'), want('../up', 'https://shopify.com')], onEach: (w, why) => heard.push(`${w.id}: ${why}`) })
    assert.equal(g.reals.length, 0)
    assert.match(g.missing.find(m => m.id === 'home')!.why, /not a public website/)
    assert.equal(heard.length, 2)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

const word = (t: string, x: number, y: number, h = 20) => ({ t, x, y, w: t.length * 8, h })
const read: PageRead = {
  title: 't', url: 'u', height: 3000,
  pieces: [
    { tag: 'h1', box: null, text: '', size: 40, words: [word('Your', 16, 100, 40), word('big', 60, 100, 40), word('idea,', 16, 150, 40), word('named', 70, 150, 40)] },
    { tag: 'p', box: null, text: '', size: 16, words: [word('Free', 16, 250), word('Generate', 60, 250), word('names', 140, 250)] },
    { tag: 'button', box: { x: 16, y: 300, w: 398, h: 44 }, text: 'Generate', size: 16, words: [word('Generate', 180, 312)] },
    { tag: 'p', box: null, text: '', size: 16, words: [word('Far', 16, 2900), word('down', 50, 2900)] },
  ],
}

test('places: whole things, their lines, and the phrases the camera wants', () => {
  assert.deepEqual(lines(read.pieces[0]!.words).map(l => l.map(w => w.t).join(' ')), ['Your big', 'idea, named'])
  const spots = toSpots(read, ['your big idea', 'Generate', 'not there'], 0, 2400)
  const of = (tag: string) => spots.filter(s => s.tag === tag).map(s => s.text)
  assert.deepEqual(of('show'), ['your big idea', 'Generate'])
  assert.deepEqual(of('h1'), ['Your big idea, named'])
  assert.deepEqual(of('line'), ['Your big', 'idea, named'])
  assert.deepEqual(of('button'), ['Generate'])
  assert.ok(!spots.some(s => s.text === 'Far down'))
  // The button that says exactly this, not the sentence with the same word above it.
  assert.equal(whereIs(read, 'generate')!.y, 300)
  assert.equal(toSpots(read, [], 2800, 200)[0]!.y, 100)
})

test('robot checks, sign-ins, errors and paywalls are walls', () => {
  const f = (o: Partial<PageFacts>): PageFacts => ({ url: 'https://a.com/x', title: 'Page', text: 'Hello there', length: 11, robot: false, password: false, ...o })
  assert.equal(wall(f({}), 200), null)
  assert.match(wall(f({ title: 'Just a moment...' }), 403)!, /robot/)
  assert.match(wall(f({ url: 'https://www.google.com/sorry/index' }), 429)!, /robot/)
  assert.match(wall(f({ url: 'https://a.com/login?next=1' }), 200)!, /sign-in/)
  assert.match(wall(f({}), 404)!, /404/)
  // An error page that says everything is fine (200).
  assert.match(wall(f({ title: 'ERROR: The request could not be satisfied' }), 200)!, /let us in|error/)
  assert.equal(wall(f({ title: 'Error handling in Go', text: 'x'.repeat(3000), length: 3000 }), 200), null)
  assert.match(wall(f({ text: 'Subscribe to continue reading' }), 200)!, /paywall/)
  // An article about captchas is not a robot check.
  assert.equal(wall(f({ text: 'How captcha works', length: 9000 }), 200), null)
})

test('the official page is on the brand’s own site', () => {
  const html = `<div class="result results_links result--ad"><a class="result__a" href="https://ad.com/ahrefs-free-tools">Ad</a></div>
    <div class="result results_links web-result"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fblog.other.com%2Fahrefs&amp;rut=1">Ahrefs free tools</a></div>
    <div class="result results_links web-result"><a class="result__a" href="https://ahrefs.com/free-seo-tools">Free SEO <b>Tools</b></a></div>
    <div class="result results_links web-result"><a class="result__a" href="http://10.0.0.1/">x</a></div>`
  const hits = readHits(html)
  assert.deepEqual(hits.map(h => h.url), ['https://blog.other.com/ahrefs', 'https://ahrefs.com/free-seo-tools'])
  assert.equal(pickOfficial('Ahrefs free tools', hits, null), 'https://ahrefs.com/free-seo-tools')
  assert.equal(pickOfficial('Something else', hits, null), null)
})

test('Wikidata: only what is true today, English first', () => {
  const claim = (value: unknown, rank = 'normal', qualifiers = {}) => ({ rank, mainsnak: { datavalue: { value } }, qualifiers })
  const e: Entity = { id: 'Q1', claims: { P154: [claim('old.svg', 'normal', { P582: [{}] }), claim('new.svg'), claim('best.svg', 'preferred'), claim('wrong.svg', 'deprecated')], P856: [claim('https://a.de', 'normal', { P407: [{ datavalue: { value: { id: 'Q188' } } }] }), claim('https://a.com', 'normal', { P407: [{ datavalue: { value: { id: 'Q1860' } } }] })] } }
  assert.deepEqual(facts(e, 'P154'), ['best.svg', 'new.svg'])
  assert.equal(website(e), 'https://a.com')
})

test('people: the name, and only the one who is meant', () => {
  assert.deepEqual(whoIs('Tobi Lütke, CEO of Shopify'), { name: 'Tobi Lütke', why: 'CEO of Shopify' })
  assert.deepEqual(whoIs('Vincent van Gogh the painter'), { name: 'Vincent van Gogh', why: 'painter' })
  assert.equal(whoIs('Tobi Lütke').why, '')
  assert.ok(fits('founder and CEO of Shopify', 'German entrepreneur, co-founder and CEO of the e-commerce company Shopify') >= 1)
  assert.ok(fits('CEO of Shopify', 'American basketball player') < 1)
  assert.ok(fits('founder of a bakery', 'founder of a car company') < 1)
  const c = faceCrop(2000, 1000, { people: 1, x: 70, y: 30, height: 30 })
  assert.ok(Math.abs(c.w / c.h - 0.8) < 0.01 && Math.abs(c.x + c.w / 2 - 1400) < 3 && c.y >= 0 && c.y + c.h <= 1000)
  assert.deepEqual(faceCrop(300, 400, {}), { x: 0, y: 0, w: 300, h: 400 })
})

test('logos: only the drawing is kept, and it can be cut', () => {
  const s = cleanSvg(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" onload="x()"><script>alert(1)</script><image href="https://a.com/x.png"/><use href="#a"/><path id="a" d="M0 0"/></svg>`)!
  assert.deepEqual(s.box, [0, 0, 200, 100])
  assert.ok(!/script|onload|a\.com/.test(s.svg) && s.svg.includes('href="#a"'))
  const cut = cutSvg(s.svg, [0, 0, 50, 100])
  assert.deepEqual([cut.w, cut.h], [256, 512])
  assert.match(cut.svg, /^<svg viewBox="0 0 50 100" width="256" height="512"/)
  assert.equal(cleanSvg('<html></html>'), null)
  assert.deepEqual(iconsIn('<link rel="icon" href="/a.png" sizes="32x32"><link rel="apple-touch-icon" href="/b.png"><link rel="icon" type="image/svg+xml" href="/c.svg"><link rel="stylesheet" href="/x.css">', 'https://a.com/p'), ['https://a.com/c.svg', 'https://a.com/b.png', 'https://a.com/a.png'])
})

test('search words lose the small words', () => {
  assert.deepEqual(searches('Cookies on a tray').slice(0, 1), ['cookies tray'])
  // "hands" is in every second clip. "dough" is what is meant.
  assert.ok(searches('hands shaping cookie dough in home kitchen').includes('dough'))
  assert.ok(!searches('hands shaping cookie dough in home kitchen').includes('hands'))
})

test('in Chrome: cookies are declined, a field is typed into, a button pressed, and everything has its place', async t => {
  const chrome = await openChrome().catch(() => null)
  if (!chrome) return t.skip('no Chrome here')
  const dir = mkdtempSync(join(tmpdir(), 'real-'))
  try {
    const tab = await chrome.tab()
    await tab.js(() => {
      document.head.innerHTML = '<meta name="viewport" content="width=device-width">'
      document.body.innerHTML = `<style>body{margin:0;font:16px Arial}</style><h1 style="margin:16px">Name it</h1>
        <label style="margin:16px">About<input name="about" placeholder=" " style="display:block;margin:16px;width:300px;height:40px"></label>
        <button id="go" style="margin:16px"><div>Generate</div></button><div id="out"></div><div style="display:none">hidden words</div><button style="visibility:hidden">ghost</button>
        <a href="#" style="display:flex;justify-content:space-between;margin:16px;border:1px solid"><span>Sunny Crumb</span><span>Get name</span></a>
        <div id="cookies" style="position:fixed;bottom:0;background:#fff;left:0;right:0">We use cookies. <button>Accept all</button><button onclick="this.parentElement.remove()">Reject all</button></div>`
      document.getElementById('go')!.onclick = () => setTimeout(() => (document.getElementById('out')!.textContent = `Names for ${(document.querySelector('input') as HTMLInputElement).value}`), 100)
    })
    assert.deepEqual(await tab.js(tidyPage), ['pressed "Reject all"'])
    assert.equal(await tab.js(() => document.getElementById('cookies')), null)
    const field = (await tab.js(findThing, 'field', 'about'))!
    await tab.click(field.x + 20, field.y + 20)
    await tab.type('cookies é', 1)
    assert.equal(await tab.js(typedText), 'cookies é')
    const before = await tab.js(pageMark)
    const press = (await tab.js(findThing, 'press', 'generate'))!
    await tab.click(press.x + press.w / 2, press.y + press.h / 2)
    await new Promise(r => setTimeout(r, 300))
    assert.notEqual((await tab.js(pageMark)).mark, before.mark)
    const spots = toSpots(await tab.js(readPage), [], 0, 860)
    const texts = spots.map(s => `${s.tag}:${s.text}`)
    for (const want of ['h1:Name it', 'input:cookies é', 'button:Generate', 'p:Names for cookies é', 'a:Sunny Crumb']) assert.ok(texts.includes(want), `${want} in ${texts}`)
    assert.equal(texts.filter(x => x === 'button:Generate').length, 1)
    assert.ok(!texts.some(x => /hidden|ghost/.test(x)))
    await tab.shot(join(dir, 'a.png'), 0, 1200)
    const png = readFileSync(join(dir, 'a.png'))
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1290, 3600])
  } finally {
    await chrome.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Chrome ends when the work is cancelled', async t => {
  const stop = new AbortController()
  const chrome = await openChrome(stop.signal).catch(() => null)
  if (!chrome) return t.skip('no Chrome here')
  const tab = await chrome.tab()
  const waiting = assert.rejects(tab.js(() => new Promise<void>(() => {})), /cancelled/)
  stop.abort()
  await waiting
})

test('a kind of page is any good page of that kind, and never a video site', () => {
  const hit = (url: string, title: string) => ({ url, title })
  const hits = [hit('https://www.youtube.com/watch?v=1', 'Wedding budget calculator'), hit('https://freebandofficial.com/', 'Free - The Official Website'), hit('https://freeweddingcalculator.com/', 'Wedding Budget Calculator for Any Country')]
  assert.equal(anyGood('free wedding budget calculator', hits as never), 'https://freeweddingcalculator.com/')
  assert.equal(anyGood('free moving box calculator', hits as never), null)
})
