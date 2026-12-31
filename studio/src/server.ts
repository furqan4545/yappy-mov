// The studio's web server. The phone sends a voice note, follows the edit, and fetches the video.
// The whole conversation is written down in docs/protocol.md; change both together.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { checkSigned, healthProof } from './auth.ts'
import { computerName } from './addresses.ts'
import { VERSION, can3d, isCloud } from './config.ts'
import { HttpError, readJson, saveUpload, sendFile, sendJson } from './http.ts'
import { Store, isVideoId, publicVideo } from './store.ts'
import { STYLES, type StyleChoice, type UploadFile, type Video } from './types.ts'
import { notReady, type Ready } from './ready.ts'
import type { Runner } from './runner.ts'
import { agree, forgetSpeaker, voiceState } from './pipeline/voice.ts'
import { askForFolder, brollInfo, makeFolder } from './broll-folder.ts'
import { MOST, pausedUntil } from './pipeline/guard.ts'

export const LIMITS = { voiceBytes: 60e6, fileBytes: 400e6, files: 12, seconds: 10 * 60, waiting: 20, cloudBytes: 2e9 }

/** Cloud only: sign-in, credits and accounts. See cloud/. */
export interface Cloud {
  /** Returns the signed-in user, or throws a 401. */
  userOf(req: IncomingMessage): string
  /** Handles /v1/auth, /v1/me, /v1/credits and the webhook. True when it answered. */
  route(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean>
  /** Takes one credit for this video. Throws a 402 when there is none. Safe to call twice. */
  charge(user: string, videoId: string): void
  refund(user: string, videoId: string): void
  /** Has at least one video left. Checked before anything is uploaded. */
  canPay(user: string): boolean
  /** The longest recording it takes, and what is said about a longer one. Your own computer takes 10 minutes. */
  longest: { seconds: number; message: string }
}

export interface Deps {
  store: Store
  runner: Runner
  token: string
  cloud?: Cloud
  /** Pages for this computer only: the pairing page. */
  local?: (req: IncomingMessage, res: ServerResponse, path: string) => Promise<boolean>
  onPushToken?: (token: string, owner?: string) => void
  /** The Mac app is there and can open its folder chooser. */
  chooser?: boolean
  /** A phone that knows the key has just talked to us. */
  /** `about`: what the phone says it is, see phoneSeen(). */
  onPhone?: (about?: string) => void
  onPhoneLeft?: (about: string) => void
  /** The app was closed on that phone. */
  onPhoneAsleep?: (about: string) => void
  /** The setup is at the page "Your first video". */
  firstVideo?: () => boolean
  /** Whether this computer has all it needs to make a video. Until then no recording is taken, except the story of the setup itself. */
  readiness?: () => Ready
}

/** What a credit is spent on: this one making of a video. The phone picks the ids, so an id alone could be used again for free. */
export const bill = (v: Video): string => `${v.id}@${v.createdAt}`

const FILE_NAME = /^(voice\.(m4a|mp4|aac|wav|mp3|ogg|webm|caf|3gp)|own-\d{1,2}\.(jpg|jpeg|png|webp|heic|mp4|mov|m4v|webm))$/

/** Tests don't wait that long. */
export const WAIT = { everyMs: 15_000, longestMs: 25 * 60_000 }

export function makeServer(deps: Deps): Server {
  const { store, runner, token, cloud } = deps

  const uploads = new Map<string, IncomingMessage[]>()

  const route = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://studio')
    const path = url.pathname
    const method = req.method ?? 'GET'

    if (path === '/health') {
      const nonce = url.searchParams.get('c') ?? ''
      return sendJson(res, 200, {
        status: 'ok',
        app: 'yapperboard-studio',
        mode: isCloud() ? 'cloud' : 'own',
        version: VERSION,
        time: Math.floor(Date.now() / 1000),
        ...(isCloud() ? {} : { name: computerName(), ...(/^[A-Za-z0-9_-]{16,128}$/.test(nonce) ? { proof: healthProof(token, nonce) } : {}) }),
      })
    }
    if (deps.local && (await deps.local(req, res, path))) return
    // Who deletes their account takes their voice along. Asked before, because afterwards nobody knows them any more.
    const leaving = cloud && path === '/v1/me' && method === 'DELETE' ? cloud.userOf(req) : undefined
    if (cloud && (await cloud.route(req, res, path))) {
      if (leaving !== undefined && res.statusCode < 300) await forgetSpeaker(leaving)
      return
    }
    if (!path.startsWith('/v1/')) throw new HttpError(404, 'not_found', 'Nothing here.')

    let owner: string | undefined
    /** Own computer: the signed sum of the content. Our studio is only reached over https, which does this itself. */
    let sum: string | undefined
    if (cloud) owner = cloud.userOf(req)
    else {
      const a = checkSigned(req, token)
      if (!a.ok) {
        if (a.status === 429) res.setHeader('retry-after', '60')
        throw new HttpError(a.status, a.reason, a.reason === 'clock' ? 'The clocks of the phone and the computer are too far apart.' : a.reason === 'wait' ? 'Too many tries. Wait a minute.' : 'This phone isn’t connected to this computer. Scan the code again.')
      }
      sum = a.sum
      deps.onPhone?.(String(req.headers['x-yappy-phone'] ?? ''))
    }

    if (path === '/v1/push' && method === 'POST') {
      const b = await readJson<{ token?: string }>(req, sum)
      if (typeof b.token === 'string' && /^Expo(nent)?PushToken\[[\w-]+\]$/.test(b.token)) deps.onPushToken?.(b.token, owner)
      return sendJson(res, 200, { ok: true })
    }

    // The phone was opened. That it was here has been noted above already. It learns whether the setup waits for somebody's first video, and whether
    // it is finished: before that the phone doesn't record.
    if (path === '/v1/hello' && method === 'GET') return sendJson(res, 200, { ok: true, firstVideo: !cloud && !!deps.firstVideo?.(), ...(cloud ? {} : deps.readiness?.()) })
    // The app was closed there, or the phone was locked.
    if (path === '/v1/asleep' && method === 'POST') {
      deps.onPhoneAsleep?.(String(req.headers['x-yappy-phone'] ?? ''))
      return sendJson(res, 200, { ok: true })
    }
    // Disconnected on the phone.
    if (path === '/v1/goodbye' && method === 'POST') {
      deps.onPhoneLeft?.(String(req.headers['x-yappy-phone'] ?? ''))
      return sendJson(res, 200, { ok: true })
    }

    if (path === '/v1/voice') {
      if (method === 'POST') {
        const b = await readJson<{ agreed?: unknown }>(req, sum)
        if (b.agreed !== true) throw new HttpError(400, 'not_agreed', 'A studio voice is only made after a clear yes.')
        await agree(owner)
      } else if (method === 'DELETE') await forgetSpeaker(owner)
      else if (method !== 'GET') throw new HttpError(404, 'not_found', 'Nothing here.')
      const { state, name, engine, reason, made, ask } = await voiceState(owner)
      return sendJson(res, 200, { voice: { state, name, engine, reason, made, ...(ask ? { ask } : {}) } })
    }

    // Their own folder of pictures and clips. Our studio has no folder of theirs. Which folder it is can only be said at the computer itself.
    if (path === '/v1/broll' && !cloud) {
      if (method === 'POST') {
        const b = await readJson<{ do?: unknown }>(req, sum)
        if (b.do === 'make') makeFolder()
        else if (b.do === 'choose' && deps.chooser) askForFolder()
        else if (b.do === 'choose') throw new HttpError(409, 'no_chooser', 'Open Yappy on your computer to choose another folder.')
        else throw new HttpError(400, 'bad_ask', 'That can’t be done with the folder.')
      } else if (method !== 'GET') throw new HttpError(404, 'not_found', 'Nothing here.')
      return sendJson(res, 200, { broll: await brollInfo() })
    }

    if (path === '/v1/videos' && method === 'GET') return sendJson(res, 200, { videos: store.list(owner).map(publicVideo) })
    if (path === '/v1/videos' && method === 'POST') return sendJson(res, 200, { video: publicVideo(newVideo(await readJson(req, sum), owner)) })

    const m = /^\/v1\/videos\/([a-z0-9-]{8,64})(?:\/(.+))?$/.exec(path)
    if (!m) throw new HttpError(404, 'not_found', 'Nothing here.')
    const [, id, rest] = m as unknown as [string, string, string | undefined]
    const v = store.get(id)
    if (!v || v.owner !== owner) throw new HttpError(404, 'gone', 'That video isn’t on this computer any more.')

    if (!rest && method === 'GET') {
      const since = Number(url.searchParams.get('since') ?? -1)
      const wait = Math.min(25, Math.max(0, Number(url.searchParams.get('wait') ?? 0)))
      if (wait && v.rev <= since) {
        const left = new AbortController()
        res.on('close', () => left.abort())
        await store.waitForChange(id, since, wait * 1000, left.signal)
        if (left.signal.aborted) return
      }
      const now = store.get(id)
      if (!now) throw new HttpError(404, 'gone', 'That video was deleted.')
      return sendJson(res, 200, { video: publicVideo(now) })
    }
    // Answers when the video is over, for a phone that sleeps: iOS keeps such a download alive and wakes the app when it ends.
    if (rest === 'wait' && method === 'GET') {
      const left = new AbortController()
      res.on('close', () => left.abort())
      // The tunnel holds back everything that isn't a stream of events until it is through.
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      res.write(': wait\n\n')
      const alive = setInterval(() => res.write(': wait\n\n'), WAIT.everyMs)
      try {
        const end = Date.now() + WAIT.longestMs
        for (;;) {
          const now = store.get(id)
          const over = !now ? 'cancelled' : now.state === 'done' || now.state === 'failed' || now.state === 'cancelled' ? now.state : Date.now() >= end ? 'making' : null
          if (over) return void res.end(`data: ${JSON.stringify({ state: over })}\n\n`)
          await store.waitForChange(id, now!.rev, Math.min(60_000, Math.max(1, end - Date.now())), left.signal)
          if (left.signal.aborted) return
        }
      } finally {
        clearInterval(alive)
      }
    }
    if (!rest && method === 'DELETE') {
      runner.cancel(id)
      if (cloud && owner && v.charged && v.state !== 'done') cloud.refund(owner, bill(v))
      store.remove(id)
      return sendJson(res, 200, { ok: true })
    }

    const upload = /^files\/([\w.-]+)$/.exec(rest ?? '')
    if (upload && method === 'PUT') {
      const f = v.files.find(x => x.name === upload[1])
      if (!f) throw new HttpError(404, 'not_found', 'That file isn’t part of this video.')
      // What has arrived stays: sending it again can't swap it for something else.
      if (v.state !== 'uploading' || f.received) return sendJson(res, 200, { video: publicVideo(v) })
      // A long video of the person's own may come without a sum: a phone can't hold all of it to work one out.
      if (sum === '-' && f.kind !== 'video') throw new HttpError(401, 'key', 'This phone needs the newest version of the app.')
      const limit = f.kind === 'voice' ? LIMITS.voiceBytes : LIMITS.fileBytes
      // The phone may send a file again while its first try still goes on by itself. The first that arrives whole counts.
      const key = `${id}/${f.name}`
      const same = [...(uploads.get(key) ?? []), req]
      while (same.length > 2) same.shift()!.destroy()
      uploads.set(key, same)
      const arrived = () => !!store.get(id)?.files.find(x => x.name === f.name)?.received
      let bytes: number
      try {
        bytes = await saveUpload(req, join(store.dir(id, 'in'), f.name), cloud ? Math.min(limit, f.bytes) : limit, sum === '-' ? undefined : sum, () => !arrived())
      } finally {
        const left = (uploads.get(key) ?? []).filter(x => x !== req)
        if (left.length) uploads.set(key, left)
        else uploads.delete(key)
      }
      if (!store.get(id)) throw new HttpError(404, 'gone', 'That video was deleted.')
      if (arrived()) return sendJson(res, 200, { video: publicVideo(store.get(id)!) })
      const files = store.get(id)!.files.map(x => (x.name === f.name ? { ...x, bytes, received: true } : x))
      return sendJson(res, 200, { video: publicVideo(store.update(id, { files })) })
    }
    if (rest === 'start' && method === 'POST') {
      if (v.state !== 'uploading') return sendJson(res, 200, { video: publicVideo(v) })
      const missing = v.files.filter(f => !f.received)
      if (missing.length) throw new HttpError(409, 'missing_files', `Still waiting for ${missing.map(f => f.name).join(', ')}.`)
      if (cloud && owner) {
        cloud.charge(owner, bill(v))
        store.update(id, { charged: true })
      }
      runner.add(id)
      return sendJson(res, 200, { video: publicVideo(store.get(id)!) })
    }
    if (rest === 'cancel' && method === 'POST') {
      if (v.state === 'queued' || v.state === 'working' || v.state === 'uploading') {
        runner.cancel(id)
        store.update(id, { state: 'cancelled', message: 'Cancelled', secondsLeft: undefined })
        if (cloud && owner && v.charged) {
          cloud.refund(owner, bill(v))
          store.update(id, { charged: false })
        }
      }
      return sendJson(res, 200, { video: publicVideo(store.get(id)!) })
    }
    if (rest === 'retry' && method === 'POST') {
      if (v.state === 'failed' || v.state === 'cancelled') {
        if (v.files.some(f => !f.received)) throw new HttpError(409, 'missing_files', 'The recording isn’t here any more. Send it again from the phone.')
        mustBeReady(v.first)
        if (cloud && owner && !v.charged) {
          cloud.charge(owner, bill(v))
          store.update(id, { charged: true })
        }
        runner.add(id)
      }
      return sendJson(res, 200, { video: publicVideo(store.get(id)!) })
    }
    if (method === 'GET' || method === 'HEAD') {
      // The address ends in "result", not ".mp4", so nothing between here and the phone keeps a copy.
      if (rest === 'result') return sendFile(req, res, join(store.dir(id), 'result.mp4'), 'video/mp4')
      if (rest === 'poster') return sendFile(req, res, join(store.dir(id), 'poster.jpg'), 'image/jpeg')
      const still = /^stills\/(scene\d{1,3})$/.exec(rest ?? '')
      if (still) return sendFile(req, res, join(store.dir(id), 'stills', `${still[1]}.jpg`), 'image/jpeg')
    }
    throw new HttpError(404, 'not_found', 'Nothing here.')
  }

