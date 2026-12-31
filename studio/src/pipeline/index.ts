// Makes one video, from the voice note to the finished file. Each step saves what it made, so a video that was
// interrupted picks up where it stopped.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ffmpeg, probe, run } from '../exec.ts'
import { makeFolder } from '../broll-folder.ts'
import { isCloud } from '../config.ts'
import { ear, rankMusic } from '../ear.ts'
import { hearSongs, ownSongs, songsFile } from '../music-folder.ts'
import type { LibraryTrack } from './music.ts'
import { getReady } from '../setup.ts'
import { STEP_AT, readJsonFile } from '../runner.ts'
import type { SceneState, Video } from '../types.ts'
import { readWav } from './audio.ts'
import { planCut, renderCut } from './cut.ts'
import { drawScenes } from './draw.ts'
import { SPEED, checkVideo, fasterVoice, poster, renderVideo } from './finish.ts'
import { ClaudeError } from './claude.ts'
import { lookThrough, plainPicture, readShots, type Shot } from './broll.ts'
import { canThink, makeFirst } from './first.ts'
import { gatherClips } from './footage.ts'
import { NotAllowed, keepSafe, lookThroughFilm } from './guard.ts'
import { isPacked, joinWords, listen, type Heard } from './listen.ts'
import { keepOwnVoice } from './own-voice.ts'
import { lastText, short, speaker as says } from './live.ts'
import { makePlan, type OwnFile, type Plan, type SpokenTone } from './plan.ts'
import { FPS, mediaScene, timeScenes, writeProject } from './project.ts'
import { asClips, dressReals, ownReals } from './real/dress.ts'
import { gatherReal } from './real/find.ts'
import { readReals } from './real/see.ts'
import { tune } from './real/tune.ts'
import type { Gathered, Want } from './real/types.ts'
import { scriptWords, spokenParts, timeScript } from './script.ts'
import { directFilm, type Directed } from './stage/direct.ts'
import { readActs, writeFilm } from './stage/film.ts'
import { designSound, plainEnergy, type Designed } from './sound/design.ts'
import { makeSound } from './sound/film.ts'
import type { Cue } from './stage/sound.ts'
import { frames } from './tools.ts'
import { MODELS, chosenVoiceModel, knowsLanguage } from '../voice-models.ts'
import { findEngine, languageName } from './voice-engines.ts'
import { DRAMA_CREDIT, makeSpeaker, speak, speaker as speakerOf, takeVoice, voiceState, type Speaker } from './voice.ts'

export interface MakeInput {
  video: Video
  inDir: string
  dir: string
  stillsDir: string
  model?: string
  maxUsd?: number
  signal: AbortSignal
  update: (patch: Partial<Video>) => void
}

export interface Made {
  file: string
  poster: string
  result: NonNullable<Video['result']>
  costUsd: number
  took: number
}

/** Rough seconds a step takes on this machine, corrected by how long earlier videos really took. */
const PACE = { listen: 10, plan: 25, clips: 45, draw: 300, write: 12, finish: 60, mix: 25, renderPerSecond: 1.3 }

/** So many of the person's own songs the sound designer chooses from. */
const MOST_SONGS = 80

