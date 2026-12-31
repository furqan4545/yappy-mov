// Runs other programs. Never through a shell, so file names and search words can't become commands.
import { spawn, type SpawnOptions } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, delimiter } from 'node:path'

export interface RunResult {
  code: number
  stdout: string
  stderr: string
}

export interface RunOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
  signal?: AbortSignal
  input?: string
  /** Called with each piece of output as it arrives. */
  onOutput?: (text: string) => void
  /** Ends together with whoever started us, instead of on its own. For programs that start nothing themselves. */
  sameGroup?: boolean
  /** Don't throw when the program fails. */
  allowFail?: boolean
}

export class RunError extends Error {
  result: RunResult
  constructor(message: string, result: RunResult) {
    super(message)
    this.result = result
  }
}

/** Folders where Homebrew, npm and Claude Code put programs. A login item starts with almost no PATH. */
export function fullPath(): string {
  const extra = [join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']
  const have = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  return [...new Set([...have, ...extra])].join(delimiter)
}

export function which(cmd: string): string | null {
  for (const dir of fullPath().split(delimiter)) {
    const p = join(dir, cmd)
    if (existsSync(p)) return p
  }
  return null
}

export function run(cmd: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const own = !opts.sameGroup && process.platform !== 'win32'
    const options: SpawnOptions = {
      cwd: opts.cwd,
      env: { ...(opts.env ?? process.env), PATH: fullPath() },
      stdio: [opts.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      detached: own,
    }
    const child = spawn(cmd, args, options)
    let stdout = ''
    let stderr = ''
    let killedFor: string | null = null
    const kill = (why: string) => {
      killedFor = why
      // The whole group: renderers start their own browsers.
      try {
        if (child.pid) process.kill(own ? -child.pid : child.pid, 'SIGTERM')
      } catch {
        child.kill('SIGTERM')
      }
      setTimeout(() => {
        try {
          if (child.pid && child.exitCode === null) process.kill(own ? -child.pid : child.pid, 'SIGKILL')
        } catch {}
      }, 4000).unref()
    }
    const timer = opts.timeoutMs ? setTimeout(() => kill('took too long'), opts.timeoutMs) : null
    const onAbort = () => kill('was cancelled')
    if (opts.signal?.aborted) onAbort()
    opts.signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout?.on('data', (d: Buffer) => {
      const s = d.toString()
      stdout += s
      if (stdout.length > 24_000_000) stdout = stdout.slice(-12_000_000)
      opts.onOutput?.(s)
    })
    child.stderr?.on('data', (d: Buffer) => {
      const s = d.toString()
      stderr += s
      if (stderr.length > 4_000_000) stderr = stderr.slice(-2_000_000)
      opts.onOutput?.(s)
    })
    const done = () => {
      if (timer) clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
    }
    child.on('error', err => {
      done()
      reject(new RunError(`${cmd} couldn't start: ${err.message}`, { code: -1, stdout, stderr }))
    })
    child.on('close', code => {
      done()
      const result = { code: code ?? -1, stdout, stderr }
      if (killedFor) reject(new RunError(`${cmd} ${killedFor}`, result))
      else if (result.code !== 0 && !opts.allowFail)
        reject(new RunError(`${cmd} failed (${result.code}): ${(stderr || stdout).trim().slice(-900)}`, result))
      else resolve(result)
    })
    // It may be gone before it has read everything. What went wrong is told by its end, not here.
    child.stdin?.on('error', () => {})
    if (opts.input !== undefined) child.stdin?.end(opts.input)
  })
}

export const ffmpeg = (args: string[], opts: RunOptions = {}) =>
  run('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-v', 'error', ...args], { timeoutMs: 600_000, ...opts })

export interface Probe {
  duration: number
  width: number
  height: number
  fps: number
  hasVideo: boolean
  hasAudio: boolean
}

export async function probe(file: string): Promise<Probe> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,avg_frame_rate,duration:stream_side_data=rotation', '-of', 'json', file], { timeoutMs: 60_000 })
  const j = JSON.parse(stdout) as { format?: { duration?: string }; streams?: { codec_type: string; width?: number; height?: number; avg_frame_rate?: string; duration?: string; side_data_list?: { rotation?: number }[] }[] }
  const v = j.streams?.find(s => s.codec_type === 'video')
  const a = j.streams?.find(s => s.codec_type === 'audio')
  const [n, d] = (v?.avg_frame_rate ?? '0/1').split('/').map(Number)
  const turned = Math.abs(v?.side_data_list?.find(s => s.rotation !== undefined)?.rotation ?? 0) % 180 === 90
  const w = v?.width ?? 0
  const h = v?.height ?? 0
  return {
    duration: Number(j.format?.duration ?? v?.duration ?? a?.duration ?? 0) || 0,
    width: turned ? h : w,
    height: turned ? w : h,
    fps: d ? (n ?? 0) / d : 0,
    hasVideo: !!v,
    hasAudio: !!a,
  }
}
