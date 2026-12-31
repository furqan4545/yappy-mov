// Makes the app's own copy of the music library smaller: node pack-library.mjs <library.json>. Part of mac/build.sh, not of the app.
// What the listening model heard in each piece are 512 numbers for every ten seconds, 3.4 MB in all. In 96 numbers (shorter.i8, made by
// calibrate.py) it is 0.7 MB, and the same music is chosen. music.py reads both.
import { readFileSync, writeFileSync } from 'node:fs'

const [, , file] = process.argv
const matrix = new Int8Array(readFileSync(new URL('shorter.i8', import.meta.url)))
const rows = Array.from({ length: matrix.length / 512 }, (_, k) => {
  const row = matrix.subarray(k * 512, k * 512 + 512)
  const long = Math.hypot(...row)
  return Float64Array.from(row, v => v / long)
})
const tracks = JSON.parse(readFileSync(file, 'utf8'))
for (const w of tracks.flatMap(t => t.windows)) {
  const heard = new Int8Array(Buffer.from(w.e, 'base64'))
  if (heard.length !== 512) throw new Error(`${file} is made smaller already`)
  const short = rows.map(row => row.reduce((sum, v, k) => sum + v * heard[k], 0))
  const most = Math.max(...short.map(Math.abs))
  w.e = Buffer.from(Int8Array.from(short, v => Math.round((v / most) * 127)).buffer).toString('base64')
}
writeFileSync(file, `[\n${tracks.map(t => JSON.stringify(t)).join(',\n')}\n]\n`)