export async function makeVideo(o: MakeInput): Promise<Made> {
  const { dir, signal, video } = o
  const t0 = Date.now()
  let cost = 0
  const save = (name: string, value: unknown) => writeFileSync(join(dir, name), JSON.stringify(value, null, 1))
  mkdirSync(o.stillsDir, { recursive: true })
  // Somebody's very first video is our short story. Its film is prepared, and needs neither a model nor the parts that are still on their way.
  if (video.first && !isCloud()) {
    const first = await makeFirst({ ...o, voice: join(o.inDir, video.files.find(f => f.kind === 'voice')!.name), ownFiles: () => safePictures(o) })
    if (first) return first
  }
  // Nobody waits for it: a film whose sounds come before the ear is there gets the ones from the kit.
  // What is still missing. Nothing, as long as nobody has pressed Download.
  getReady()
  // Songs that are new in their folder are listened to meanwhile.
  void hearSongs()

  // 1. Listen
  const voice = join(o.inDir, video.files.find(f => f.kind === 'voice')!.name)
  o.update({ step: 'listening', percent: STEP_AT.listening, message: 'Listening to your voice' })
  let heard = readJsonFile<Heard>(join(dir, 'heard.words.json'))
  if (!heard) heard = await listen(dir, voice, signal, share => o.update({ message: `Getting ready for the first time, ${Math.round(share * 100)}%` }))

  // 2. Choose the best parts and plan the scenes
  o.update({ step: 'choosing', percent: STEP_AT.choosing, message: 'Picking the best parts' })
  const added = await prepareOwn(o)
  // Whether this may become a video at all. It is found out next to the edit, so nobody waits for it, and nothing is fetched, drawn or spoken before.
  const allowed = keepSafe({ dir, words: heard.words.map(w => w.text).join(' '), note: video.note, own: added, model: o.model, signal }).then(r => void (cost += r.costUsd))
  /** Goes on with the work, and stops at once when it turns out that it isn't. */
  const unless = <T>(work: Promise<T>): Promise<T> => Promise.race([work, allowed.then(() => work)])
  /** Their own files that are really in this film: what they added by hand, and what the plan took from their folder. */
  let own = added
  let speaker = await unless(speakerFor(o, heard))
  /** Says what is going on, step by step. */
  const steps = (say = (message: string) => o.update({ message })) => says(say)
  let voiceBy: string | null = null
  /** What is said in the film: the script of the studio voice, or their own recording after the edit. */
  let said: { file: string; heard: Heard } = { file: join(dir, 'voice.wav'), heard }
  const keepOwn = async () => {
    const now = steps()
    const { costUsd, ...own } = await keepOwnVoice({
      dir, recording: voice, heard: heard!, most: video.most, note: video.note, model: o.model, signal,
      onStep: what => now.is(what === 'choosing' ? (video.most ? `Finding the best ${video.most} seconds` : 'Cutting out silences and repeats') : 'Listening to your voice once more'),
      onLive: (name, json) => name && now.is(lastText(json, 'text') ? `Keeping: “${short(lastText(json, 'text').split(/(?<=[.!?])\s/).at(-1)!, 70)}”` : ''),
    }).finally(now.end)
    cost += costUsd
    said = own
  }
  // A plan from before the recording was edited points at words that are gone.
  let plan = speaker || existsSync(join(dir, 'own.json')) ? readJsonFile<Plan>(join(dir, 'plan.json')) : undefined
  if (!speaker) await unless(keepOwn())
  const think = async () => {
    const now = steps()
    now.is(speaker ? 'Writing the script' : 'Planning the pictures')
    const broll = await theirFolder(o, heard!, usd => (cost += usd))
    const r = await makePlan({ dir, heard: said.heard, styleChoice: video.styleChoice, own: added, broll, note: video.note, most: video.most, spoken: !!speaker, model: o.model, signal, onLive: (name, json) => name && now.is(lastText(json, 'picture') ? `Planning a picture: ${short(lastText(json, 'picture'), 80)}` : '') }).finally(now.end)
    cost += r.answer.costUsd
    save('plan.json', r.plan)
    return r.plan
  }
  /** Opens what the plan took from the folder. What can't be opened any more leaves the plan. */
  const take = async (p: Plan): Promise<Plan> => {
    own = [...added, ...(await prepareBroll(o, p))]
    const there = new Set(own.map(f => f.name))
    if (p.scenes.every(s => !s.own || there.has(s.own))) return p
    const left = { ...p, scenes: p.scenes.map(s => (s.own && !there.has(s.own) ? { ...s, own: null } : s)) }
    save('plan.json', left)
    return left
  }
  // A plan made for the other voice doesn't fit this one.
  if (!plan || (plan.spoken ?? null) !== null !== !!speaker) plan = await unless(think())
  await allowed
  plan = await take(plan)

  // 3. The real things, and the voice
  const about = (p: Plan) => ({ title: p.title, mood: p.mood, moodWhy: p.moodWhy, style: p.style })
  o.update({ step: 'gathering', percent: STEP_AT.gathering, message: plan.style === 'clips' ? 'Looking for the right clips' : 'Setting the scene', ...about(plan) })
  let found: Gathered = { reals: [], missing: [] }
  /** Every style shows the real things. Only a story in which nothing real is named needs none. */
  const find = async (again = false): Promise<void> => {
    if (plan!.style === 'real' || plan!.wants.length) ({ plan, found } = await findReal(o, plan!, own, heard!.language, usd => (cost += usd), again))
  }
  await find()

  /** Everything that explains is one film on one stage, directed as a whole. The other styles are drawn scene by scene. */
  const staged = () => plan!.style === 'real'

  // While the voice is being made, the phone already shows the pages and pictures that were found.
  const early = found.reals.length ? await foundStills(o, plan, found) : new Map<string, string>()
  if (early.size) {
    const spoken = plan.spoken !== null
    const packed = isPacked(heard.language)
    o.update({ scenes: plan.scenes.map(s => ({ id: s.id, words: spoken ? s.say : joinWords(said.heard.words.slice(s.from, s.to + 1).map(w => w.text), packed), ready: false, ...(early.has(s.id) ? { still: early.get(s.id)! } : {}) })) })
  }

  if (speaker) {
    try {
      ;({ credit: voiceBy, ...said } = await sayIt(o, plan, speaker, heard))
    } catch (err) {
      if (signal.aborted) throw err
      // The studio voice doesn't answer. A video with their own recording is better than none, but that needs its own plan.
      console.error(`The studio voice failed: ${(err as Error).message}`)
      speaker = null
      o.update({ message: 'Your cloned voice isn’t answering, so this uses your recording' })
      await keepOwn()
      plan = await take(await think())
      await find(true)
    }
  }

  const heavy = plan.mood === 'sad' || plan.mood === 'romantic' || plan.mood === 'calm'
  // Their own recording has the right pauses already, and only gets a moment before the first word and after the last one.
  const cut = planCut(said.heard.words, plan.keep, !speaker ? 1 : heavy ? 0.75 : 0.45)
  const voiceCut = join(dir, 'cut.wav')
  renderCut(readWav(said.file), cut, voiceCut)
  const seconds = Math.round(cut.seconds * FPS) / FPS
  let scenes = timeScenes(plan, cut)
  const credits: string[] = []
  if (plan.style === 'clips' && found.reals.length) {
    const real = await asClips({ dir, root: join(dir, 'video'), plan, reals: found.reals, signal })
    plan = real.plan
    own = [...own.filter(f => !real.files.some(x => x.name === f.name)), ...real.files]
    credits.push(...real.credits)
    scenes = timeScenes(plan, cut)
  }
  if (plan.style === 'clips') {
    // A clip from their folder that is much shorter than its scene would stand still. Then one is searched for as always.
    const short = new Set(scenes.filter(s => s.own?.startsWith('broll-') && (own.find(f => f.name === s.own)?.seconds ?? Infinity) * 1.5 < s.end - s.start).map(s => s.id))
    if (short.size) {
      plan = { ...plan, scenes: plan.scenes.map(s => (short.has(s.id) ? { ...s, own: null } : s)) }
      save('plan.json', plan)
      scenes = timeScenes(plan, cut)
    }
  }
  const packed = isPacked(heard.language)
  const state = new Map<string, SceneState>(scenes.map(s => [s.id, { id: s.id, words: joinWords(s.words.map(w => w.text), packed), ready: false, ...(early.has(s.id) ? { still: early.get(s.id)! } : {}) }]))
  const show = (patch: Partial<Video> = {}) => o.update({ scenes: [...state.values()].map(s => ({ ...s })), ...patch })
  const later = PACE.mix + seconds * (plan.style === '3d' ? 1.7 : PACE.renderPerSecond)
  show({ message: plan.style === 'clips' ? 'Looking for the right clips' : 'Setting the scene', ...about(plan), words: joinWords(cut.words.map(w => w.text), packed), secondsLeft: Math.round((plan.style === 'clips' ? PACE.clips : staged() ? PACE.write * seconds + PACE.finish : PACE.draw) + later) })

  /** Drawn styles: everything real in it, in the look of the style. */
  const dressed = staged() || plan.style === 'clips' ? [] : await dressReals({ root: join(dir, 'video'), plan, reals: [...found.reals, ...ownReals(dir, join(dir, 'video'), own)], signal })
  save('dressed.json', { reals: dressed, missing: [] })
  const root = staged() ? writeFilm({ dir, plan, cut, language: heard.language, reals: found.reals, paper: true }) : writeProject({ dir, plan, cut, scenes, language: heard.language, reals: dressed })
  const ready = async (id: string, take?: () => Promise<Buffer>): Promise<void> => {
    const s = scenes.find(x => x.id === id)
    if (!s || signal.aborted) return
    // Only a small picture for the phone. The video may have been deleted while it was put together, and that must
    // never stop the studio.
    try {
      const still = take ? await take() : Buffer.from((await frames(root, [s.start + (s.end - s.start) * 0.6], signal, 270)).base64, 'base64')
      if (signal.aborted) return
      writeFileSync(join(o.stillsDir, `${id}.jpg`), still)
    } catch {
      return
    }
    const known = state.get(id)!
    known.ready = true
    known.still = `/v1/videos/${video.id}/stills/${id}?v=${Date.now()}`
    show()
  }

  /** Out of the person's own music folder. Of very many only those that come near to what was planned are looked at. */
  let songs: Promise<LibraryTrack[]> | null = null
  const theirSongs = () =>
    (songs ??= ownSongs(signal)
      .then(async all => {
        if (all.length <= MOST_SONGS) return all
        const near = await rankMusic({ words: plan!.music.feel, energy: scenes.map(s => plainEnergy(plan!, s)), mood: plan!.mood, seconds }, signal, songsFile())
        return near.length ? near.slice(0, MOST_SONGS).flatMap(f => all.find(t => t.id === f.id) ?? []) : all.slice(0, MOST_SONGS)
      })
      .catch((err: Error) => {
        signal.throwIfAborted()
        console.error(`The music folder couldn't be used: ${err.message}`)
        return []
      }))
  /** Music and sounds are thought about while the pictures are still being made, so nobody waits for them. */
  let designing: Promise<Designed> | null = null
  /** Only heard about once nothing else is going on. */
  let mixing = false
  const sounds = steps(says => mixing && o.update({ message: says }))
  const design = (cues: Cue[]) => {
    if (designing) return
    designing = theirSongs().then(songs => designSound({ dir, plan: plan!, scenes, words: cut.words, cues, seconds, songs, makes: ear().makes, model: o.model, signal, onLive: (name, json) => name && sounds.is(lastText(json, 'why') ? `Choosing a sound: ${short(lastText(json, 'why'), 70)}` : 'Choosing the music and the sounds') })).finally(sounds.end)
    // Heard about later, when the sound is made. If the pictures fail first, that is what counts.
    designing.catch(() => {})
  }

  // 4. The pictures
  /** Scenes that were changed after their picture went to the phone. */
  const changed = new Set<string>()
  let film: Directed | null = null
  let used = own.filter(f => plan!.scenes.some(s => s.own === f.name))
  let touches = 0
  const direct = () =>
    directFilm({
      dir, root, plan: plan!, scenes, own, real: join(dir, 'real.json'), language: heard!.language, model: o.model, maxUsd: o.maxUsd, signal,
      onWritten: report => void (report.error || design(report.cues)),
      onLive: (says, share) => o.update({ step: 'building', percent: STEP_AT.building + (STEP_AT.mixing - STEP_AT.building) * 0.85 * share, message: says }),
      onAct: (n, share) => {
        // What is there already goes to the phone, thought by thought.
        for (const s of scenes) if (s.end <= share * seconds && !state.get(s.id)!.ready) void ready(s.id)
        // Something that doesn't play is put right even then, and the number goes on, in ever smaller steps.
        const late = share < 1 ? 0 : 1 - 0.8 ** touches++
        const left = PACE.write * (1 - share) * seconds + PACE.finish * (1 - late)
        o.update({ step: 'building', percent: STEP_AT.building + (STEP_AT.mixing - STEP_AT.building) * (0.85 * share + 0.13 * late), ...(share < 1 ? {} : { message: 'The last part is written' }), secondsLeft: Math.round(left + later) })
      },
    })
  // Some models ask for this line in their licence.
  if (speaker && voiceBy) credits.push(`Voice: ${voiceBy}`)
  if (!staged()) design([])
  if (plan.style === 'clips') {
    const clips = await gatherClips({ dir, root, plan, scenes, own, model: o.model, signal, onScene: (k, n) => o.update({ percent: STEP_AT.gathering + ((STEP_AT.mixing - STEP_AT.gathering) * k) / n, message: `Finding clip ${Math.min(k + 1, n)} of ${n}`, step: k ? 'building' : 'gathering' }) })
    cost += clips.costUsd
    credits.push(...clips.credits)
    scenes.forEach((s, k) => writeFileSync(join(root, 'compositions', `${s.id}.html`), mediaScene(s, clips.media[k]!, k, plan!.look.ground)))
    // Straight from the clips: much faster than starting the renderer once per scene.
    await Promise.all(scenes.map(s => ready(s.id, async () => {
      const small = join(dir, `still-${s.id}.jpg`)
      await ffmpeg(['-ss', String(Math.min(0.6, (s.end - s.start) / 2)), '-i', join(root, 'assets', `${s.id}.mp4`), '-frames:v', '1', '-vf', 'scale=270:-2', '-q:v', '4', small], { signal, timeoutMs: 20_000 })
      return readFileSync(small)
    })))
  } else if (staged()) {
    for (const f of own) await ffmpeg(['-i', join(dir, f.name), '-c', 'copy', join(root, 'assets', f.name)], { signal })
    film = readJsonFile<Directed>(join(dir, 'directed.json')) ?? null
    if (!film) {
      film = await direct()
      cost += film.costUsd
      save('directed.json', film)
    }
    const acts = readActs(root)
    // What the director left out after all doesn't count.
    used = own.filter(f => acts.includes(f.name))
    credits.unshift(...readReals(join(dir, 'real.json')).reals.flatMap(r => (r.credit && acts.includes(r.id) ? [r.credit] : [])))
  } else if (!existsSync(join(dir, 'drawn.json'))) {
    for (const f of own) await ffmpeg(['-i', join(dir, f.name), '-c', 'copy', join(root, 'assets', f.name)], { signal })
    const stages = new Map<string, number>()
    const r = await drawScenes({
      dir, root, plan, scenes, own, real: join(dir, 'dressed.json'), pitchHz: heard.tone.pitchHz, model: o.model, maxUsd: o.maxUsd, signal,
      onSet: () => o.update({ step: 'building', message: 'Drawing the people and places' }),
      onScene: (id, stage) => {
        if (stage === 'left') {
          changed.delete(id)
          void ready(id)
          return
        }
        if (stage === 'drawn') changed.add(id)
        const n = scenes.length
        const at = scenes.findIndex(s => s.id === id) + 1
        const before = stages.get(id) ?? 0
        stages.set(id, Math.max(before, stage === 'drawing' ? 0.4 : 1))
        const share = [...stages.values()].reduce((a, b) => a + b, 0) / n
        const spent = (Date.now() - t0) / 1000
        const left = share > 0.15 ? Math.min(900, (spent * (1 - share)) / share) : PACE.draw
        const message = stage === 'fixing' ? `Scene ${at} didn’t play, putting it right` : `Drawing scene ${at} of ${n}`
        o.update({ step: 'building', percent: STEP_AT.building + (STEP_AT.mixing - STEP_AT.building) * share, message, secondsLeft: Math.round(left + later) })
      },
    })
    cost += r.costUsd
    save('drawn.json', { costUsd: r.costUsd, turns: r.turns, model: r.model })
  }
  // Only what is really in the drawings has to be named under the film.
  if (dressed.length) {
    const drawn = [join(root, 'lib', 'set.js'), ...scenes.map(s => join(root, 'compositions', `${s.id}.html`))].map(f => readFileSync(f, 'utf8')).join('\n')
    credits.push(...dressed.flatMap(r => (r.credit && drawn.includes(r.id) ? [r.credit] : [])))
  }
  if (signal.aborted) throw new Error('Cancelled')
  if (video.broll && readShots(dir).length) o.update({ brollUsed: used.filter(f => f.name.startsWith('broll-')).length })
  await Promise.all(scenes.filter(s => !state.get(s.id)!.ready || changed.has(s.id)).map(s => ready(s.id)))

  // 5. The sound
  mixing = true
  o.update({ step: 'mixing', percent: STEP_AT.mixing, message: 'Choosing the music and the sounds', secondsLeft: Math.round(later) })
  const sound = join(dir, 'sound.wav')
  // Heard and seen faster than directed: every time in the film becomes that much earlier.
  const fast = (t: number) => t / SPEED
  const voiceFast = join(dir, 'fast.wav')
  await fasterVoice(voiceCut, voiceFast, signal)
  const mixFilm = async (tell: boolean) => {
    const cues = film?.report.cues ?? []
    design(cues)
    const designed = await designing!
    await makeSound({
      dir, plan: plan!, scenes, words: cut.words, cues, designed, songs: await theirSongs(), voice: voiceFast, seconds, out: sound, signal,
      onStep: () => tell && o.update({ message: 'Making the sounds' }),
      onMusic: title => tell && o.update({ message: `Music: ${short(title, 70)}` }),
    })
  }
  await mixFilm(true)
  cost += (await designing!).costUsd

  // 6. Draw every frame, put the sound under it, check it
  o.update({ step: 'checking', percent: STEP_AT.checking, message: 'Putting it all together' })
  const file = join(dir, 'final.mp4')
  const render = () => {
    const started = Date.now()
    return renderVideo({
      root, sound, seconds, out: file, signal,
      onProgress: share => o.update({ percent: STEP_AT.checking + (98 - STEP_AT.checking) * share, secondsLeft: share > 0.1 ? Math.round((((Date.now() - started) / 1000) * (1 - share)) / share) : undefined }),
    })
  }
  await render()
  const [checked, looked] = await Promise.all([checkVideo(file, fast(seconds), signal), lookThroughFilm({ dir, film: file, model: o.model, signal })])
  cost += looked.costUsd
  const posterFile = join(dir, 'poster.jpg')
  await poster(file, scenes.slice(0, 5).map(s => fast(s.start + (s.end - s.start) * 0.6)), posterFile)
  return { file, poster: posterFile, result: { ...checked, credits: [...new Set(credits)] }, costUsd: cost, took: Date.now() - t0 }
}

