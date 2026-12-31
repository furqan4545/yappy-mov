// The page this computer opens for itself: the pairing code, big enough to scan, and whether everything works.
// It holds the pairing key, so it is only given to a browser on this computer that knows the page key.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { sameText } from './auth.ts'
import { pairingInfo } from './addresses.ts'
import { loadPageKey, loadToken } from './config.ts'
import { qrSvg } from './qr.ts'
import { brollFolder, brollInfo, chooserClosed, folderChosen, folderWanted, makeFolder, setFolder } from './broll-folder.ts'
import { musicInfo, setMusicFolder } from './music-folder.ts'
import { brainState, chooseBrain, codexAct, isBrain, isEffort, lookAgain, notSeen, setClaudeKey, setKey, testBrain, useInstead } from './brain.ts'
import { details } from './details.ts'
import { readText } from './http.ts'
import { act, setup } from './setup.ts'
import type { Store } from './store.ts'
import { otherEngine, speaksNow } from './pipeline/voice.ts'
import { studioModels } from './pipeline/voice-engines.ts'
import { chooseStudioModel, chooseVoiceModel, dropVoiceModel, getVoiceModel, isLooking, isVoiceModel, lookOnThisMac, machine, studioModel, studioWanted, voiceModels, type StudioModel } from './voice-models.ts'

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

export function isThisComputer(req: IncomingMessage): boolean {
  const from = req.socket.remoteAddress ?? ''
  const h = req.headers
  return /^(127\.|::1$|::ffff:127\.)/.test(from) && LOCAL.test(h.host ?? '') && !h['cf-connecting-ip'] && !h['x-forwarded-for'] && !h.forwarded && (h['sec-fetch-site'] ?? 'none') !== 'cross-site'
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

/** The key for DeepSeek or for Claude, as text. It goes on to the memory of brain.ts and nowhere else: what is said back names only what is wrong with it. */
async function takeKey(req: IncomingMessage, claude: boolean, typed: boolean): Promise<string | null> {
  const key = (await readText(req, 800).catch(() => 'x'.repeat(800))).trim()
  if (key.length > 200) return 'That is too long for a key.'
  // Nothing but plain signs: it is sent as a line of a request, and nothing may be added to that.
  if (key && !/^[\x21-\x7e]{8,}$/.test(key)) return 'That isn’t a key.'
  if (claude && key && !/^sk-(ant|or)-/.test(key)) return 'That isn’t a key from Anthropic or OpenRouter. Those start with sk-ant- or sk-or-.'
  ;(claude ? setClaudeKey : setKey)(key || null)
  // Not when the Mac app brings it from the Keychain after a start: then it says nothing new.
  if (key && typed) useInstead(claude ? 'opus' : 'deepseek')
  return null
}

/** The buttons for the models, see docs/brain.md. undefined: it is none of them. Otherwise what is wrong, or null. */
async function brainAct(what: string, asked: URLSearchParams, req: IncomingMessage): Promise<string | null | undefined> {
  const id = asked.get('id') ?? ''
  const effort = asked.get('effort') ?? undefined
  if (what === 'brain-key') return takeKey(req, id === 'claude', asked.get('typed') === '1')
  if (what === 'codex-install' || what === 'codex-login') return codexAct(what) ? null : 'Codex isn’t on this Mac.'
  if (what !== 'brain-choose' && what !== 'brain-test') return undefined
  if (!isBrain(id) || (effort !== undefined && !isEffort(effort))) return 'There is no such model.'
  if (what === 'brain-choose') chooseBrain(id, effort)
  // The answer comes with /status, half a minute later.
  else void testBrain(id).catch((err: Error) => console.error(`The test couldn't be made: ${err.message}`))
  return null
}

/** The buttons for the voice models, see docs/voice-models.md. Answers like brainAct. */
function voiceAct(what: string, id: string): string | null | undefined {
  if (what !== 'voice-get' && what !== 'voice-choose' && what !== 'voice-drop' && what !== 'voice-studio' && what !== 'voice-look') return undefined
  try {
    if (what === 'voice-look') return (lookOnThisMac(id === 'all'), null)
    if (what === 'voice-choose' && id === 'none') chooseVoiceModel(null)
    else if (!isVoiceModel(id)) return 'There is no such model.'
    else if (what === 'voice-get') getVoiceModel(id)
    else if (what === 'voice-choose') chooseVoiceModel(id)
    else if (what === 'voice-studio') chooseStudioModel(id)
    else dropVoiceModel(id)
    return null
  } catch (err) {
    return (err as Error).message
  }
}

const pressed = async (what: string, asked: URLSearchParams, req: IncomingMessage) => {
  const voice = voiceAct(what, asked.get('id') ?? '')
  return voice === undefined ? brainAct(what, asked, req) : voice
}

/** VoiceStudio may take a while to answer, and the window asks every second. */
const other = notSeen<Awaited<ReturnType<typeof otherEngine>>>()
const inStudio = notSeen<StudioModel[] | null>()
const voices = () => {
  void lookAgain(other, 60_000, otherEngine)
  void lookAgain(inStudio, 15_000, studioModels)
  const models = voiceModels()
  // With a voice at Fish Audio, VoiceStudio isn't asked.
  const has = other.now === 'fish' ? [] : inStudio.now
  const speaks = !models.some(x => x.chosen) && other.now !== 'fish' && (other.now === 'voicestudio' || studioWanted()) ? studioModel() : null
  return { machine: machine(), models, other: other.now, studio: { open: !!has, has: has ?? [], speaks }, looking: isLooking() }
}

export function makePage(o: { port: number; store: Store; status: () => { tunnel: string | null; outside?: 'open' | 'opening' | 'shut'; claude: boolean; model: boolean; missing: string[] } }) {
  // Looked at now, so that the window finds it when it asks for the first time.
  brainState()
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (path !== '/' && path !== '/status' && path !== '/pair' && path !== '/do') return false
    const key = new URL(req.url ?? '/', 'http://x').searchParams.get('k') ?? ''
    if (!isThisComputer(req) || !sameText(key, loadPageKey())) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('Open this page from Terminal on this computer: run yapperboard.')
      return true
    }
    if (path === '/do') {
      const asked = new URL(req.url ?? '/', 'http://x').searchParams
      const what = asked.get('what') ?? ''
      if (req.method === 'POST' && (what === 'broll-choose' || what === 'broll-make' || what === 'broll-closed')) {
        const problem = what === 'broll-choose' ? setFolder(asked.get('path') ?? '') : null
        if (what === 'broll-make') makeFolder()
        chooserClosed()
        res.writeHead(problem ? 400 : 200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ ok: !problem, problem, folder: brollFolder() }))
        return true
      }
      const music = req.method === 'POST' && (what === 'music-choose' || what === 'music-none')
      const wrong = music ? setMusicFolder(what === 'music-choose' ? (asked.get('path') ?? '') : null) : req.method === 'POST' ? await pressed(what, asked, req) : undefined
      if (wrong !== undefined) {
        res.writeHead(wrong ? 400 : 200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ ok: !wrong, problem: wrong }))
        return true
      }
      const ok = req.method === 'POST' && act(what)
      res.writeHead(ok ? 200 : 400, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify({ ok }))
      return true
    }
    const s = o.status()
    if (path === '/status') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      const voice = speaksNow()
      const all = o.store.list()
      res.end(JSON.stringify({ ...s, setup: setup(), brain: brainState(), details: details({ tunnel: s.tunnel, made: all.filter(v => v.state === 'done').length }), broll: { ...(await brollInfo()), folder: brollFolder(), chosen: folderChosen(), ask: folderWanted() }, music: await musicInfo(), ...(voice ? { voice: { state: 'ready', name: voice.name } } : {}), voices: voices(), videos: all.slice(0, 5).map(v => ({ id: v.id, title: v.title ?? 'New recording', percent: v.percent, message: v.message, state: v.state, file: v.state === 'done' ? join(o.store.dir(v.id), 'result.mp4') : null, madeBy: v.madeBy?.[0]?.name ?? null })) }))
      return true
    }
    const info = await pairingInfo({ token: loadToken(), port: o.port, publicUrl: [process.env.YAPPERBOARD_PUBLIC_URL, s.tunnel?.includes('/r/') ? null : s.tunnel].filter(Boolean).join(',') })
    if (path === '/pair') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify({ name: info.name, qr: info.qr }))
      return true
    }
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'referrer-policy': 'no-referrer',
    })
    res.end(html(qrSvg(info.qr, { ecl: 'M', label: 'Pairing code' }), esc(info.name), esc(key)))
    return true
  }
}

