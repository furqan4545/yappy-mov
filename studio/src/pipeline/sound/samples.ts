// Sound as plain numbers: reading, writing, and what the mixer does with whole layers. Worked out here and not in ffmpeg, so that forty
// sounds cost no more than one, and every sound lies exactly where it belongs.
import { readFileSync, writeFileSync } from 'node:fs'
import { HOP, quantile } from '../audio.ts'

/** Numbers from -1 to 1, left and right by turns, 48,000 pairs a second. */
export type Stereo = Float32Array

export const RATE = 48_000
export const db = (x: number) => 10 ** (x / 20)

/** Reads a stereo WAV at 48 kHz: whole numbers of 16 or 24 bits, or floats. */
export function readStereo(file: string): Stereo {
  const buf = readFileSync(file)
  let bits = 16
  let at = 12
  while (at + 8 <= buf.length) {
    const id = buf.toString('latin1', at, at + 4)
    const size = buf.readUInt32LE(at + 4)
    const from = at + 8
    if (id === 'fmt ') {
      bits = buf.readUInt16LE(from + 14)
      if (buf.readUInt16LE(from + 2) !== 2 || buf.readUInt32LE(from + 4) !== RATE) throw new Error(`${file} is not stereo at 48 kHz.`)
    }
    if (id === 'data') {
      const bytes = bits / 8
      const n = Math.floor((Math.min(buf.length, from + size) - from) / bytes / 2) * 2
      if (bits === 32) return new Float32Array(buf.buffer.slice(buf.byteOffset + from, buf.byteOffset + from + n * 4) as ArrayBuffer)
      const out = new Float32Array(n)
      for (let i = 0; i < n; i++) out[i] = buf.readIntLE(from + i * bytes, bytes) / 2 ** (bits - 1)
      return out
    }
    at = from + size + (size % 2)
  }
  throw new Error(`${file} has no sound in it.`)
}

/** Writes floats, so nothing is lost or cut off before the last step. */
export function writeStereo(file: string, x: Stereo): void {
  const head = Buffer.alloc(44)
  head.write('RIFF', 0, 'latin1')
  head.writeUInt32LE(36 + x.byteLength, 4)
  head.write('WAVEfmt ', 8, 'latin1')
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(3, 20)
  head.writeUInt16LE(2, 22)
  head.writeUInt32LE(RATE, 24)
  head.writeUInt32LE(RATE * 8, 28)
  head.writeUInt16LE(8, 32)
  head.writeUInt16LE(32, 34)
  head.write('data', 36, 'latin1')
  head.writeUInt32LE(x.byteLength, 40)
  writeFileSync(file, Buffer.concat([head, Buffer.from(x.buffer, x.byteOffset, x.byteLength)]))
}

/** Loudness every 10 ms, as a plain number, not in dB. */
export function levels(x: Stereo): Float32Array {
  const hop = Math.round(RATE * HOP) * 2
  const out = new Float32Array(Math.floor(x.length / hop))
  for (let k = 0; k < out.length; k++) {
    let sum = 0
    for (let i = k * hop; i < (k + 1) * hop; i++) sum += x[i]! * x[i]!
    out[k] = Math.sqrt(sum / hop)
  }
  return out
}

/** Every value becomes the average of what is around it. */
export function smooth(x: Float32Array, width: number): Float32Array {
  const out = new Float32Array(x.length)
  const half = width >> 1
  let sum = 0
  for (let i = 0; i < Math.min(half, x.length); i++) sum += x[i]!
  for (let i = 0; i < x.length; i++) {
    if (i + half < x.length) sum += x[i + half]!
    if (i - half - 1 >= 0) sum -= x[i - half - 1]!
    // Adding and taking away leaves a tiny rest, and that may be below nothing.
    out[i] = Math.max(0, sum) / (2 * half + 1)
  }
  return out
}

/**
 * Music that is too short goes round. Most pieces end with a last chord that dies away, so it goes on from before that, over into
 * its own beginning, at the moment where the beats of both fall together: no gap, no click and nobody counts a bar too many.
 * `bar` is the length of a bar in seconds, where it is known.
 */