/** Gets the real things, looks at them, and makes plan and script fit what is really there. Kept in real.json. */
async function findReal(o: MakeInput, first: Plan, own: OwnFile[], language: string, paid: (usd: number) => void, again = false): Promise<{ plan: Plan; found: Gathered }> {
  const { dir, signal } = o
  const file = join(dir, 'real.json')
  const root = join(dir, 'video')
  const known = again ? undefined : readJsonFile<Gathered & { done?: boolean }>(file)
  if (known?.done) return { plan: first, found: known }
  const save = (g: Gathered, done: boolean) => writeFileSync(file, JSON.stringify({ ...g, done }, null, 1))
  const share = (k: number, n: number, from: number, to: number) => STEP_AT.gathering + (STEP_AT.building - STEP_AT.gathering) * (from + (to - from) * (k / Math.max(1, n)))
  const get = (wants: Want[], from: number, to: number) => {
    // Named one after the other as they come in: the next one that is still on its way.
    const left = new Map(wants.map(w => [w.id, w]))
    const next = () => [...left.values()][0]
    if (wants[0]) o.update({ message: fetching(wants[0]) })
    return gatherReal({
      root,
      wants,
      signal,
      language,
      onEach: want => {
        left.delete(want.id)
        const w = next()
        o.update({ percent: share(wants.length - left.size, wants.length, from, to), ...(w ? { message: fetching(w) } : {}) })
      },
    })
  }
  save(await get(first.wants, 0, 0.35), false)
  o.update({ percent: share(1, 1, 0, 0.4), message: 'Looking at what was found' })
  const t = await tune({ dir, root, file, plan: first, own, language, model: o.model, signal, onFind: wants => o.update(wants[0] ? { message: fetching(wants[0]) } : {}) })
  paid(t.costUsd)
  const found = readReals(file)
  // An explainer is made of them. A drawn film or one of clips is still a film without.
  if (!found.reals.length && first.wants.length && first.style === 'real') throw new Error('None of the pages and logos for this video could be opened. Is this computer online?')
  writeFileSync(join(dir, 'plan.json'), JSON.stringify(t.plan, null, 1))
  save(found, true)
  return { plan: t.plan, found }
}

