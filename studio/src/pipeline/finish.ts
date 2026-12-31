// Step 6: draw every frame, put the sound under it, and check the file before anyone sees it.
import { copyFileSync, existsSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ffmpeg, probe, run } from '../exec.ts'
import { FINAL_LUFS, loudness } from './mix.ts'
import { hyperframes } from './tools.ts'

/** Every video plays this much faster than it was spoken and directed. The voice keeps its pitch. */
export const SPEED = Math.min(2, Math.max(0.5, Number(process.env.YAPPERBOARD_SPEED) || 1.15))

/** The same voice, faster and not higher. */
export async function fasterVoice(voice: string, out: string, signal?: AbortSignal): Promise<void> {
  await ffmpeg(['-i', voice, '-af', `atempo=${SPEED}`, '-ar', '48000', out], { signal })
}

/** `seconds` is the length as it was directed. The sound that comes with it is SPEED times shorter already. `ready`: when the sound is there, if
 *  it is still being made while the pictures are drawn. `hands`: how many draw at the same time, when the renderer shouldn't decide that itself. */
export async function renderVideo(input: { root: string; sound: string; seconds: number; out: string; signal?: AbortSignal; ready?: Promise<unknown>; hands?: number; onProgress?: (share: number) => void }): Promise<void> {
  const silent = `${input.out}.silent.mp4`
  let tail = ''
  await hyperframes(['render', input.root, '-o', silent, '--fps', `3000/${Math.round(SPEED * 100)}`, '--crf', '18', '--max-bitrate', '9M', '--refuse-outside-files', '--sdr', ...(input.hands ? ['--workers', String(input.hands)] : [])], {
    signal: input.signal,
    timeoutMs: Math.max(300_000, input.seconds * 15_000),
    onOutput: text => {
      tail = (tail + text).slice(-4000)
      const hits = [...tail.matchAll(/"pct":\s*(\d+)/g)]
      const last = hits[hits.length - 1]
      if (last) input.onProgress?.(Number(last[1]) / 100)
    },
  })
  await input.ready
  const sound = await packSound(input.sound, input.signal)
  // Fewer pictures are drawn, further apart, and then played at 30 a second: faster, and as smooth as before.
  await ffmpeg(['-itsscale', String(100 / Math.round(SPEED * 100)), '-i', silent, '-i', sound, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-shortest', '-movflags', '+faststart', '-metadata', 'comment=Made with Yappy.mov', input.out], { signal: input.signal })
  rmSync(silent, { force: true })
  rmSync(sound, { force: true })
}

/** As loud as a video may get at its loudest spot, in dB. Above that some phones crackle. */
const LOUDEST = -0.3

/**
 * The sound as it goes into the video. Packing it can push a sharp little sound a good bit over the loudness it was mixed at, and
 * nobody can say beforehand where. So it is measured afterwards, and packed again a touch quieter when it went too far.
 */
export async function packSound(file: string, signal?: AbortSignal): Promise<string> {
  const out = `${file}.m4a`
  for (const down of [0, 1.5, 3]) {
    await ffmpeg(['-i', file, '-af', `volume=-${down}dB`, '-c:a', 'aac', '-b:a', '192k', out], { signal })
    if ((await loudness(out, signal)).peak <= LOUDEST - 0.3) break
  }
  return out
}

export interface Checked {
  seconds: number
  bytes: number
  width: number
  height: number
}

/** The last gate. A video that fails here is never sent to the phone. */
export async function checkVideo(file: string, wanted: number, signal?: AbortSignal): Promise<Checked> {
  const p = await probe(file)
  const wrong: string[] = []
  if (p.width !== 1080 || p.height !== 1920) wrong.push(`the picture is ${p.width}x${p.height}`)
  if (!p.hasAudio) wrong.push('there is no sound')
  if (Math.abs(p.duration - wanted) > 0.6) wrong.push(`it is ${p.duration.toFixed(1)} s long and should be ${wanted.toFixed(1)} s`)
  const sound = await loudness(file, signal)
  if (Math.abs(sound.lufs - FINAL_LUFS) > 3) wrong.push(`the sound is at ${sound.lufs} LUFS`)
  if (sound.peak > LOUDEST) wrong.push('the sound is too loud and would crackle')
  // A picture that stays black, or stays frozen for a long time, means a scene didn't draw.
  const look = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-an', '-vf', 'scale=270:-2,blackdetect=d=1.2:pix_th=0.03:pic_th=0.995,freezedetect=n=-68dB:d=9', '-f', 'null', '-'], { timeoutMs: 180_000, signal })
  if (/black_start/.test(look.stderr)) wrong.push('part of the picture is black')
  if (/freeze_start/.test(look.stderr)) wrong.push('the picture stands still for a long time')
  if (wrong.length) throw new Error(`The finished video didn't pass the check: ${wrong.join(', ')}.`)
  return { seconds: p.duration, bytes: statSync(file).size, width: p.width, height: p.height }
}

/** The cover: the sharpest of a few moments. A picture in the middle of a fast camera move is all blur, and a small JPEG. */
export async function poster(file: string, moments: number[], out: string): Promise<void> {
  const tries = await Promise.all(moments.map(async (at, k) => {
    const one = `${out}.${k}.jpg`
    await ffmpeg(['-ss', at.toFixed(2), '-i', file, '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '3', one])
    return { one, bytes: existsSync(one) ? statSync(one).size : 0 }
  }))
  const best = tries.reduce((a, b) => (b.bytes > a.bytes * 1.08 ? b : a))
  copyFileSync(best.one, out)
  for (const t of tries) rmSync(t.one, { force: true })
}

export const soundFile = (dir: string): string => join(dir, 'sound.wav')