export function goRound(track: Stereo, frames: number, bar = 0): Stereo {
  if (track.length >= frames * 2) return track.subarray(0, frames * 2)
  const loud = levels(track)
  const usual = quantile(loud, 0.5)
  const slow = smooth(loud, 200)
  const first = Math.max(0, loud.findIndex(v => v > usual * 0.3))
  const last = slow.findLastIndex(v => v > usual * 0.6)
  if (usual < 1e-5 || last - first < 200) throw new Error('That music is too short.')
  // How much louder it gets from one moment to the next: that is where the beats are.
  const beats = loud.map((v, k) => (k ? Math.max(0, Math.log((v + usual / 50) / (loud[k - 1]! + usual / 50))) : 0))
  const compare = Math.min(800, (last - first) >> 2)
  const search = Math.min(1200, (last - first) >> 1)
  const bars = Math.floor((last - compare - first) / (bar / HOP))
  const spots = Array.from({ length: bar ? Math.ceil((search * HOP) / bar) : search }, (_, k) => (bar ? first + Math.round(((bars - k) * bar) / HOP) : last - compare - k))
  let end = spots[0]!
  let best = -1
  for (const from of spots) {
    let same = 0
    let all = 1e-9
    for (let i = 0; i < compare; i++) {
      same += beats[from + i]! * beats[first + i]!
      all += beats[from + i]! ** 2
    }
    // Not in a quiet passage: there the new beginning would sound like a mistake.
    const fits = (same / Math.sqrt(all)) * Math.min(1, slow[from]! / usual)
    if (fits > best) {
      best = fits
      end = from
    }
  }
  const hop = Math.round(RATE * HOP)
  const over = Math.min(compare, 80) * hop
  const out = new Float32Array(frames * 2)
  for (let at = 0, from = 0; at < frames; at += end * hop - from, from = first * hop) {
    const lap = end * hop - from
    for (let i = 0; i < lap + over && at + i < frames; i++) {
      const gain = (at && i < over ? Math.sin((i / over) * (Math.PI / 2)) : 1) * (i >= lap ? Math.cos(((i - lap) / over) * (Math.PI / 2)) : 1)
      out[(at + i) * 2]! += track[(from + i) * 2]! * gain
      out[(at + i) * 2 + 1]! += track[(from + i) * 2 + 1]! * gain
    }
  }
  return out
}

export const scale = (x: Stereo, gain: number): Stereo => {
  for (let i = 0; i < x.length; i++) x[i]! *= gain
  return x
}

/** Changes the volume along the way. `gain` has one number for every 10 ms. */
export function ride(x: Stereo, gain: ArrayLike<number>): Stereo {
  const hop = Math.round(RATE * HOP)
  const last = gain.length - 1
  for (let i = 0; i < x.length / 2; i++) {
    const k = Math.min(last, Math.floor(i / hop))
    const g = gain[k]! + (gain[Math.min(last, k + 1)]! - gain[k]!) * ((i % hop) / hop)
    x[i * 2]! *= g
    x[i * 2 + 1]! *= g
  }
  return x
}

/** How strong the part of a sound is that makes words understood, 1 to 4 kHz, every 10 ms, over a tenth of a second: about a syllable. */
export function clearness(x: Stereo): Float32Array {
  // Two plain filters, one after the other: away with what is below 1 kHz, and with what is above 4 kHz.
  const steps = ([[1000, true], [4000, false]] as const).map(([hz, high]) => {
    const w = (2 * Math.PI * hz) / RATE
    const [cos, q] = [Math.cos(w), Math.sin(w) / Math.SQRT2]
    const side = high ? (1 + cos) / 2 : (1 - cos) / 2
    return [side / (1 + q), ((high ? -2 : 2) * side) / (1 + q), (-2 * cos) / (1 + q), (1 - q) / (1 + q)] as const
  })
  const out = new Float32Array(x.length)
  for (const side of [0, 1]) {
    for (const [n, [b0, b1, a1, a2]] of steps.entries()) {
      const from = n ? out : x
      let [x1, x2, y1, y2] = [0, 0, 0, 0]
      for (let i = side; i < x.length; i += 2) {
        const now = from[i]!
        const y = b0 * now + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2
        ;[x2, x1, y2, y1] = [x1, now, y1, y]
        out[i] = y
      }
    }
  }
  return smooth(levels(out).map(v => v * v), 10).map(Math.sqrt)
}
