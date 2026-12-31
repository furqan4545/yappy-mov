// Step 3: cut the voice. Joins the kept parts at the quietest spots, keeps the natural pauses,
// and works out when each word is said in the finished video.
import { writeFileSync } from 'node:fs'
import type { Word } from '../types.ts'
import type { Samples } from './audio.ts'

export interface CutWord extends Word {
  /** Number of the word in the recording. */
  src: number
}

export interface Cut {
  /** Pieces of the recording, in seconds. */
  pieces: { from: number; to: number; at: number }[]
  words: CutWord[]
  /** Length of the voice track, with the quiet start and end. */
  seconds: number
}

/** Silence before the first word and after the last one. */
export const LEAD = 0.25
export const TAIL = 1.3

export function planCut(words: Word[], keep: [number, number][], longestPause: number): Cut {
  const pieces: Cut['pieces'] = []
  const out: CutWord[] = []
  let at = LEAD
  keep.forEach(([a, b], k) => {
    for (let n = a; n <= b; n++) {
      const w = words[n]!
      const prev = words[n - 1]
      const next = words[n + 1]
      const opening = n === a
      if (opening) {
        // A breath before the first word, but never the end of a word that was cut.
        const from = Math.max(prev ? prev.end : 0, w.start - 0.08)
        pieces.push({ from, to: w.end, at })
      }
      const piece = pieces[pieces.length - 1]!
      out.push({ ...w, i: out.length, src: w.i, start: piece.at + (w.start - piece.from), end: piece.at + (w.end - piece.from) })
      if (n < b) {
        const gap = next!.start - w.end
        if (gap > longestPause) {
          // Shorten a long silence from its middle: both words keep their own air.
          piece.to = w.end + longestPause / 2
          at = piece.at + (piece.to - piece.from)
          pieces.push({ from: next!.start - longestPause / 2, to: next!.end, at })
        } else piece.to = next!.end
      } else {
        // The word rings out, up to the next word that was cut.
        const room = next ? Math.max(0, next.start - w.end) : 0.35
        const ends = /[.!?…。？！۔؟।॥]["'”’)」』]*$/.test(w.text)
        const isLast = k === keep.length - 1
        piece.to = w.end + Math.min(isLast ? 0.35 : ends ? 0.3 : 0.12, room)
        at = piece.at + (piece.to - piece.from) + (ends && !isLast ? Math.max(0, 0.22 - room) : 0)
      }
    }
  })
  return { pieces, words: out, seconds: (out[out.length - 1]?.end ?? 0) + TAIL }
}

/** Puts pieces of a recording where they belong, with a tiny fade on both sides of every join. */
export function joinPieces(voice: Samples, pieces: Cut['pieces'], seconds: number): Float32Array {
  const { rate, data } = voice
  const out = new Float32Array(Math.ceil(seconds * rate))
  const fade = Math.round(rate * 0.008)
  for (const p of pieces) {
    const a = Math.max(0, Math.round(p.from * rate))
    const b = Math.min(data.length, Math.round(p.to * rate))
    const at = Math.round(p.at * rate)
    for (let i = a; i < b; i++) {
      const j = at + i - a
      if (j < 0 || j >= out.length) continue
      const edge = Math.min(1, (i - a + 1) / fade, (b - i) / fade)
      out[j]! += data[i]! * edge
    }
  }
  return out
}

/** Writes the cut voice as a WAV. */
export const renderCut = (voice: Samples, cut: Cut, file: string): void => writeWav(file, { rate: voice.rate, data: joinPieces(voice, cut.pieces, cut.seconds) })

export function writeWav(file: string, s: Samples): void {
  const buf = Buffer.alloc(44 + s.data.length * 2)
  buf.write('RIFF', 0, 'latin1')
  buf.writeUInt32LE(36 + s.data.length * 2, 4)
  buf.write('WAVEfmt ', 8, 'latin1')
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(s.rate, 24)
  buf.writeUInt32LE(s.rate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36, 'latin1')
  buf.writeUInt32LE(s.data.length * 2, 40)
  for (let i = 0; i < s.data.length; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(s.data[i]! * 32767))), 44 + i * 2)
  writeFileSync(file, buf)
}
