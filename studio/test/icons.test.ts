import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { KIT_DIR } from '../src/config.ts'
import { ffmpeg, run } from '../src/exec.ts'
import { getIcon, searchIcons } from '../src/pipeline/stage/icons.ts'

const home = mkdtempSync(join(tmpdir(), 'yap-icons-'))
process.env.YAPPERBOARD_HOME = home
const real = globalThis.fetch
after(() => {
  globalThis.fetch = real
  rmSync(home, { recursive: true, force: true })
})

const dir = join(KIT_DIR, 'stage', 'icons')
const list = JSON.parse(readFileSync(join(KIT_DIR, 'stage', 'icons.json'), 'utf8')) as { commit: string; icons: { name: string; path: string }[] }
const inKit = readdirSync(dir).filter(f => f.endsWith('.png')).map(f => f.slice(0, -4))
const first = (ask: string, n = 1) => searchIcons(ask, n).map(i => i.name)
/** Every dot of the picture: red, green, blue and how solid it is, one byte each. */
const dots = async (file: string): Promise<Buffer> => {
  const raw = join(home, 'dots.raw')
  await ffmpeg(['-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', raw])
  return readFileSync(raw)
}
const size = async (file: string) => (await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height,pix_fmt', '-of', 'csv=p=0', file])).stdout.trim()

test('the kit holds a good share of the icons, their licence, and stays small', () => {
  const names = new Set(list.icons.map(i => i.name))
  assert.ok(names.size > 1500 && names.size === list.icons.length)
  assert.deepEqual(inKit.filter(n => !names.has(n)), [])
  assert.ok(inKit.length >= 110, `${inKit.length} icons`)
  assert.ok(inKit.reduce((t, n) => t + statSync(join(dir, `${n}.png`)).size, 0) < 8_000_000)
  assert.match(readFileSync(join(dir, 'LICENSE'), 'utf8'), /MIT License[\s\S]*Microsoft Corporation/)
  assert.match(list.commit, /^[0-9a-f]{40}$/)
  for (const i of list.icons) assert.match(i.path, /^assets\/[^/]+\/(Medium\/|Default\/)?3D\/[^/]+\.png$/, i.name)
})

test('people get what they mean, not only what Microsoft calls it', () => {
  const wants: Record<string, string> = {
    'moving van': 'delivery-truck', car: 'automobile', cars: 'automobile', star: 'star', 'a photographer': 'camera', website: 'laptop', email: 'envelope', 'google search': 'magnifying-glass-tilted-left',
    boxes: 'package', cookies: 'cookie', phone: 'mobile-phone', bride: 'woman-with-veil', groom: 'man-in-tuxedo', customers: 'busts-in-silhouette', 'woman baker': 'woman-cook', winner: 'trophy', rain: 'cloud-with-rain',
    sad: 'loudly-crying-face', growth: 'chart-increasing', invoice: 'receipt', 'thumbs up': 'thumbs-up', 'red heart': 'red-heart', dentist: 'woman-health-worker', wine: 'wine-glass', password: 'key', ai: 'robot',
    // Typed wrong, or as one word
    calender: 'calendar', lightbulb: 'light-bulb', teddybear: 'teddy-bear',
  }
  for (const [ask, name] of Object.entries(wants)) assert.equal(first(ask)[0], name, ask)
  const wedding = first('wedding', 6)
  for (const n of ['wedding', 'ring', 'woman-with-veil', 'man-in-tuxedo', 'bouquet']) assert.ok(wedding.includes(n), n)
  assert.ok(first('a delivery truck arriving at a house with moving boxes', 5).includes('house'))
  assert.equal(searchIcons('money', 3).length, 3)
  for (const ask of ['', '  ', 'zxqv', '결혼식']) assert.deepEqual(searchIcons(ask), [], ask)
  assert.deepEqual(Object.keys(searchIcons('car')[0]!).sort(), ['name', 'path', 'words'])
})

test('an icon of the kit lands in the video folder without the internet, large and with a clean edge', async () => {
  globalThis.fetch = () => assert.fail('nothing may be fetched')
  const root = mkdtempSync(join(home, 'video-'))
  assert.equal(await getIcon('delivery-truck', root), 'assets/icons/delivery-truck.png')
  const file = join(root, 'assets/icons/delivery-truck.png')
  assert.equal(await size(file), '768,768,rgba')
  // Several scenes ask for the same one at once. Names are taken as people write them.
  const same = await Promise.all(['Red heart', 'red-heart', 'red_heart.png', ' red-heart '].map(n => getIcon(n, root)))
  assert.deepEqual(new Set(same), new Set(['assets/icons/red-heart.png']))
  assert.deepEqual(readdirSync(join(root, 'assets/icons')).sort(), ['delivery-truck.png', 'red-heart.png'])
  // The heart is red up to its last half clear dot: nothing dark was mixed into the edge.
  const heart = await dots(join(root, 'assets/icons/red-heart.png'))
  assert.equal(heart.length, 768 * 768 * 4)
  assert.equal(heart[3], 0)
  let edge = 0
  for (let i = 0; i < heart.length; i += 4) {
    if (heart[i + 3]! < 40 || heart[i + 3]! > 215) continue
    edge++
    assert.ok(heart[i]! > 140 && heart[i]! > heart[i + 1]! + 40, `${heart.subarray(i, i + 4).join(' ')} at ${i / 4}`)
  }
  assert.ok(edge > 500, `${edge} dots on the edge`)
})

test('any other icon is fetched once, from the version our list was made of', async () => {
  const asked: string[] = []
  globalThis.fetch = (async (url: string) => {
    asked.push(url)
    return new Response(readFileSync(join(dir, 'cookie.png')))
  }) as typeof fetch
  const [a, b] = [mkdtempSync(join(home, 'video-')), mkdtempSync(join(home, 'video-'))]
  assert.ok(!inKit.includes('fortune-cookie'))
  assert.equal(await getIcon('fortune-cookie', a), 'assets/icons/fortune-cookie.png')
  assert.equal(await getIcon('fortune-cookie', b), 'assets/icons/fortune-cookie.png')
  assert.deepEqual(asked, [`https://raw.githubusercontent.com/microsoft/fluentui-emoji/${list.commit}/assets/Fortune%20cookie/3D/fortune_cookie_3d.png`])
  assert.equal(await size(join(b, 'assets/icons/fortune-cookie.png')), '768,768,rgba')
  assert.deepEqual(readdirSync(join(home, 'icons')), ['fortune-cookie.png'])
})

test('what goes wrong is said in a way that helps', async () => {
  const root = mkdtempSync(join(home, 'video-'))
  await assert.rejects(getIcon('moving-van', root), /no icon called "moving-van".*delivery-truck/)
  await assert.rejects(getIcon('../../secret', root), /no icon called/)
  let tries = 0
  globalThis.fetch = (async () => (tries++, new Response('gone', { status: 404 }))) as typeof fetch
  await assert.rejects(getIcon('woman-astronaut', root), /"woman-astronaut" could not be fetched: GitHub answered 404.*already here: /)
  assert.equal(tries, 2)
  assert.ok(!readdirSync(join(home, 'icons')).some(f => f.startsWith('woman-astronaut')))
  await assert.rejects(getIcon('star', root, AbortSignal.abort()))
  assert.ok(!existsSync(join(root, 'assets/icons/star.png')))
})