/** A small upright picture of the first real thing in every scene. */
async function foundStills(o: MakeInput, plan: Plan, found: Gathered): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  await Promise.all(
    plan.scenes.map(async s => {
      const r = s.real.map(id => found.reals.find(x => x.id === id)).find(x => x && x.kind !== 'logo')
      const file = r?.states[r.states.length - 1]?.file
      const from = s.own ? join(o.dir, s.own) : file ? join(o.dir, 'video', file) : null
      if (!from) return
      try {
        await ffmpeg([...(!s.own && r?.kind === 'clip' ? ['-ss', '1'] : []), '-i', from, '-frames:v', '1', '-vf', "crop='min(iw,ih*9/16)':'min(ih,iw*16/9)':(iw-ow)/2:0,scale=270:480", '-q:v', '4', join(o.stillsDir, `${s.id}.jpg`)], { signal: o.signal, timeoutMs: 20_000 })
        out.set(s.id, `/v1/videos/${o.video.id}/stills/${s.id}?v=${Date.now()}`)
      } catch (err) {
        if (o.signal.aborted) throw err
      }
    }),
  )
  return out
}

const fetching = (w: Want): string => {
  if (w.kind === 'page') return `Opening ${w.url ? new URL(w.url).hostname.replace(/^www\./, '') : w.what}`.slice(0, 60)
  if (w.kind === 'google') return `Asking Google for “${w.what}”`.slice(0, 60)
  if (w.kind === 'logo') return `Getting the ${w.what} logo`.slice(0, 60)
  return w.kind === 'person' ? `Finding ${w.what.split(',')[0]}`.slice(0, 60) : `Looking for a picture: ${w.what}`.slice(0, 60)
}

