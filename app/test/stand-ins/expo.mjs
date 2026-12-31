// Our own part of the app in Swift, modules/keep-going, and what iOS does around it.
import { log } from './notif.mjs'
import { AppState } from './rn.mjs'

export const ios = (globalThis.__ios ??= {
  /** 26 and newer have the Dynamic Island for this. */
  version: 27,
  /** false: iOS has ended the app. It can still wake it, but none of its JavaScript runs. */
  running: true,
  /** Videos in the Dynamic Island right now, and everything that happened there. */
  island: new Map(), seen: [],
  /** The calls that iOS holds open, by the studio's number, and every address one went to. false in `wakes`: Background App Refresh is off. */
  calls: new Map(), asked: [], wakes: true,
  /** The connection of the phone itself: for the calls iOS makes, and for files it carries. */
  fetch: (...a) => globalThis.fetch(...a),
  line: (...a) => globalThis.fetch(...a),
  wake() {},
  told: [], woken: 0, lingered: 0,
  listeners: { onStop: new Set(), onRefused: new Set(), onAnswer: new Set() },
  say(what, e) { for (const f of ios.listeners[what]) f(e) },
})

const native = {
  addListener: (what, f) => void ios.listeners[what].add(f),
  begin(id, title, subtitle) {
    if (ios.version < 26 || AppState.currentState !== 'active') return false
    ios.island.set(id, { title, subtitle, percent: 0 })
    ios.seen.push(['begin', id])
    return true
  },
  update(id, percent, subtitle) { if (ios.island.has(id)) Object.assign(ios.island.get(id), { percent, subtitle }) },
  end(id, ok, last) { if (ios.island.delete(id)) ios.seen.push(['end', id, ok, ...(last ? [last] : [])]) },
  awake: () => ios.island.size > 0,
  wakes: async () => ios.wakes,
  /** All the addresses at once. The first answer counts, and one that is dead only when it was the last. */
  async wait(job, urls, headers, note) {
    ios.calls.get(job)?.abort()
    const stop = new AbortController()
    ios.calls.set(job, stop)
    ios.asked.push(...urls)
    let open = urls.length
    const [status, state] = await new Promise(answer => {
      for (const url of urls)
        void ios.fetch(url, { headers, signal: stop.signal }).then(async r => [r.status, await r.text()]).catch(() => [0, '']).then(([status, text]) => {
          const state = status === 200 ? JSON.parse(text.split('\n').findLast(l => l.startsWith('data:')).slice(5)).state : ''
          if (!--open || state || status === 404) answer([status, state])
        })
    })
    if (stop.signal.aborted) return
    stop.abort()
    ios.calls.delete(job)
    ios.woken++
    if (ios.running) return ios.wake(), ios.say('onAnswer', { id: job, status, state })
    if (state !== 'done' && state !== 'failed') return
    log.push(['show', `news-${note.id}`, state === 'done' ? note.title : note.failedTitle, state === 'done' ? note.body : note.failedBody])
    ios.told.push(job)
  },
  stopWaiting: job => (ios.calls.get(job)?.abort(), void ios.calls.delete(job)),
  takeTold: () => ios.told.splice(0),
  linger: () => void ios.lingered++,
}
export const requireOptionalNativeModule = name => (name === 'KeepGoing' ? native : null)
