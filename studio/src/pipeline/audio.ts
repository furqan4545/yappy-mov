// Small audio helpers that work on raw samples: loudness over time, pitch, and the quiet spots to cut at.
import { readFileSync } from 'node:fs'
import { ffmpeg } from '../exec.ts'

export interface Samples {
  rate: number
  data: Float32Array
}

/** Decodes any audio file to mono samples. */
export async function readSamples(file: string, tmpWav: string, rate = 16_000): Promise<Samples> {
  await ffmpeg(['-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-c:a', 'pcm_s16le', tmpWav])
  return readWav(tmpWav)
}

/** Reads a 16-bit PCM WAV. */
export function readWav(file: string): Samples {
  const buf = readFileSync(file)
  let rate = 16_000
  let at = 12
  while (at + 8 <= buf.length) {
    const id = buf.toString('latin1', at, at + 4)
    const size = buf.readUInt32LE(at + 4)
    if (id === 'fmt ') rate = buf.readUInt32LE(at + 12)
    if (id === 'data') {
      const end = Math.min(buf.length, at + 8 + size)
      const n = Math.floor((end - at - 8) / 2)
      const data = new Float32Array(n)
      for (let i = 0; i < n; i++) data[i] = buf.readInt16LE(at + 8 + i * 2) / 32768
      return { rate, data }
    }
    at += 8 + size + (size % 2)
  }
  throw new Error('That recording has no sound in it.')
}

export const HOP = 0.01

/** Loudness in dB every 10 ms (a 25 ms window). */
export function envelope(s: Samples): Float32Array {
  const hop = Math.round(s.rate * HOP)
  const win = Math.round(s.rate * 0.025)
  const n = Math.max(1, Math.floor(s.data.length / hop))
  const out = new Float32Array(n)
  for (let k = 0; k < n; k++) {
    let sum = 0
    const a = Math.max(0, k * hop - (win >> 1))
    const b = Math.min(s.data.length, a + win)
    for (let i = a; i < b; i++) sum += s.data[i]! * s.data[i]!
    out[k] = 10 * Math.log10(sum / Math.max(1, b - a) + 1e-10)
  }
  return out
}

const quantile = (values: ArrayLike<number>, q: number): number => {
  const v = Array.from(values).sort((a, b) => a - b)
  if (!v.length) return 0
  return v[Math.min(v.length - 1, Math.max(0, Math.round((v.length - 1) * q)))]!
}
export { quantile }

/** The quietest moment between two times: where a cut can't be heard. */
export function quietestSpot(env: Float32Array, from: number, to: number): number {
  const a = Math.max(0, Math.floor(from / HOP))
  const b = Math.min(env.length - 1, Math.ceil(to / HOP))
  if (b <= a) return from
  let best = a
  let bestLevel = Infinity
  for (let k = a; k <= b; k++) {
    // Average of 50 ms, with a small pull to the middle so ties don't land on the edge.
    let sum = 0
    let n = 0
    for (let j = Math.max(0, k - 2); j <= Math.min(env.length - 1, k + 2); j++) {
      sum += env[j]!
      n++
    }
    const middle = Math.abs(k - (a + b) / 2) / Math.max(1, b - a)
    const level = sum / n + middle * 2
    if (level < bestLevel) {
      bestLevel = level
      best = k
    }
  }
  return best * HOP
}

/** Pitch in Hz every 30 ms, 0 where there is no clear voice. Normalised autocorrelation, 65 to 420 Hz. */
export function pitch(s: Samples, env: Float32Array, voicedAbove: number): { step: number; hz: Float32Array } {
  // Work at 8 kHz: plenty for pitch and four times cheaper.
  const factor = Math.max(1, Math.round(s.rate / 8000))
  const rate = s.rate / factor
  const x = new Float32Array(Math.floor(s.data.length / factor))
  for (let i = 0; i < x.length; i++) {
    let sum = 0
    for (let j = 0; j < factor; j++) sum += s.data[i * factor + j]!
    x[i] = sum / factor
  }
  const step = 0.03
  const win = Math.round(rate * 0.045)
  const minLag = Math.floor(rate / 420)
  const maxLag = Math.ceil(rate / 65)
  const n = Math.floor(x.length / rate / step)
  const hz = new Float32Array(n)
  for (let k = 0; k < n; k++) {
    if ((env[Math.round((k * step) / HOP)] ?? -99) < voicedAbove) continue
    const at = Math.round(k * step * rate)
    if (at + win + maxLag >= x.length) break
    let e0 = 0
    for (let i = 0; i < win; i++) e0 += x[at + i]! ** 2
    if (e0 < 1e-6) continue
    let best = 0
    let bestLag = 0
    const scores = new Float32Array(maxLag + 1)
    for (let lag = minLag; lag <= maxLag; lag++) {
      let c = 0
      let e1 = 0
      for (let i = 0; i < win; i++) {
        c += x[at + i]! * x[at + i + lag]!
        e1 += x[at + i + lag]! ** 2
      }
      const r = c / Math.sqrt(e0 * e1 + 1e-12)
      scores[lag] = r
      if (r > best) {
        best = r
        bestLag = lag
      }
    }
    if (best < 0.55) continue
    // Prefer the shortest lag that is nearly as good, or half the pitch gets reported.
    for (let lag = minLag; lag < bestLag; lag++) {
      if (scores[lag]! > best * 0.9 && scores[lag]! >= (scores[lag - 1] ?? 0) && scores[lag]! >= (scores[lag + 1] ?? 0)) {
        bestLag = lag
        break
      }
    }
    hz[k] = rate / bestLag
  }
  return { step, hz }
}