/** The studio voice for this video: the one there is, or, after a yes, one made from this very recording. Null: the recording is used. */
async function speakerFor(o: MakeInput, heard: Heard): Promise<Speaker | null> {
  if (o.video.aiVoice === false) return null
  // On somebody's own computer there is one voice. In the cloud studio everybody has their own.
  const owner = isCloud() ? o.video.owner : undefined
  const have = speakerOf(owner)
  const model = chosenVoiceModel()
  // Asked before anything is planned: with their own recording the plan is another one.
  const strange = () => {
    if (!model || knowsLanguage(model, heard.language)) return false
    o.update({ message: `${MODELS[model].name} doesn’t speak ${languageName(heard.language)}, so this uses your recording` })
    return true
  }
  if (have) return (await findEngine(have.engine)).engine && !strange() ? have : null
  const now = await voiceState(owner)
  if (!now.agreedAt) return null
  if (now.offer) return takeVoice({ ...now.offer, agreedAt: now.agreedAt, language: heard.language, owner })
  if (now.state !== 'none' || strange()) return null
  o.update({ message: 'Learning your voice, just this once' })
  try {
    return await makeSpeaker({ sample: join(o.dir, 'voice.wav'), transcript: heard.words, agreedAt: now.agreedAt, language: heard.language, owner, signal: o.signal })
  } catch (err) {
    if (o.signal.aborted) throw err
    console.error(`No studio voice yet: ${(err as Error).message}`)
    return null
  }
}

