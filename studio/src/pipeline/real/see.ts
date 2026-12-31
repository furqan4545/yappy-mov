// Lets Claude look at the real things that were found, and read what is written on the pages: before the script is final, and again
// while the scenes are made.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ffmpeg } from '../../exec.ts'
import type { Tool, ToolImage } from '../tools.ts'
import { openChrome } from './chrome.ts'
import type { Gathered, Real, RealState } from './types.ts'

export const readReals = (file: string): Gathered => (existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Gathered) : { reals: [], missing: [] })

/** Where the words on a page are, one per line, without what was already there before. */
export function spotRows(state: RealState, before?: RealState, most = 90): string[] {
  const known = new Set(before?.spots.map(s => `${s.text}|${Math.round(s.y)}`))
  const rows = state.spots.filter(s => s.text.trim() && !known.has(`${s.text}|${Math.round(s.y)}`))
  const out = rows.slice(0, most).map(s => `"${s.text.slice(0, 90)}" ${s.tag} at ${Math.round(s.x)},${Math.round(s.y)} size ${Math.round(s.w)}x${Math.round(s.h)}`)
  if (rows.length > most) out.push(`… and ${rows.length - most} more below`)
  return out
}

export function realRow(r: Real): string {
  const size = r.states.map((s, k) => `${r.states.length > 1 ? `state ${k} ` : ''}${Math.round(s.w)}x${Math.round(s.h)}`).join(', ')
  return `${r.id} (${r.kind}): ${r.title || r.what}. ${size}${r.seconds ? `, ${r.seconds.toFixed(1)} s` : ''}${r.colour ? `, brand colour ${r.colour}` : ''}`
}

/** Everything about one page, ready to be put into a prompt. */
export const pageRows = (r: Real, most?: number): string => r.states.map((s, k) => `${r.id}, state ${k}, ${Math.round(s.w)}x${Math.round(s.h)}${k ? ' (only what is new)' : ''}:\n${spotRows(s, r.states[k - 1], most).map(x => `  ${x}`).join('\n')}`).join('\n')

/** One picture of a thing: every state of a page side by side, four moments of a clip, a logo on light and on dark. */
export async function pictureOf(root: string, r: Real, signal?: AbortSignal): Promise<ToolImage> {
  const dir = mkdtempSync(join(tmpdir(), 'yap-real-'))
  try {
    const out = join(dir, 'see.jpg')
    const files = r.states.slice(0, 5).map(s => join(root, s.file))
    if (r.kind === 'logo') {
      const s = r.states[0]!
      const data = `data:${/\.svg$/i.test(s.file) ? 'image/svg+xml' : 'image/png'};base64,${readFileSync(files[0]!).toString('base64')}`
      const half = (ground: string) => `<div style="width:215px;height:200px;background:${ground};display:flex;align-items:center;justify-content:center"><img src="${data}" style="max-width:160px;max-height:130px"></div>`
      const chrome = await openChrome(signal)
      try {
        const tab = await chrome.tab()
        await tab.js(async (html: string) => {
          document.body.style.cssText = 'margin:0;display:flex'
          document.body.innerHTML = html
          await Promise.all([...document.images].map(i => i.decode().catch(() => {})))
        }, half('#ffffff') + half('#111111'))
        await tab.shot(join(dir, 'logo.png'), 0, 200)
      } finally {
        chrome.close()
      }
      await ffmpeg(['-i', join(dir, 'logo.png'), '-frames:v', '1', '-q:v', '4', out], { signal })
    } else if (r.kind === 'clip') {
      const long = r.seconds ?? 4
      const at = [0.05, 0.35, 0.65, 0.92].map(p => (p * long).toFixed(2))
      const chain = at.map((_, k) => `[${k}]scale=300:-2[s${k}]`).join(';')
      await ffmpeg([...at.flatMap(t => ['-ss', t, '-i', files[0]!]), '-filter_complex', `${chain};${at.map((_, k) => `[s${k}]`).join('')}hstack=inputs=4[o]`, '-map', '[o]', '-frames:v', '1', '-q:v', '4', out], { signal })
    } else {
      const wide = files.length > 3 ? 360 : 430
      const tall = 1500
      const chain = files.map((_, k) => `[${k}]scale=${wide}:-2,crop=${wide}:min(ih\\,${tall}):0:0,pad=${wide + 10}:${tall}:0:0:gray[s${k}]`).join(';')
      await ffmpeg([...files.flatMap(f => ['-i', f]), '-filter_complex', files.length > 1 ? `${chain};${files.map((_, k) => `[s${k}]`).join('')}hstack=inputs=${files.length}[o]` : `[0]scale='min(700,iw)':-2,crop=iw:min(ih\\,${tall}):0:0[o]`, '-map', '[o]', '-frames:v', '1', '-q:v', '4', out], { signal })
    }
    return { mime: 'image/jpeg', base64: readFileSync(out).toString('base64') }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The tool itself. `file` is the list of what was found. */
export function seeTool(root: string, file: string): Tool {
  return {
    name: 'see_real',
    description: 'Shows real things that were found: every state of a page side by side with the words on it and their places, a logo on light and on dark, a person, a photo, four moments of a clip. Up to three at once.',
    input: { type: 'object', additionalProperties: false, required: ['ids'], properties: { ids: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string' } } } },
    run: async (i, signal) => {
      const { reals } = readReals(file)
      const want = (Array.isArray(i.ids) ? i.ids : [i.ids]).slice(0, 3).flatMap(id => reals.filter(r => r.id === id))
      if (!want.length) return { text: `There is nothing with that name. Found: ${reals.map(r => r.id).join(', ') || 'nothing'}.`, failed: true }
      const images = await Promise.all(want.map(r => pictureOf(root, r, signal)))
      return { text: want.map(r => [realRow(r), ...(r.kind === 'page' || r.kind === 'google' ? [pageRows(r)] : [])].join('\n')).join('\n\n'), images }
    },
  }
}
