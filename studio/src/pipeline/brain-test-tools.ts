// What a model gets to work with when it is tested: a picture with a number in it, and words it can only know by asking.
import { randomInt } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import type { Tool, ToolImage } from './tools.ts'

export interface TestBook {
  number: string
  words: string[]
  /** Every call is written down here, one line each. */
  log: string
}

/** Every digit is one line, written like with a thick pen: points in a field four wide and six high. No 0, 1, 6 or 8, which are easily mixed up. */
const PEN: Record<string, number[]> = {
  2: [0, 1.4, 0.4, 0.5, 1.4, 0, 2.6, 0, 3.6, 0.5, 4, 1.5, 3.7, 2.5, 0, 6, 4, 6],
  3: [0.2, 0.9, 1, 0.1, 2.5, 0, 3.6, 0.6, 3.8, 1.6, 3.2, 2.6, 1.6, 2.9, 3.2, 3.2, 4, 4.3, 3.7, 5.4, 2.5, 6, 1, 5.9, 0, 5],
  4: [3, 6, 3, 0, 0, 4.2, 4, 4.2],
  5: [3.7, 0, 0.5, 0, 0.3, 2.7, 1.5, 2.3, 2.8, 2.4, 3.8, 3.2, 4, 4.2, 3.6, 5.3, 2.4, 6, 1, 5.9, 0, 5.1],
  7: [0, 0, 4, 0, 1.5, 6],
  9: [3.9, 2, 3.3, 3.3, 2, 3.8, 0.7, 3.3, 0.1, 2, 0.7, 0.6, 2, 0, 3.3, 0.6, 3.9, 2, 3.7, 4, 3, 5.3, 1.6, 6],
}
export const newNumber = (): string => Array.from({ length: 5 }, () => Object.keys(PEN)[randomInt(Object.keys(PEN).length)]).join('')

/** How far a point is from a line. */
function far(line: number[], x: number, y: number): number {
  let best = Infinity
  for (let k = 0; k + 3 < line.length; k += 2) {
    const [ax, ay, bx, by] = line.slice(k, k + 4) as [number, number, number, number]
    const along = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)))
    best = Math.min(best, Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay)))
  }
  return best
}

/** A number as a picture. Drawn here, so the test works before any of the big tools are on the computer. */
export function numberPicture(number: string): ToolImage {
  const one = 30
  const [w, h] = [(number.length * 6 + 2) * one, 10 * one]
  // Every row starts with a 0: "stored as it is".
  const rows = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = Math.min(number.length - 1, Math.max(0, Math.floor((x / one - 1) / 6)))
      const on = far(PEN[number[k]!] ?? [], x / one - 2 - k * 6, y / one - 2) < 0.42
      rows.set(on ? [255, 225, 74] : [21, 48, 224], y * (w * 3 + 1) + 1 + x * 3)
    }
  const size = (n: number) => Buffer.from([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])
  const part = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name), data])
    return Buffer.concat([size(data.length), body, size(crc32(body))])
  }
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', Buffer.concat([size(w), size(h), Buffer.from([8, 2, 0, 0, 0])])), part('IDAT', deflateSync(rows)), part('IEND', Buffer.alloc(0))])
  return { mime: 'image/png', base64: png.toString('base64') }
}

export function testTools(book: TestBook): Tool[] {
  const note = (line: string) => appendFileSync(book.log, `${line}\n`)
  return [
    {
      name: 'see_picture',
      description: 'Shows a picture with a number in it.',
      input: { type: 'object', additionalProperties: false, properties: {} },
      run: async () => {
        note('see_picture')
        return { text: 'This is the picture.', images: [numberPicture(book.number)] }
      },
    },
    {
      name: 'get_word',
      description: `Tells one of the ${book.words.length} words.`,
      input: { type: 'object', additionalProperties: false, required: ['n'], properties: { n: { type: 'integer', minimum: 1, maximum: book.words.length, description: 'Which one, counted from 1' } } },
      run: async i => {
        const word = book.words[Number(i.n) - 1]
        note(`get_word ${Number(i.n)}`)
        return word ? { text: `Word ${Number(i.n)} is "${word}".` } : { text: 'There is no such word.', failed: true }
      },
    },
  ]
}
