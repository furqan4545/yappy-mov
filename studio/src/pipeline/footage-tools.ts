// What Claude can do while it chooses clips: look at the numbered stills, and ask for one more search.
// Claude Code gets these through footage-mcp.ts, the cloud studio calls them directly.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { match, ownLibrary, safeSearch, searchCommons, slowSite, type Clip } from './footage-find.ts'
import { asImage, pool, sheets, still } from './footage-look.ts'
import type { Tool } from './tools.ts'

export interface Numbered {
  n: number
  clip: Clip
  /** The scene it was found for. */
  scene?: string
}

/** Everything the tools need, saved as a file so the MCP server can read it too. */
export interface FootageBook {
  /** The folder of this choice: sheets, and clips.json with every numbered clip. */
  dir: string
  /** The video's folder, for the person's own files. */
  own: string
  sheets: string[]
  /** Only looking: nothing is searched for on the internet. */
  only?: 'see'
}

const listFile = (book: FootageBook) => join(book.dir, 'clips.json')
export const readList = (book: FootageBook): Numbered[] => (existsSync(listFile(book)) ? (JSON.parse(readFileSync(listFile(book), 'utf8')) as Numbered[]) : [])
export const saveList = (book: FootageBook, list: Numbered[]) => writeFileSync(listFile(book), JSON.stringify(list, null, 1))

/** One line about a clip, next to its number. */
export const describe = ({ n, clip }: Numbered): string =>
  `${n}. ${clip.own ? "the person's own " : ''}${clip.kind === 'video' ? `video, ${Math.round(clip.dur)} s` : 'photo'}${slowSite(clip) ? ', slow website' : ''}: ${(clip.own ? clip.seen ?? '' : clip.seen || clip.title).slice(0, 100)}`

const MOST_SEARCHES = 5

export function footageTools(book: FootageBook): Tool[] {
  let asked = 0
  const all: Tool[] = [
    {
      name: 'see_clips',
      description: 'Shows every clip and photo we found, as numbered stills. Look at them before you choose.',
      input: { type: 'object', additionalProperties: false, properties: {} },
      run: async () => ({ text: readList(book).map(describe).join('\n'), images: book.sheets.map(asImage) }),
    },
    {
      name: 'find_more',
      description: `Looks for other clips and shows them with new numbers. You can do this once, with up to ${MOST_SEARCHES} searches, only for scenes where nothing you saw is good enough. Each search is one to three plain English words for things a camera can see, like "rain windshield" or "hands close up". Never names of people.`,
      input: { type: 'object', additionalProperties: false, required: ['searches'], properties: { searches: { type: 'array', minItems: 1, maxItems: MOST_SEARCHES, items: { type: 'string' } } } },
      run: async (i, signal) => {
        if (asked++) return { text: 'You already searched once. Choose from what you have seen.', failed: true }
        const searches = (Array.isArray(i.searches) ? i.searches : []).map(q => safeSearch(String(q))).filter(Boolean).slice(0, MOST_SEARCHES)
        const list = readList(book)
        const known = new Set(list.map(x => x.clip.id))
        const live = await searchCommons('video', searches, signal)
        const found: Clip[] = []
        for (const q of searches) {
          for (const from of [ownLibrary(), live]) {
            for (const kind of ['video', 'image'] as const) {
              const hits = match(from.filter(c => c.kind === kind && !known.has(c.id)), [q], '', kind === 'video' ? 3 : 2)
              for (const { clip } of hits) {
                known.add(clip.id)
                found.push(clip)
              }
            }
          }
        }
        const stills = await pool(found.slice(0, 24), 12, c => still(c, book.own, signal))
        let n = Math.max(0, ...list.map(x => x.n))
        const more = found.slice(0, 24).flatMap((clip, k) => (stills[k] ? [{ n: ++n, clip, file: stills[k] }] : []))
        if (!more.length) return { text: 'Nothing new was found. Choose from what you have seen, or say none.' }
        saveList(book, [...list, ...more.map(({ n, clip }) => ({ n, clip }))])
        const files = await sheets(more, k => join(book.dir, `more-${k + 1}.jpg`), signal)
        return { text: more.map(describe).join('\n'), images: files.map(asImage) }
      },
    },
  ]
  return book.only ? all.slice(0, 1) : all
}
