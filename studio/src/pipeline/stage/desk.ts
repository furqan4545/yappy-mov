// What the Claude who directs a film can do: say which words stand on screen, write the acts, and get icons and real things. It never goes
// over the film again (30 Dec 2026); only an act that doesn't run is put right. Each tool does one fixed thing inside the video's own folder.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ffmpeg } from '../../exec.ts'
import { findTool } from '../real/tune.ts'
import { readReals, seeTool } from '../real/see.ts'
import { forbidden, hyperframes, type SceneBook, type Tool, type ToolImage, type ToolResult } from '../tools.ts'
import { MOST_ACTS, fetchIcons, inActs, linesProblem, readAct, readBook, saveAct, saveClips, saveLines, saveReals, stageOf } from './film.ts'
import { searchIcons } from './icons.ts'
import { inspectFilm, type FilmReport } from './inspect.ts'

const s = (t: number) => t.toFixed(1)

/** Exact moments of the film, eight in a row. */
export async function moments(root: string, at: number[], signal?: AbortSignal, wide = 300): Promise<ToolImage> {
  const dir = mkdtempSync(join(tmpdir(), 'yap-stage-'))
  try {
    await hyperframes(['snapshot', root, '--at', at.map(t => t.toFixed(3)).join(','), '--no-end', '--output', dir], { signal })
    const shots = readdirSync(dir).filter(f => /^frame-.*\.png$/.test(f)).sort()
    if (!shots.length) throw new Error('The film could not be drawn.')
    const cols = Math.min(8, shots.length)
    const out = join(dir, 'sheet.jpg')
    const cells = shots.map((_, k) => `[${k}]scale=${wide}:-2,pad=iw+6:ih+6:3:3:black[s${k}]`).join(';')
    const [w, h] = [wide + 6, Math.round((wide * 16) / 9 / 2) * 2 + 6]
    const lay = shots.map((_, k) => `${(k % cols) * w}_${Math.floor(k / cols) * h}`).join('|')
    await ffmpeg([...shots.flatMap(f => ['-i', join(dir, f)]), '-filter_complex', shots.length > 1 ? `${cells};${shots.map((_, k) => `[s${k}]`).join('')}xstack=inputs=${shots.length}:layout=${lay}:fill=black[o]` : `${cells};[s0]null[o]`, '-map', '[o]', '-frames:v', '1', '-q:v', '3', out], { signal })
    return { mime: 'image/jpeg', base64: readFileSync(out).toString('base64') }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Runs the film, and once more when it plays clips the renderer didn't know of yet. */
export async function tryFilm(root: string, signal?: AbortSignal): Promise<FilmReport> {
  const { seconds } = stageOf(root)
  const r = await inspectFilm(root, seconds, signal)
  if (r.error) return { ...r, error: inActs(root, r.error) }
  return saveClips(root, r.clips) ? inspectFilm(root, seconds, signal) : r
}

/** What is wrong, in plain sentences. With `within` only what belongs to one act: the rest isn't written yet, or is somebody's next step. */
export function inPlainWords(r: FilmReport, within?: { from: number; to: number }): string[] {
  if (r.error) return [`It doesn't run: ${r.error}`]
  const hit = (from: number, to: number) => !within || (to > within.from && from < within.to)
  const when = (f: string) => /(\d+(?:\.\d+)?) ?s/.exec(f)
  return [
    ...r.quiet.filter(q => hit(q.from, q.to)).map(q => `Nothing happens from ${s(Math.max(q.from, within?.from ?? 0))} to ${s(Math.min(q.to, within?.to ?? q.to))} s. Something has to land, travel, open or be used there.`),
    ...r.hollow.filter(h => hit(h.from, h.to)).map(h => `From ${s(Math.max(h.from, within?.from ?? 0))} to ${s(Math.min(h.to, within?.to ?? h.to))} s ${h.where} is empty. The whole height of the picture is used: make things bigger, set them one above the other, or let the scene go on there.`),
    ...r.faults.filter(f => { const t = when(f); return !t || hit(Number(t[1]), Number(t[1]) + 0.01) }),
  ]
}

export function stageTools(book: SceneBook): Tool[] {
  const { root } = book
  const real = book.real!
  const { seconds, paper } = stageOf(root)
  const said = (JSON.parse(readFileSync(join(root, 'lib', 'words.js'), 'utf8').replace(/^window\.YAP_WORDS = /, '')) as { film: { words: { s: string }[] } }).film.words.map(w => ({ text: w.s }))
  const numbers = () => readBook(root).acts.map(a => a.n)
  const known = (n: unknown): number => {
    if (!numbers().includes(Number(n))) throw new Error(`There is no act ${String(n)} yet. There is: ${numbers().join(', ') || 'none'}.`)
    return Number(n)
  }
  /** Saves an act when it is allowed, fetches its icons and plays the film. Only what keeps it from running is said. */
  const keep = async (act: { n: number; from: number; to: number }, js: string, signal?: AbortSignal): Promise<ToolResult> => {
    const bad = forbidden(js)
    if (js.length > 60_000) bad.push('It is too long. Keep an act under 60,000 characters.')
    if (/<\/script|<script|<template/i.test(js)) bad.push('Only the code of the act, without tags around it.')
    if (/B\.(tell|say|play)\s*\(|Board\.stage\s*\(/.test(js)) bad.push('The stage, the words on screen and B.play() are there already. Leave them out.')
    if (paper && /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]|\bB\.emoji\s*\(|\bE\(/u.test(js)) bad.push('No emoji and no icons: people are B.person and B.closeup, things are B.thing, all drawn from shapes.')
    if (bad.length) return { text: `Not saved.\n${bad.map(b => `- ${b}`).join('\n')}`, failed: true }
    saveAct(root, act, js)
    await fetchIcons(root, signal)
    const r = await tryFilm(root, signal)
    const saved = `Saved act ${act.n}, ${s(act.from)} to ${s(act.to)} s.`
    return r.error ? { text: `${saved} It doesn't run: ${r.error}`, failed: true } : { text: `${saved} ${act.to < seconds - 0.5 ? 'Write the next one.' : 'That was the last one: stop.'}` }
  }
  const more = findTool(root, real, book.language)
  const all: Tool[] = [
    {
      name: 'write_words',
      description: 'Sets the words on screen: everything that is said, in order, a few words a line, the strong part of a line between two *stars*. Their times come from the voice.',
      input: { type: 'object', additionalProperties: false, required: ['lines'], properties: { lines: { type: 'array', items: { type: 'string' } } } },
      run: async i => {
        const lines = (Array.isArray(i.lines) ? i.lines : []).map(x => String(x).trim()).filter(Boolean)
        const wrong = linesProblem(lines, said)
        if (wrong) return { text: `Not saved. ${wrong}`, failed: true }
        const long = lines.filter(l => l.replace(/\*/g, '').length > 34)
        saveLines(root, lines)
        return { text: `Saved ${lines.length} lines.${long.length ? ` These are long and take three rows, break them up: ${long.map(l => `"${l}"`).join(', ')}` : ''}` }
      },
    },
    {
      name: 'write_act',
      description: 'Saves one act of the film, replacing what was there, and says when it does not run. An act is plain code that uses B, T, R, L and P; it has its own room for names. Times are seconds of the whole film.',
      input: {
        type: 'object',
        additionalProperties: false,
        required: ['n', 'from', 'to', 'js'],
        properties: { n: { type: 'integer', minimum: 1, maximum: MOST_ACTS }, from: { type: 'number', description: 'Second of the film at which this act begins' }, to: { type: 'number', description: 'Second at which the next one takes over' }, js: { type: 'string' } },
      },
      run: async (i, signal) => {
        const n = Math.round(Number(i.n))
        const [from, to] = [Math.max(0, Number(i.from)), Math.min(seconds, Number(i.to))]
        if (!(n >= 1 && n <= MOST_ACTS) || !(to > from)) return { text: 'An act needs a number and a beginning before its end.', failed: true }
        return keep({ n, from, to }, String(i.js ?? ''), signal)
      },
    },
    {
      name: 'edit_act',
      description: 'Changes pieces of an act, all of them at once. Every "find" must appear exactly once in it.',
      input: {
        type: 'object',
        additionalProperties: false,
        required: ['n', 'edits'],
        properties: { n: { type: 'integer' }, edits: { type: 'array', minItems: 1, maxItems: 30, items: { type: 'object', additionalProperties: false, required: ['find', 'replace'], properties: { find: { type: 'string' }, replace: { type: 'string' } } } } },
      },
      run: async (i, signal) => {
        const n = known(i.n)
        let js = readAct(root, n)!
        for (const e of (Array.isArray(i.edits) ? i.edits : []) as { find?: unknown; replace?: unknown }[]) {
          const find = String(e.find ?? '')
          const count = find ? js.split(find).length - 1 : 0
          if (count !== 1) return { text: `Nothing was changed. This text ${count ? `appears ${count} times` : 'is not'} in act ${n}: ${find.slice(0, 160)}`, failed: true }
          js = js.replace(find, () => String(e.replace ?? ''))
        }
        return keep(readBook(root).acts.find(a => a.n === n)!, js, signal)
      },
    },
    {
      name: 'read_act',
      description: 'Shows the code of an act.',
      input: { type: 'object', additionalProperties: false, required: ['n'], properties: { n: { type: 'integer' } } },
      run: async i => ({ text: readAct(root, known(i.n))! }),
    },
    {
      name: 'find_icons',
      description: 'Finds 3D icons by plain English words: people, faces, things, food, places, work, money, signs. There are about 1,600. Ask for everything you need in one call. The names go into E("name").',
      input: { type: 'object', additionalProperties: false, required: ['asks'], properties: { asks: { type: 'array', minItems: 1, maxItems: 40, items: { type: 'string' } } } },
      run: async i => ({ text: (Array.isArray(i.asks) ? i.asks : []).slice(0, 40).map(a => `${String(a)}: ${searchIcons(String(a), 8).map(x => x.name).join(', ') || 'nothing'}`).join('\n') }),
    },
    seeTool(root, real),
    {
      ...more,
      run: async (i, signal) => {
        const r = await more.run(i, signal)
        saveReals(root, readReals(real).reals)
        return r
      },
    },
  ]
  return all.filter(t => (t.name !== 'find_icons' || !paper) && (t.name !== 'read_act' || book.repair))
}
