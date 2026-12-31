// What is happening this very second, in words for the person who waits. Claude writes its answers piece by piece, and what stands in the piece
// that is there already says what it is busy with.

/** What a call of a tool, or a form, holds so far. `name` is empty while it only thinks. */
export type Live = (name: string, json: string) => void

/** The last text under this name, also when it isn't finished. */
export function lastText(json: string, key: string): string {
  const all = [...json.matchAll(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`, 'g'))]
  const raw = all.at(-1)?.[1] ?? ''
  try {
    return JSON.parse(`"${raw}"`) as string
  } catch {
    return raw.replace(/\\.?/g, ' ')
  }
}

/** Fits the two or three lines there are for it, and ends at a word. */
export function short(text: string, most = 90): string {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length <= most ? t : `${t.slice(0, most).replace(/\s+\S*$/, '').replace(/[,;:.\s]+$/, '')} …`
}

/** Says it, and while nothing new comes, how long it has been at it, so that nobody has to wonder whether it stopped. */
export function speaker(say: (text: string) => void): { is: (text: string) => void; end: () => void } {
  let now = ''
  let since = Date.now()
  const tell = () => {
    const s = Math.round((Date.now() - since) / 1000)
    say(s < 10 ? now : `${now} (${s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`})`)
  }
  const clock = setInterval(() => now && Date.now() - since >= 10_000 && tell(), 5000)
  clock.unref()
  return {
    is: text => {
      if (!text || text === now) return
      now = text
      since = Date.now()
      tell()
    },
    end: () => clearInterval(clock),
  }
}
