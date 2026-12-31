// The real server with a stand-in for the slow part: it plays through every step in about 40 seconds and hands back
// a video that already exists. For working on the app without waiting, and without using Claude.
//   node dev/pretend.ts <finished.mp4> [seconds] [fail] [cloud]
// With "cloud" it is the paid studio, with test accounts and RevenueCat's Test Store (see docs/cloud.md).
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pairingInfo } from '../src/addresses.ts'
import { getPort, isCloud, loadToken, setCloud } from '../src/config.ts'
import { ffmpeg, probe } from '../src/exec.ts'
import type { MakeInput, Made } from '../src/pipeline/index.ts'
import { Runner, STEP_AT } from '../src/runner.ts'
import { makeCloud } from '../src/cloud/index.ts'
import { bill, makeServer } from '../src/server.ts'
import { Store } from '../src/store.ts'

const sample = resolve(process.argv[2] ?? '')
const total = Number(process.argv[3] ?? 40)
const fails = process.argv.includes('fail')
setCloud(process.argv.includes('cloud'))
const wait = (s: number, signal: AbortSignal) => new Promise<void>((ok, no) => {
  const t = setTimeout(ok, s * 1000)
  signal.addEventListener('abort', () => (clearTimeout(t), no(new Error('Cancelled'))), { once: true })
})

async function pretend(o: MakeInput): Promise<Made> {
  const t = total / 40
  const p = await probe(sample)
  mkdirSync(o.stillsDir, { recursive: true })
  await wait(2 * t, o.signal)
  o.update({ step: 'choosing', percent: STEP_AT.choosing, message: 'Picking the best parts' })
  await wait(3 * t, o.signal)
  const scenes = Array.from({ length: 8 }, (_, k) => ({ id: `scene${k + 1}`, words: '', ready: false, still: undefined as string | undefined }))
  o.update({ step: 'gathering', percent: STEP_AT.gathering, message: 'Setting the scene', title: 'Just Walk In', mood: 'hopeful', moodWhy: 'Your voice sank on “what’s the point”, then lifted the moment you went in anyway.', style: 'sketch', words: 'I just left the gym and, honestly, I almost didn’t go today. I was sitting in the car for twenty minutes, just sitting there. What’s the point, you know? Nobody even notices if I don’t show up. But then I went in anyway. I did one set, just one set, and then one more. And walking out just now, it’s raining, and I feel lighter. You don’t have to feel like it. You just have to walk in.', scenes: scenes.map(s => ({ ...s })), secondsLeft: Math.round(30 * t) })
  if (fails) {
    await wait(3 * t, o.signal)
    throw new Error('pretend trouble')
  }
  for (const [k, s] of scenes.entries()) {
    await wait(2.4 * t, o.signal)
    await ffmpeg(['-ss', ((p.duration * (k + 0.5)) / 8).toFixed(2), '-i', sample, '-frames:v', '1', '-vf', 'scale=270:-2', join(o.stillsDir, `${s.id}.jpg`)])
    s.ready = true
    s.still = `/v1/videos/${o.video.id}/stills/${s.id}?v=1`
    o.update({ step: 'building', percent: STEP_AT.building + ((STEP_AT.mixing - STEP_AT.building) * (k + 1)) / 8, message: `Drawing scene ${Math.min(8, k + 2)} of 8`, scenes: scenes.map(x => ({ ...x })), secondsLeft: Math.round((26 - k * 2.4) * t) })
  }
  o.update({ step: 'mixing', percent: STEP_AT.mixing, message: 'Choosing the music' })
  await wait(3 * t, o.signal)
  for (let k = 1; k <= 6; k++) {
    o.update({ step: 'checking', percent: STEP_AT.checking + 2 * k, message: 'Putting it all together' })
    await wait(1 * t, o.signal)
  }
  const file = join(o.dir, 'final.mp4')
  copyFileSync(sample, file)
  const poster = join(o.dir, 'poster.jpg')
  await ffmpeg(['-ss', '4', '-i', sample, '-frames:v', '1', '-vf', 'scale=720:-2', poster])
  writeFileSync(join(o.dir, 'pretend.txt'), 'made by dev/pretend.ts')
  return { file, poster, costUsd: 0, took: total * 1000, result: { seconds: p.duration, bytes: 1, width: p.width, height: p.height, credits: [] } }
}

const store = new Store()
const cloud = isCloud() ? await makeCloud({ forgetUser: user => store.list(user).forEach(v => store.remove(v.id)) }) : undefined
const runner = new Runner(store, {
  parallel: 1,
  forget: false,
  make: pretend,
  onFail: v => {
    if (cloud && v.owner && v.charged) {
      cloud.refund(v.owner, bill(v))
      store.update(v.id, { charged: false })
    }
  },
})
const port = getPort()
const token = cloud ? '' : loadToken()
makeServer({ store, runner, token, cloud }).listen(port, '0.0.0.0', async () => {
  runner.resume()
  console.log(`Pretend ${cloud ? 'cloud ' : ''}studio on ${port}`)
  if (!cloud) console.log((await pairingInfo({ token, port })).qr)
})