const html = (qr: string, name: string, key: string) => `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Yappy.mov</title>
<style>
  :root { color-scheme: light dark }
  * { box-sizing: border-box; margin: 0 }
  body { min-height: 100vh; background: #1530e0; color: #fff; font: 17px/1.5 system-ui, sans-serif; display: grid; place-items: center; padding: 32px }
  @media (prefers-color-scheme: dark) { body { background: #0f1e8c } }
  main { display: grid; grid-template-columns: minmax(260px, 380px) minmax(260px, 380px); gap: 56px; align-items: center }
  @media (max-width: 760px) { main { grid-template-columns: minmax(0, 380px); gap: 32px } }
  .qr { background: #fff; border-radius: 24px; padding: 14px } .qr svg { display: block; width: 100% }
  h1 { font-size: 34px; line-height: 1.15; letter-spacing: -.02em; font-weight: 800; text-wrap: balance }
  p { margin-top: 12px } ul { list-style: none; padding: 0; margin-top: 28px; display: grid; gap: 10px }
  li { display: grid; grid-template-columns: 22px 1fr; gap: 10px } li::before { content: "✓"; color: #ffe14a; font-weight: 800 }
  li.wait::before { content: "…" } li.bad::before { content: "!" ; color: #ffc4b3 }
  .job { margin-top: 28px; font-weight: 600; font-variant-numeric: tabular-nums }
</style>
<main><div class="qr">${qr}</div>
<div><h1>Scan this with Yappy.mov on your phone</h1>
<p>In the app: Settings, then “My own computer”. Keep ${name} on, and you can record from anywhere.</p>
<ul id="s"></ul><div class="job" id="j"></div></div></main>
<script>
  const row = (cls, text) => { const li = document.createElement("li"); li.className = cls; li.textContent = text; return li }
  async function tick() {
    try {
      const s = await (await fetch("/status?k=${key}")).json()
      const who = s.brain.brains.find(b => b.id === s.brain.chosen)
      const rows = [
        who.can === "no" ? row("bad", who.name + ": " + who.why) : row("", who.name + " makes your videos"),
        s.missing.length ? row("bad", "Missing: " + s.missing.join(", ")) : row("", "Everything for making videos is here"),
        s.tunnel ? row("", "Your phone can reach it from anywhere") : s.outside === "shut" ? row("bad", "Your phone can only reach it on the same Wi-Fi right now") : row("wait", "Opening the way in from outside. Same Wi-Fi works already"),
      ]
      document.getElementById("s").replaceChildren(...rows)
      const v = s.videos.find(v => v.state === "working")
      document.getElementById("j").textContent = v ? v.title + ": " + v.percent + "%, " + v.message : ""
    } catch {}
  }
  tick(); setInterval(tick, 3000)
</script></html>`