/** Short words in front of a part that tell the voice how to say it. Long ones get read aloud. */
const HOW: Record<SpokenTone, string> = { confident: 'clear, confident', curious: 'curious', warm: 'warm', excited: 'excited', serious: 'serious', calm: 'calm', playful: 'playful' }

/** Says the script in the person's own studio voice. Kept in spoken.json, so it is never said twice. */
async function sayIt(o: MakeInput, plan: Plan, speaker: Speaker, heard: Heard): Promise<{ file: string; heard: Heard; credit: string | null }> {
  const { dir, signal } = o
  const file = join(dir, 'spoken.wav')
  const script = plan.scenes.flatMap(s => scriptWords(s.say))
  const known = readJsonFile<{ script: string; heard: Heard; credit?: string | null }>(join(dir, 'spoken.json'))
  if (known?.script === script.join(' ') && existsSync(file)) return { file, heard: known.heard, credit: known.credit === undefined ? DRAMA_CREDIT : known.credit }
  const parts = spokenParts(plan.scenes)
  o.update({ message: 'Speaking it in your cloned voice' })
  const r = await speak({ dir, parts: parts.map(p => `[${HOW[plan.spoken ?? 'confident']}] ${p}`), language: heard.language, speaker, signal, onPart: (k: number, n: number) => o.update({ percent: STEP_AT.gathering + (STEP_AT.building - STEP_AT.gathering) * (0.6 + 0.4 * (k / n)) }) })
  if (r.file !== file) renameSync(r.file, file)
  const words = timeScript(script, r.heard.words, r.heard.seconds)
  const said: Heard = { ...r.heard, language: heard.language, words }
  writeFileSync(join(dir, 'spoken.json'), JSON.stringify({ script: script.join(' '), heard: said, credit: r.credit }, null, 1))
  return { file, heard: said, credit: r.credit }
}

