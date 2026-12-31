// The only things Claude can do while it draws a video: write its scenes, and put a scene right that doesn't play. Nobody looks at the
// scenes again (30 Dec 2026: "just finish the whole video and send it, don't do the review at all"). Each tool does one fixed thing
// inside the video's own folder. The same tools are used by Claude Code
// on your computer (as a small MCP server, kit-mcp.ts) and by the Claude API in the cloud studio (api.ts).
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Script } from 'node:vm'
import { RunError, ffmpeg, run } from '../exec.ts'
import { seeTool } from './real/see.ts'

export interface ToolImage {
  mime: 'image/jpeg' | 'image/png'
  base64: string
}
export interface ToolResult {
  text: string
  images?: ToolImage[]
  failed?: boolean
}
export interface Tool {
  name: string
  description: string
  input: Record<string, unknown>
  run(input: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult>
}

/** What the tools need to know about the video. Saved as kit.json so the MCP server can read it too. */
export interface SceneBook {
  root: string
  scenes: { id: string; start: number; end: number }[]
  /** The scenes this Claude may change. The others it can only read and look at. */
  mine: string[]
  /** True for the Claude that draws the shared things (lib/set.js) before the others start. */
  makesSet?: boolean
  /** The list of real things that were found (real.json), for whoever looks at them or directs with them. */
  real?: string
  /** 'see': for the Claude that only looks at what was found. 'stage': for the one that directs a whole film (stage/desk.ts). */
  only?: 'see' | 'stage'
  /** Something in it doesn't play at all: only now can what is written be read and changed. */
  repair?: boolean
  /** The language of the video, for the pages it fetches. */
  language?: string
}

/** Pages Claude wrote are drawn in a browser that can't reach any network, not even this one. */
const renderEnv = (): NodeJS.ProcessEnv => ({ ...process.env, DO_NOT_TRACK: '1', HYPERFRAMES_SKIP_SKILLS: '1', HYPERFRAMES_NO_UPDATE_CHECK: '1', PRODUCER_RESTRICT_PAGE_NETWORK: 'true', PRODUCER_NON_PUBLIC_CIDRS: '0.0.0.0/0,::/0' })

export const hyperframes = (args: string[], opts: Parameters<typeof run>[2] = {}) => run('hyperframes', args, { env: renderEnv(), timeoutMs: 180_000, ...opts })

/** Things a scene may never contain: the renderer needs every frame to be repeatable, and nothing may leave the computer. */
const FORBIDDEN: [RegExp, string][] = [
  [/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts/, 'network calls'],
  [/(?:src|href|url\()\s*=?\s*["'(]?\s*(?:https?:)?\/\/(?!www\.w3\.org)/i, 'files from the internet (use assets/ or lib/)'],
  [/\bimport\s*\(?\s*["']https?:/i, 'scripts from the internet'],
  [/["'(](?:file:|\/(?:Users|home|etc|private|var|tmp)\b)|\bfile:\/\/|\.\.[\\/]|(?:src|href|poster)\s*=\s*["']?\s*[\\/]|url\(\s*["']?\s*[\\/]/i, 'files outside the video folder'],
  [/\bDate\.now\s*\(|new Date\s*\(\s*\)|performance\.now\s*\(/, 'the clock (use timeline time)'],
  [/\bMath\.random\s*\(/, 'Math.random (use Kit.random(seed))'],
  [/\brequestAnimationFrame\s*\(|\bsetInterval\s*\(|\bsetTimeout\s*\(/, 'timers (use the timeline)'],
  [/<iframe|<object|<embed|<form|<base\b|<meta[^>]+http-equiv/i, 'frames, forms or redirects'],
  [/repeat\s*:\s*-1/, 'endless repeats (use a number)'],
]

/** What a piece of code may not contain, one sentence each. */
export const forbidden = (code: string): string[] => FORBIDDEN.filter(([re]) => re.test(code)).map(([, what]) => `Not allowed: ${what}.`)

export function sceneProblems(id: string, html: string): string[] {
  const out: string[] = []
  if (!/^\s*<template>[\s\S]*<\/template>\s*$/.test(html)) out.push('The whole file must sit inside one <template>…</template>.')
  if (!html.includes(`data-composition-id="${id}"`)) out.push(`The root must be <div id="root" data-composition-id="${id}" data-width="1080" data-height="1920">.`)
  if (!html.includes(`__timelines["${id}"]`) && !html.includes(`__timelines['${id}']`)) out.push(`Register the timeline last: window.__timelines["${id}"] = tl.`)
  out.push(...forbidden(html))
  if (html.length > 120_000) out.push('The scene is too long. Keep it under 120,000 characters.')
  out.push(...slips(html))
  return out
}

/** A typo that would keep the scene from playing. The code is only read, never run. */
function slips(html: string): string[] {
  return [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].flatMap(m => {
    try {
      new Script(m[1]!)
      return []
    } catch (err) {
      return [`The code can't be read: ${(err as Error).message}`]
    }
  })
}

const TRY_SET = fileURLToPath(new URL('./try-set.ts', import.meta.url))

/**
 * Runs the set once and tries every drawing in it: a typo here would break several scenes at once.
 * It is code somebody's words led Claude to write, so it never runs in this program. See try-set.ts.
 */
export async function setProblems(js: string, signal?: AbortSignal): Promise<string[]> {
  // --permission without any --allow: only this one file may be read. It says nothing about the built-in database or
  // about signals to other programs, so the first is switched off, and so is the way out of the box: making code from text.
  const args = ['--permission', `--allow-fs-read=${TRY_SET}`, '--no-experimental-sqlite', '--disallow-code-generation-from-strings', '--max-old-space-size=256', '--no-warnings', TRY_SET]
  try {
    const r = await run(process.execPath, args, { env: {}, input: js, timeoutMs: 6000, signal, allowFail: true, sameGroup: true })
    const said: unknown = JSON.parse(r.stdout)
    if (Array.isArray(said)) return said.slice(0, 20).map(x => String(x).slice(0, 400))
  } catch (err) {
    if (signal?.aborted) throw err
    const last = err instanceof RunError ? err.result.stderr.trim().split('\n').pop() : ''
    if (/took too long/.test((err as Error).message)) return [`- It never ends${last && /^\w{1,60}$/.test(last) ? `: look for a loop in Set_.${last}` : ''}. Loops need a fixed number of turns, also when a setting is missing.`]
  }
  return ['- It couldn’t be tried out. Keep it to plain functions that return text.']
}

export function sceneTools(book: SceneBook): Tool[] {
  const { root } = book
  const ids = book.scenes.map(s => s.id)
  const file = (id: string) => join(root, 'compositions', `${id}.html`)
  const known = (id: unknown): string => {
    if (typeof id !== 'string' || !ids.includes(id)) throw new Error(`There is no scene called ${String(id)}. The scenes are ${ids.join(', ')}.`)
    return id
  }
  const mine = (id: unknown): string => {
    const k = known(id)
    if (!book.mine.includes(k)) throw new Error(`${k} is being drawn by somebody else. Yours: ${book.mine.join(', ')}.`)
    return k
  }
  const setFile = join(root, 'lib', 'set.js')
  /** What was sent and could not be saved, by scene or 'set'. Only that is changed afterwards, piece by piece: sending all of it again takes minutes. */
  const refused = new Map<string, string>()
  const again = (what: string, tool: string) => `\nCorrect it with ${tool}; you don't have to send ${what} again.`
  /** What may be changed: something that was refused or, in a repair, what is there. */
  const toChange = (key: string, there: string): string => {
    const text = refused.get(key) ?? (book.repair ? readFileSync(there, 'utf8') : undefined)
    if (text === undefined) throw new Error('It is saved and stays as it is. Go on.')
    return text
  }
  const save = (id: string, html: string): ToolResult => {
    const problems = sceneProblems(id, html)
    if (problems.length) {
      refused.set(id, html)
      return { text: `Not saved.\n${problems.map(p => `- ${p}`).join('\n')}${again('the scene', 'edit_scene')}`, failed: true }
    }
    refused.delete(id)
    writeFileSync(file(id), html)
    return { text: `Saved ${id}.` }
  }
  const idInput = { type: 'string', enum: ids }
  const mineInput = { type: 'string', enum: book.mine }
  const saveSet = async (js: string, signal?: AbortSignal): Promise<ToolResult> => {
    const bad = forbidden(js).map(b => `- ${b}`)
    if (js.length > 80_000) bad.push('- It is too long. Keep it under 80,000 characters.')
    // Nothing is run that we already know we don't want.
    if (!bad.length) bad.push(...(await setProblems(js, signal)))
    if (bad.length) {
      refused.set('set', js)
      return { text: `Not saved.\n${bad.join('\n')}${again('the set', 'edit_set')}`, failed: true }
    }
    refused.delete('set')
    writeFileSync(setFile, js)
    return { text: 'Saved the set.' }
  }
  const setTools: Tool[] = [
    {
      name: 'write_set',
      description: 'Saves lib/set.js: the drawings that appear in more than one scene, as functions on window.Set_ (for example Set_.car({ x, y, scale, id })) that return SVG or HTML text or, in 3D, build things. Every scene can use them.',
      input: { type: 'object', additionalProperties: false, required: ['js'], properties: { js: { type: 'string', description: 'The complete file' } } },
      run: (i, signal) => saveSet(String(i.js ?? ''), signal),
    },
    {
      name: 'edit_set',
      description: 'Only for a set that was not saved: changes one piece of what you sent. "find" must appear exactly once.',
      input: { type: 'object', additionalProperties: false, required: ['find', 'replace'], properties: { find: { type: 'string' }, replace: { type: 'string' } } },
      run: async (i, signal) => {
        const js = toChange('set', setFile)
        const find = String(i.find ?? '')
        const count = find ? js.split(find).length - 1 : 0
        if (count !== 1) return { text: count ? `That text appears ${count} times in the set. Include more of what is around it.` : 'That text isn’t in the set.', failed: true }
        return saveSet(js.replace(find, () => String(i.replace ?? '')), signal)
      },
    },
  ]

  const all: Tool[] = [
    ...(book.makesSet ? setTools : []),
    ...(book.real ? [seeTool(root, book.real)] : []),
    {
      name: 'write_scene',
      description: 'Saves a whole scene file, replacing what was there.',
      input: { type: 'object', additionalProperties: false, required: ['id', 'html'], properties: { id: mineInput, html: { type: 'string', description: 'The complete <template>…</template> file' } } },
      run: async i => save(mine(i.id), String(i.html ?? '')),
    },
    {
      name: 'edit_scene',
      description: 'Only for a scene that was not saved or does not play: changes one piece of it. "find" must appear exactly once.',
      input: { type: 'object', additionalProperties: false, required: ['id', 'find', 'replace'], properties: { id: mineInput, find: { type: 'string' }, replace: { type: 'string' } } },
      run: async i => {
        const id = mine(i.id)
        const html = toChange(id, file(id))
        const find = String(i.find ?? '')
        const count = find ? html.split(find).length - 1 : 0
        if (count !== 1) return { text: count ? `That text appears ${count} times in ${id}. Include more of what is around it.` : `That text isn't in ${id}. Read the scene and try again.`, failed: true }
        return save(id, html.replace(find, () => String(i.replace ?? '')))
      },
    },
    {
      name: 'read_scene',
      description: 'Shows the file of a scene.',
      input: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: idInput } },
      run: async i => ({ text: readFileSync(file(known(i.id)), 'utf8') }),
    },
  ]
  return book.repair ? all : all.filter(t => t.name !== 'read_scene')
}

/** Exact moments of the video, side by side in one small JPEG. */
export async function frames(root: string, at: number[], signal?: AbortSignal, tile = 400): Promise<ToolImage> {
  const dir = mkdtempSync(join(tmpdir(), 'yap-look-'))
  try {
    await hyperframes(['snapshot', root, '--at', at.map(t => t.toFixed(3)).join(','), '--no-end', '--output', dir], { signal })
    const shots = readdirSync(dir).filter(f => /^frame-.*\.png$/.test(f)).sort()
    if (!shots.length) throw new Error('The scene could not be drawn.')
    const out = join(dir, 'sheet.jpg')
    const inputs = shots.flatMap(f => ['-i', join(dir, f)])
    const scale = shots.map((_, k) => `[${k}]scale=${tile}:-2[s${k}]`).join(';')
    const join_ = shots.length > 1 ? `;${shots.map((_, k) => `[s${k}]`).join('')}hstack=inputs=${shots.length}[o]` : ';[s0]null[o]'
    await ffmpeg([...inputs, '-filter_complex', scale + join_, '-map', '[o]', '-frames:v', '1', '-q:v', '4', out])
    return { mime: 'image/jpeg', base64: readFileSync(out).toString('base64') }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

type Section = { findings?: Record<string, unknown>[] }
interface CheckReport { runtime?: Section }

/** Findings that don't matter here: the captions sit lower than the checker likes, on purpose. */
const IGNORED = /outside_safe_zone|caption_zone|silent_film|no_audio|craft|missing_audio|font_family_without|contrast_aa_large|studio|track_index|clip_missing|sweep_static|duration_mismatch|sparse_keyframes|keyframe|variables|editable|stable_id/i

/** What keeps scenes from playing. A program runs them once, in seconds; how they look is nobody's business here. */
export async function problems(root: string, ids: string[], signal?: AbortSignal): Promise<string[]> {
  const r = await hyperframes(['check', root, '--json', '--no-craft', '--no-contrast', '--safe-zone', 'off', '--samples', '6'], { allowFail: true, signal })
  let report: CheckReport
  try {
    report = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))) as CheckReport
  } catch {
    return [`The check could not run: ${(r.stderr || r.stdout).trim().slice(-300)}`]
  }
  const out = new Set<string>()
  // Only what goes wrong while it plays. The checker's rules of style once threw away a film whose 22 scenes all played (30 Dec 2026).
  for (const o of report.runtime?.findings ?? []) {
    const where = [o.file, o.sourceFile, o.compositionId, o.selector, o.element].filter(x => typeof x === 'string').join(' ')
    if (!/error/i.test(String(o.severity ?? o.level ?? '')) || typeof o.message !== 'string' || IGNORED.test(String(o.code ?? o.rule ?? o.id ?? '')) || /captions/.test(where)) continue
    const fix = o.fixHint ?? o.fix ?? o.hint
    out.add(`- ${where ? `${where}: ` : ''}${o.message}${typeof fix === 'string' ? ` Fix: ${fix}` : ''}`.slice(0, 420))
  }
  for (const id of ids) if (!existsSync(join(root, 'compositions', `${id}.html`))) out.add(`- ${id} has no file.`)
  return [...out].slice(0, 25)
}
