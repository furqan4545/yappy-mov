// Everything the settings window shows besides the models: what is on this computer and how big it is. Nothing in here is waited for:
// what takes a moment to find out is shown as it was last seen, and looked at again in the background.
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { lookAgain, notSeen, type Seen } from './brain.ts'
import { VERSION, homeDir, videosDir } from './config.ts'
import { ear } from './ear.ts'
import { run, which } from './exec.ts'
import { setup, type Part } from './setup.ts'
import { speaksNow } from './pipeline/voice.ts'
import { MODELS, chosenVoiceModel } from './voice-models.ts'
import { here, library } from './pipeline/music.ts'
import { GOOD, kitSounds, madeSounds } from './pipeline/sound/catalogue.ts'

export interface ToolInfo { id: string; name: string; version: string | null; bytes: number | null; state: 'ready' | 'loading' | 'missing' | 'problem'; share: number; where: string | null; about: string }
export interface Details {
  version: string
  home: string
  log: string
  tools: ToolInfo[]
  sound: { makes: boolean; listens: boolean; sounds: number; music: { here: number; all: number } }
  voice: { state: string; engine: string | null; name: string | null }
  space: { videos: number; tools: number; music: number }
  tunnel: { state: 'open' | 'opening' | 'off'; address: string | null }
  videos: { made: number; folder: string }
}

const MINUTE = 60_000
interface Programs { ffmpeg: string | null; hyperframes: string | null }
const seen: { programs: Seen<Programs>; sounds: Seen<{ made: number; kit: number }>; music: Seen<{ here: number; all: number }>; space: Seen<Details['space']> } = { programs: notSeen(), sounds: notSeen(), music: notSeen(), space: notSeen() }

const programs = async (): Promise<Programs> => {
  const said = which('ffmpeg') ? await run('ffmpeg', ['-version'], { allowFail: true, timeoutMs: 20_000 }).then(r => r.stdout, () => '') : ''
  // Written next to it: starting it only to ask would take a second. In the Mac app it lies below a small starter, from npm around it.
  const at = which('hyperframes')
  const beside = at ? [join(dirname(at), 'node_modules', 'hyperframes'), join(dirname(realpathSync(at)), '..')] : []
  const file = beside.map(d => join(d, 'package.json')).find(f => existsSync(f))
  return { ffmpeg: /version (\d[\d.]*)/.exec(said)?.[1] ?? null, hyperframes: file ? ((JSON.parse(readFileSync(file, 'utf8')) as { version?: string }).version ?? null) : null }
}

/** Where HyperFrames keeps its Chrome. What else lies next to it isn't ours. */
const chrome = () => join(process.env.HYPERFRAMES_CACHE_DIR?.trim() || join(homedir(), '.cache', 'hyperframes'), 'chrome')

/** Bytes on the disk. What isn't there takes none. */
async function sizeOf(...folders: string[]): Promise<number> {
  const r = await run('/usr/bin/du', ['-skc', ...folders], { allowFail: true, timeoutMs: 60_000, sameGroup: true })
  return (Number(/^(\d+)\s+total$/m.exec(r.stdout)?.[1]) || 0) * 1024
}
const space = async (): Promise<Details['space']> => {
  const [videos, tools, music] = await Promise.all([
    sizeOf(videosDir()),
    sizeOf(...['models', 'ear', 'bin', 'voice-models'].map(f => join(homeDir(), f)), chrome()),
    sizeOf(join(homeDir(), 'cache', 'music')),
  ])
  return { videos, tools, music }
}

const PARTS: Record<Part['id'], Pick<ToolInfo, 'name' | 'about'>> = {
  hear: { name: 'Whisper', about: 'Understands every word you say' },
  draw: { name: 'HyperFrames', about: 'Draws the pictures, with a small Chrome of its own' },
  sounds: { name: 'Earshot', about: 'Makes the sound effects of every video new' },
  music: { name: 'Music', about: 'The pieces to start with. More come when a video needs them' },
  listens: { name: 'Listening model', about: 'Finds the music that fits, and listens to every finished video' },
}

export function details(o: { tunnel: string | null; made: number }): Details {
  void lookAgain(seen.programs, 60 * MINUTE, programs)
  void lookAgain(seen.space, 5 * MINUTE, space)
  void lookAgain(seen.music, MINUTE, async () => {
    const all = library()
    return { here: all.filter(t => here(t)).length, all: all.length }
  })
  // What sounds the same to an ear counts once.
  void lookAgain(seen.sounds, 60 * MINUTE, async () => ({ made: new Set(madeSounds().filter(s => s.quality >= GOOD).map(s => s.alike)).size, kit: new Set(kitSounds().map(s => s.alike)).size }))
  const p = seen.programs.now
  const s = setup()
  const e = ear()
  const home = homeDir()
  const versions: Partial<Record<Part['id'], string | null>> = { hear: 'large-v3-turbo', draw: p?.hyperframes }
  const places: Partial<Record<Part['id'], string>> = { hear: join(home, 'models'), draw: chrome(), sounds: join(home, 'ear'), listens: join(home, 'ear'), music: join(home, 'cache', 'music') }
  const ready = (id: string, name: string, about: string, program: string, version: string | null): ToolInfo => ({ id, name, about, version, bytes: null, state: which(program) ? 'ready' : 'missing', share: which(program) ? 1 : 0, where: which(program) })
  const off = process.env.YAPPERBOARD_TUNNEL === '0'
  const mine = speaksNow()
  const model = chosenVoiceModel()
  return {
    version: VERSION,
    home,
    log: join(homedir(), 'Library', 'Logs', 'Yappy.log'),
    tools: [
      ...s.parts.map((x): ToolInfo => ({ id: x.id, ...PARTS[x.id], version: versions[x.id] ?? null, bytes: x.bytes, state: x.done ? 'ready' : x.problem ? 'problem' : s.asked ? 'loading' : 'missing', share: x.share, where: places[x.id] ?? null })),
      ready('ffmpeg', 'FFmpeg', 'Cuts your voice and puts the video together', 'ffmpeg', p?.ffmpeg ?? null),
    ],
    sound: { makes: e.makes, listens: e.listens, sounds: (e.makes ? seen.sounds.now?.made : seen.sounds.now?.kit) ?? 0, music: seen.music.now ?? { here: 0, all: 0 } },
    voice: { state: mine ? 'ready' : 'none', engine: mine ? (mine.engine === 'fish' ? 'Fish Audio' : mine.engine === 'local' && model ? MODELS[model].name : 'VoiceStudio') : null, name: mine?.name ?? null },
    space: seen.space.now ?? { videos: 0, tools: 0, music: 0 },
    tunnel: { state: off ? 'off' : o.tunnel ? 'open' : 'opening', address: o.tunnel },
    videos: { made: o.made, folder: videosDir() },
  }
}