/** The person's own photos and videos, in a size and format every step can read. */
export async function prepareOwn(o: MakeInput): Promise<OwnFile[]> {
  const out: OwnFile[] = []
  let lost = 0
  for (const f of o.video.files.filter(x => x.kind !== 'voice')) {
    const kind = f.kind as 'image' | 'video'
    try {
      out.push(await prepare(o, { name: `${f.name.replace(/\.\w+$/, '')}.${kind === 'image' ? 'jpg' : 'mp4'}`, kind, from: join(o.inDir, f.name), at: 0, seconds: 60 }))
    } catch (err) {
      if (o.signal.aborted) throw err
      // One photo that can't be read shouldn't stop the video, but the person hears about it.
      lost++
    }
  }
  if (lost) o.update({ skipped: lost })
  return out
}

/** The same for somebody's first video: nobody may have signed in to an AI yet, or it doesn't answer. Then this Mac looks by itself. */
async function safePictures(o: MakeInput): Promise<OwnFile[]> {
  const own = await prepareOwn(o)
  if (!own.length) return own
  const look = (alone: boolean) => keepSafe({ dir: o.dir, words: '', own, model: o.model, signal: o.signal, alone })
  await look(!(await canThink())).catch((err: unknown) => {
    if (err instanceof NotAllowed || o.signal.aborted) throw err
    return look(true)
  })
  return own
}