  /** The film of the story is prepared and needs no AI. For everything else the setup has to be finished: 409, so the phone keeps the recording and
   *  asks again by itself. */
  const mustBeReady = (first?: boolean): void => {
    const until = cloud ? null : pausedUntil()
    if (until) throw new HttpError(403, 'paused', `${MOST} recordings within a day weren’t allowed, so Yappy makes no videos until ${new Date(until).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.`)
    const r = cloud || first ? undefined : deps.readiness?.()
    if (r?.ready === false) throw new HttpError(409, 'not_ready', notReady(r.steps))
  }

  const newVideo = (b: { id?: string; styleChoice?: string; aiVoice?: boolean; broll?: boolean; most?: number; first?: boolean; note?: string; seconds?: number; files?: { name?: string; kind?: string; bytes?: number }[] }, owner?: string): Video => {
    const id = String(b.id ?? '')
    if (!isVideoId(id)) throw new HttpError(400, 'bad_id', 'That video has no usable id.')
    const known = store.get(id)
    if (known) {
      if (known.owner !== owner) throw new HttpError(409, 'bad_id', 'That id is taken.')
      return known
    }
    mustBeReady(b.first === true)
    if (!STYLES.includes(b.styleChoice as StyleChoice)) throw new HttpError(400, 'bad_style', 'That kind of video doesn’t exist.')
    if (b.styleChoice === '3d' && !can3d()) throw new HttpError(400, 'bad_style', 'Our studio doesn’t make 3D yet. Your own computer does.')
    const seconds = Number(b.seconds)
    if (cloud && seconds > cloud.longest.seconds) throw new HttpError(400, 'bad_length', cloud.longest.message)
    if (!(seconds > 0) || seconds > LIMITS.seconds + 5) throw new HttpError(400, 'bad_length', 'A recording can be up to 10 minutes long.')
    const files = (b.files ?? []).map((f): UploadFile => {
      if (!FILE_NAME.test(String(f.name)) || !['voice', 'image', 'video'].includes(String(f.kind))) throw new HttpError(400, 'bad_file', 'One of the files can’t be used.')
      return { name: f.name!, kind: f.kind as UploadFile['kind'], bytes: Number(f.bytes) || 0, received: false }
    })
    if (files.length > LIMITS.files + 1 || new Set(files.map(f => f.name)).size !== files.length) throw new HttpError(400, 'too_many', `Add up to ${LIMITS.files} photos and videos.`)
    if (files.filter(f => f.kind === 'voice' && f.name.startsWith('voice.')).length !== 1) throw new HttpError(400, 'no_voice', 'The recording is missing.')
    if (store.list(owner).filter(v => ['uploading', 'queued', 'working'].includes(v.state)).length >= LIMITS.waiting) throw new HttpError(429, 'busy', 'There are already 20 videos waiting.')
    if (cloud && owner) {
      if (!cloud.canPay(owner)) throw new HttpError(402, 'no_credits', 'You have no videos left.')
      // Stopped and failed ones count too: their files are kept for a while.
      const size = (list: UploadFile[]) => list.reduce((sum, f) => sum + f.bytes, 0)
      if (files.some(f => f.bytes <= 0)) throw new HttpError(400, 'bad_file', 'One of the files is empty.')
      if (size(files) + store.list(owner).filter(v => v.state !== 'done').reduce((sum, v) => sum + size(v.files), 0) > LIMITS.cloudBytes) throw new HttpError(413, 'too_big', 'That is too much at once. Use fewer or shorter videos of your own.')
    }
    return store.create({ id, state: 'uploading', step: 'sending', percent: 0, message: 'Sending your voice', styleChoice: b.styleChoice as StyleChoice, ...(typeof b.aiVoice === 'boolean' ? { aiVoice: b.aiVoice } : {}), ...(b.broll === true && !cloud ? { broll: true } : {}), ...(typeof b.most === 'number' && b.most >= 10 && b.most <= 120 ? { most: Math.round(b.most) } : {}), ...(b.first === true && !cloud ? { first: true } : {}), note: typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 500) : undefined, seconds, files, owner })
  }

  const server = createServer((req, res) => {
    route(req, res).catch((err: unknown) => {
      if (!req.complete) req.resume()
      if (err instanceof HttpError) return sendJson(res, err.status, { error: err.code, message: err.message, time: Math.floor(Date.now() / 1000) })
      if ((err as NodeJS.ErrnoException)?.code === 'ERR_STREAM_PREMATURE_CLOSE') return res.destroy()
      console.error(new Date().toISOString(), req.method, (req.url ?? '').split('?')[0], (err as Error)?.message)
      sendJson(res, 500, { error: 'broken', message: 'Something went wrong on the computer.' })
    })
  })
  server.requestTimeout = 30 * 60_000
  server.headersTimeout = 30_000
  server.keepAliveTimeout = 65_000
  return server
}

export const hasResult = (store: Store, id: string): boolean => existsSync(join(store.dir(id), 'result.mp4'))
