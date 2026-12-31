// Looks through this Mac for files that somebody has already, so that nothing is downloaded twice. Told apart by their exact size first, which
// for files this big is as good as a name, and by their checksum before one is used (voice-models.ts does that). It opens nothing.
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { homeDir } from './config.ts'
import { run } from './exec.ts'

/** Where macOS would ask for a permission in the middle of it, or where nobody keeps such a file. */
const NOT_IN_HOME = ['.Trash', 'Pictures', 'Library/Containers', 'Library/Group Containers', 'Library/Mobile Documents', 'Library/CloudStorage']
/** macOS asks once for each of these. So they come last, and nobody has to wait for the answer. */
const ASKED_FOR = ['Downloads', 'Documents', 'Desktop']
/** Tests have no other places. */
export const outside = { places: ['/Applications', '/opt', '/usr/local', '/Users/Shared'] }

async function look(places: string[], sizes: number[], found: (path: string) => void, leave: string[]): Promise<void> {
  const here = places.filter(p => existsSync(p))
  if (!here.length || !sizes.length) return
  const either = (xs: string[][]) => xs.flatMap((x, k) => (k ? ['-o', ...x] : x))
  let rest = ''
  await run('/usr/bin/nice', ['-n', '10', '/usr/bin/find', ...here, '-xdev',
    '(', ...either([...leave.map(p => ['-path', p]), ['-name', 'node_modules'], ['-name', '.git'], ['-name', '*.photoslibrary']]), ')', '-prune',
    '-o', '-type', 'f', '(', ...either(sizes.map(n => ['-size', `${n}c`])), ')', '-print'], {
    // Folders that can't be read are none of our business.
    allowFail: true, timeoutMs: 180_000, sameGroup: true,
    onOutput: text => {
      const lines = (rest + text).split('\n')
      rest = lines.pop()!
      for (const l of lines) if (l.startsWith('/')) found(l)
    },
  }).catch((err: Error) => console.error(`This Mac couldn't be searched: ${err.message}`))
}

/** Calls `found` for every file that is exactly as big as one of `sizes`. `open`: everywhere that needs no permission. `guarded`: the folders that
 *  macOS asks for. */
export async function findBySize(sizes: number[], found: (path: string) => void, where: 'open' | 'guarded'): Promise<void> {
  const home = homedir()
  // Our own files aren't another copy.
  const leave = [homeDir(), ...NOT_IN_HOME.map(p => join(home, p))]
  const first = ['.cache', 'Library']
  let others: string[] = []
  try {
    others = readdirSync(home, { withFileTypes: true }).filter(d => d.isDirectory() && ![...first, ...ASKED_FOR].includes(d.name)).map(d => join(home, d.name))
  } catch {}
  const places = where === 'guarded' ? ASKED_FOR.map(p => [join(home, p)]) : [[join(home, '.cache')], [join(home, 'Library')], others, outside.places]
  await Promise.all(places.map(p => look(p, sizes, found, leave)))
}
