// The line between phone and Mac comes and goes: Wi-Fi, 5G, a closed app. Nobody should see that, as long as it is back in a moment.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { boot, sleep } from './stand-ins/boot.mjs'
import { network } from './stand-ins/network.mjs'

let k, asked = []
before(async () => {
  k = await boot()
  k.sync.away.tellMs = 600
  k.sync.away.ms = 20
  k.sync.startSync()
  const real = globalThis.fetch
  globalThis.fetch = (u, o = {}) => (asked.push([o.method ?? 'GET', new URL(u).pathname + new URL(u).search]), real(u, o))
})
after(() => (k.close(), setTimeout(() => process.exit(), 50)))
async function making(ms = 4000) {
  k.makeMs = ms
  const id = await k.record()
  k.sync.makeIt(id, 'auto', 'own')
  await k.until(() => k.item(id).phase === 'making')
  return id
}
/** Everything the person is told about this video while `work` goes on. */
async function told(id, work) {
  const said = new Set(), stop = k.lib.library.subscribe(() => k.item(id)?.problem && said.add(k.item(id).problem))
  try { await work() } finally { stop() }
  return [...said]
}

test('cut for a moment: nothing is said, and it goes on', async () => {
  const id = await making(2500)
  assert.deepEqual(await told(id, async () => {
    k.sleep()
    await sleep(60)
    await k.offline(async () => (k.open(), await sleep(150)))
    await k.until(() => k.item(id).phase === 'ready', 'the film', 6000)
  }), [])
})

test('really out of reach: it is said, and gone within a second when the Mac is back, not with the next news', async () => {
  const id = await making(9000)
  await k.offline(async () => {
    k.sleep()
    await sleep(40)
    k.open()
    await k.until(() => k.item(id).problem, 'saying so', 5000)
    assert.match(k.item(id).problem, /Can’t reach/)
  })
  const at = Date.now()
  k.sync.tryAgain(id)
  await k.until(() => !k.item(id).problem, 'taking it back', 3000)
  assert.ok(Date.now() - at < 1000, `${Date.now() - at} ms`)
  k.sync.stopMaking(id)
})

test('it was said, then the app was closed and opened again: the old message is gone at once', async () => {
  const id = await making(9000)
  k.lib.patchItem(id, { problem: 'Can’t reach My Mac.', cut: true })
  k.reopen()
  assert.equal(k.item(id).problem, undefined)
  // Something that isn't about the line stays.
  k.lib.patchItem(id, { problem: 'Finish the setup in Yappy on your Mac.' })
  k.reopen()
  assert.match(k.item(id).problem ?? '', /Finish the setup/)
  k.sync.stopMaking(id)
})

test('out of the Wi-Fi: it doesn’t wait for the old way, it asks again at once', async () => {
  const id = await making(9000)
  network(true, 'WIFI')
  await sleep(200)
  asked = []
  network(true, 'CELLULAR')
  await k.until(() => asked.some(a => a[1].startsWith('/health')) && asked.some(a => a[1].startsWith('/v1/videos/')), 'asking anew', 800)
  assert.equal(k.item(id).problem, undefined)
  k.sync.stopMaking(id)
})

test('the app is closed: the Mac hears it, so the phone doesn’t count as lost', async () => {
  asked = []
  k.app.go('background')
  await k.until(() => asked.some(a => a[0] === 'POST' && a[1] === '/v1/asleep'), 'saying so')
  k.app.go('active')
})