/** What lies in their folder, when they allow it. A folder that is empty, gone or locked never stops a video: then it is made without. */
async function theirFolder(o: MakeInput, heard: Heard, paid: (usd: number) => void): Promise<Shot[]> {
  if (!o.video.broll || isCloud()) return []
  let looked = 0
  try {
    makeFolder()
    const { shots, costUsd } = await lookThrough({
      dir: o.dir,
      said: heard.words.map(w => w.text).join(' '),
      model: o.model,
      signal: o.signal,
      onLook: files => (looked = files) && o.update({ message: 'Looking through your B-roll' }),
    })
    paid(costUsd)
    if (looked) o.update({ message: 'Picking the best parts' })
    o.update({ brollProblem: undefined })
    return shots
  } catch (err) {
    if (o.signal.aborted || err instanceof ClaudeError) throw err
    const code = (err as NodeJS.ErrnoException).code
    o.update({ brollProblem: code === 'EPERM' || code === 'EACCES' ? 'blocked' : 'missing' })
    console.error(`The B-roll folder couldn't be used: ${(err as Error).message}`)
    return []
  }
}

/** The pictures and clips the plan took from the folder, each once. The originals are only read. */
async function prepareBroll(o: MakeInput, plan: Plan): Promise<OwnFile[]> {
  const names = new Set(plan.scenes.flatMap(s => (s.own ? [s.own] : [])))
  const out: OwnFile[] = []
  for (const s of readShots(o.dir).filter(x => names.has(x.name))) {
    try {
      out.push({ ...(await prepare(o, { name: s.name, kind: s.kind, from: s.path, at: s.at, seconds: s.seconds })), about: s.about })
    } catch (err) {
      if (o.signal.aborted) throw err
      console.error(`${s.name} couldn't be opened: ${(err as Error).message.slice(0, 200)}`)
    }
  }
  return out
}

/** Any photo as a JPEG, any stretch of a clip as an MP4 that every step can play, no bigger than the film. */
async function prepare(o: MakeInput, f: { name: string; kind: 'image' | 'video'; from: string; at: number; seconds: number }): Promise<OwnFile> {
  const to = join(o.dir, f.name)
  if (!existsSync(to)) {
    const base = f.name.replace(/\.\w+$/, '')
    const fit = "scale='if(gt(a,9/16),-2,min(1440,iw))':'if(gt(a,9/16),min(2560,ih),-2)'"
    // Under another name until it is whole, so one that was interrupted is never taken for the real thing.
    const part = join(o.dir, `${base}.part.${f.kind === 'image' ? 'jpg' : 'mp4'}`)
    if (f.kind === 'image') {
      // In two steps: iPhone photos are stored in tiles, and those can't be put together and resized at once.
      const whole = join(o.dir, `${base}.whole.jpg`)
      await plainPicture(f.from, whole, o.signal)
      await ffmpeg(['-i', whole, '-frames:v', '1', '-vf', fit, '-q:v', '2', part], { signal: o.signal })
      rmSync(whole, { force: true })
    } else {
      // One HDR clip would turn the whole film into HDR, which many phones and apps can't play. Apple's own converter keeps the colours the
      // person knows from their phone. Ours blows the light out, so it is only for computers without that one.
      let from = { file: f.from, at: f.at, sdr: '' }
      const plain = join(o.dir, `${base}.plain.mp4`)
      if (await isHdr(f.from)) {
        const done = existsSync(APPLE) && (await run(APPLE, ['-s', f.from, '-o', plain, '-p', 'Preset1920x1080', '--start', String(f.at), '--duration', String(f.seconds), '--replace'], { signal: o.signal, timeoutMs: 180_000, allowFail: true })).code === 0 && existsSync(plain) && !(await isHdr(plain))
        from = done ? { file: plain, at: 0, sdr: '' } : { ...from, sdr: ',scale=out_primaries=bt709:out_transfer=bt709:out_color_matrix=bt709:out_range=tv' }
      }
      await ffmpeg([...(from.at ? ['-ss', String(from.at)] : []), '-i', from.file, '-t', String(f.seconds), '-an', '-vf', `${fit},fps=30${from.sdr}`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', part], { signal: o.signal })
      rmSync(plain, { force: true })
    }
    renameSync(part, to)
  }
  const p = await probe(to)
  return { name: f.name, kind: f.kind, width: p.width, height: p.height, ...(f.kind === 'video' ? { seconds: p.duration } : {}) }
}

/** On every Mac since macOS 13. */
const APPLE = '/usr/bin/avconvert'

async function isHdr(file: string): Promise<boolean> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=color_transfer', '-of', 'csv=p=0', file], { timeoutMs: 30_000 })
  return /arib-std-b67|smpte2084/.test(stdout)
}

export const readPlan = (dir: string): Plan => JSON.parse(readFileSync(join(dir, 'plan.json'), 'utf8')) as Plan
