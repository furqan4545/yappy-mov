// The app's real sending code against the real studio server. Only the slow part, making the video, is a stand-in.
import './hooks.mjs'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const sleep = ms => new Promise(r => setTimeout(r, ms))
const STUDIO = new URL('../../../studio/src/', import.meta.url)
const APP = new URL('../../src/lib/', import.meta.url)

export async function boot({ cloud, credits } = {}) {
  const run = mkdtempSync(join(tmpdir(), 'yap-phone-'))
  const phone = join(run, 'phone')
  mkdirSync(phone)
  Object.assign(process.env, { YAPPERBOARD_HOME: join(run, 'studio'), YAPPERBOARD_BROLL: join(run, 'My clips'), PHONE: phone })
  const at = async (base, file) => import(new URL(file, base).href)
  const { loadToken, setCloud } = await at(STUDIO, 'config.ts')
  const { Store } = await at(STUDIO, 'store.ts')
  const { Runner } = await at(STUDIO, 'runner.ts')
  const { WAIT, bill, makeServer } = await at(STUDIO, 'server.ts')
  if (cloud) setCloud(true)
  const token = cloud ? '' : loadToken()
  const store = new Store()
  const k = { store, phone, made: [], makeMs: 60, closeMs: 0, fail: false }
  k.runner = new Runner(store, {
    parallel: 1,
    forget: !!cloud,
    onFail: v => { if (cloud && v.owner && v.charged) { cloud.refund(v.owner, bill(v)); store.update(v.id, { charged: false }) } },
    make: async o => {
      k.made.push({ style: o.video.styleChoice, files: o.video.files.map(f => f.name), ...(o.video.broll ? { broll: true } : {}) })
      await new Promise((ok, no) => {
        const t = setTimeout(ok, k.makeMs)
        o.signal.addEventListener('abort', () => (clearTimeout(t), setTimeout(no, k.closeMs, new Error('Cancelled'))))
      })
      if (k.fail) throw new Error('pretend trouble')
      const [file, poster] = [join(o.dir, 'f.mp4'), join(o.dir, 'p.jpg')]
      writeFileSync(file, `film as ${o.video.styleChoice}`)
      writeFileSync(poster, 'poster')
      return { file, poster, costUsd: 0, took: 1, result: { seconds: 5, bytes: 1, width: 1, height: 1, credits: [] } }
    },
  })
  k.clips = process.env.YAPPERBOARD_BROLL
  const server = makeServer({ store, runner: k.runner, token, cloud, chooser: true, readiness: () => k.ready })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}`
  if (cloud) process.env.EXPO_PUBLIC_CLOUD_URL = url
  globalThis.__secure = new Map([cloud ? ['session', JSON.stringify({ token: 't', userId: 'u', credits })] : ['computer', JSON.stringify({ name: 'My Mac', token, urls: [url] })]])
  globalThis.__DEV__ = false
  k.sync = await at(APP, 'sync.ts')
  // Everything is said at once here. How long a cut is kept quiet has its own test.
  k.sync.away.tellMs = 0
  k.lib = await at(APP, 'library.ts')
  k.cloud = await at(APP, 'cloud.ts')
  k.studio = await at(APP, 'studio.ts')
  k.voice = await at(APP, 'voice.ts')
  k.broll = await at(APP, 'broll.ts')
  k.connect = await at(APP, 'connect.ts')
  k.settings = (await at(APP, 'settings.ts')).settings
  k.net = (await import('./fs.mjs')).net
  k.app = (await import('./rn.mjs')).AppState
  k.notes = (await import('./notif.mjs')).log
  k.perm = (await import('./notif.mjs')).perm
  k.ios = (await import('./expo.mjs')).ios
  k.notify = await at(APP, 'notify.ts')
  k.waits = WAIT
  /** Every time the person was told something about this video. */
  k.news = id => k.notes.filter(n => n[0] === 'show' && n[1] === `news-${id}`).map(n => n[2])
  k.record = async (seconds = 20) => {
    const f = join(phone, `rec-${Math.random()}.m4a`)
    writeFileSync(f, 'voice voice voice')
    return (await k.lib.addRecording(f, seconds, [0.5])).id
  }
  k.item = id => k.lib.getItem(id)
  k.addPhoto = (id, n) => {
    writeFileSync(k.lib.fileOf(id, `own-${n}.jpg`).p, `photo ${n}`)
    k.lib.patchItem(id, i => ({ own: [...i.own, { name: `own-${n}.jpg`, kind: 'image' }] }))
  }
  k.film = id => k.lib.filmOf(id).textSync()
  k.until = async (check, what = 'it', ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(15)) if (check()) return
    throw new Error(`${what} never happened`)
  }
  // The app's own connection. What was open when the app fell asleep never comes back, and iOS's own calls aren't part of it.
  let asleep = false, naps = 0
  const internet = globalThis.fetch
  /** The computer's address on the internet, when it has one, as it stands on the public notice board. No test asks the real one. */
  k.outside = null
  const line = async (to, o) => {
    if (String(to).startsWith('https://ntfy.sh/')) return new Response(k.outside ? JSON.stringify({ event: 'message', message: btoa(JSON.stringify({ url: k.outside })) }) : '')
    return internet(k.outside ? String(to).replace(k.outside, url) : to, o)
  }
  const never = o => new Promise((_, no) => o?.signal?.addEventListener('abort', () => no(new TypeError('Aborted'))))
  globalThis.fetch = async (url, o) => {
    if (asleep) return never(o)
    const nap = naps
    const r = await line(url, o).catch(e => (nap === naps ? Promise.reject(e) : never(o)))
    return nap === naps ? r : never(o)
  }
  Object.assign(k.ios, { fetch: line, line, wake: () => void (asleep = false) })
  const real = globalThis.fetch
  k.offline = async work => {
    const was = globalThis.fetch
    globalThis.fetch = async () => { throw new TypeError('Network request failed') }
    try { await work() } finally { globalThis.fetch = was }
  }
  /**
   * A computer that has voices, whatever the studio next door can do: it answers /v1/voice itself, and everything else
   * goes on to the real one. `voice` null: a program from before voices. `k.asked` holds what the phone sent.
   */
  k.withVoice = async (voice, work) => {
    k.asked = []
    const reply = (status, body) => new Response(JSON.stringify(body), { status })
    globalThis.fetch = async (url, o = {}) => {
      const { pathname } = new URL(url)
      if (pathname === '/v1/voice') {
        k.asked.push({ what: `${o.method} ${o.body ?? ''}`.trim(), signed: /^Yap t=/.test(o.headers?.Authorization ?? '') })
        if (!voice) return reply(404, { error: 'not_found', message: 'Nothing here.' })
        if (o.method === 'POST') voice = { ...voice, state: 'none' }
        if (o.method === 'DELETE') voice = { ...voice, state: 'off', name: null }
        return reply(200, { voice })
      }
      if (pathname === '/v1/videos' && o.method === 'POST') k.asked.push({ what: 'video', aiVoice: JSON.parse(o.body).aiVoice })
      return real(url, o)
    }
    try { await k.voice.refreshVoice(); k.asked = []; await work() } finally { globalThis.fetch = real }
  }
  /** The phone in a pocket. The app is awake again when a call that iOS holds for it is answered (still in the background), or when it is opened. */
  k.sleep = () => (k.app.go('background'), naps++, (asleep = true))
  k.open = () => ((asleep = false), k.app.go('active'))
  /** iOS ends the app while it sleeps. Only what is in its files is still there afterwards. */
  k.kill = () => {
    k.sleep()
    k.ios.running = false
    k.app.forget()
    for (const all of Object.values(k.ios.listeners)) all.clear()
    k.ios.island.clear()
  }
  let runs = 0
  /** ... and it is opened once more. */
  k.restart = async () => {
    asleep = false
    k.ios.running = true
    k.app.currentState = 'active'
    const run = `?run=${++runs}`
    for (const [name, file] of Object.entries({ sync: 'sync', lib: 'library', studio: 'studio', notify: 'notify', connect: 'connect' })) k[name] = await at(APP, `${file}.ts${run}`)
    k.sync.startSync()
  }
  k.reopen = () => (k.app.go('background'), k.app.go('active'))
  k.close = () => (server.closeAllConnections(), server.close())
  return k
}
