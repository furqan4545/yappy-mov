// Which music a film gets. The library here is a pretend one, and the internet too.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.YAPPERBOARD_HOME = mkdtempSync(join(tmpdir(), 'yap-music-'))
const { chooseMusic, fetchPiece, here, library, plainRank, rememberMusic } = await import('../src/pipeline/music.ts')
type LibraryTrack = ReturnType<typeof library>[number]

const track = (id: string, x: Partial<LibraryTrack> = {}): LibraryTrack => ({
  id, title: id.toUpperCase(), author: 'a', licence: 'CC0-1.0', evidence: 'https://example.org', credit: '', url: `https://archive.org/download/x/${id}.mp3`, sha256: '0'.repeat(64), bytes: 9, seconds: 120, bpm: 120,
  vocals: 0, says: 'slow warm piano', moods: { calm: 0.8 }, energy: Array(24).fill(0.3), windows: [], ...x,
})
const ask = { words: 'slow warm piano, a few strings', mood: 'calm' as const, energy: [0.3, 0.3, 0.3, 0.3], seconds: 20, film: 'Rain' }
const nothing = async () => []
/** Every piece of this library is on this computer. */
const own = ['calm-barque-sur-le-lac.m4a', 'calm-chill-out-theme.m4a', 'sad-patience-party.m4a', 'happy-sweet-sun.m4a']

test('without an ear: the mood counts first, then the words, then how the energy goes', () => {
  const all = [track('happy', { moods: { happy: 0.9 } }), track('drums', { says: 'fast drums' }), track('piano'), track('rises', { energy: [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.5, 0.9, 0.9, 0.9, 0.9], seconds: 60 })]
  assert.equal(plainRank(all, ask)[0]!.id, 'piano')
  // A film that rises gets the piece that does, from where it does.
  const r = plainRank(all, { ...ask, energy: [0.1, 0.1, 0.5, 0.9] })[0]!
  assert.deepEqual([r.id, r.from], ['rises', 25])
  // Times are those of the original: a good part that begins at 30 s is not looked for before.
  assert.equal(plainRank([track('late', { cut: 30, seconds: 60 })], ask)[0]!.from, 30)
  assert.deepEqual(plainRank(all, { ...ask, not: ['piano'] }).some(f => f.id === 'piano'), false)
})

test('the ear decides, the last films are avoided when something is nearly as good, and the same film gets the same piece', async () => {
  const all = own.map((file, k) => track(`t${k}`, { file }))
  const rank = async () => all.map((t, k) => ({ id: t.id, score: 1 - k / 10, from: 30 }))
  const first = await chooseMusic(ask, rank, undefined, all)
  assert.deepEqual([first!.id, first!.from, first!.bar], ['t0', 30, 2])
  rememberMusic('Rain', first!)
  assert.equal((await chooseMusic({ ...ask, film: 'Snow' }, rank, undefined, all))!.id, 't1')
  rememberMusic('Snow', { id: 't1', from: 0, seconds: 100 })
  assert.equal((await chooseMusic(ask, async () => assert.fail('nobody has to be asked again'), undefined, all))!.id, 't0')
  // Both good ones were just heard: the best one again, not a bad one.
  assert.equal((await chooseMusic({ ...ask, film: 'Fog' }, rank, undefined, all))!.id, 't0')
  assert.equal((await chooseMusic({ ...ask, not: ['t0'] }, rank, undefined, all))!.id, 't2')
  // It begins early enough to be long enough.
  assert.equal((await chooseMusic({ ...ask, film: 'Long', seconds: 100 }, rank, undefined, all))!.from, 19.5)
  // The file in the app begins later than the original; what is fetched is all of it, and only its good part is used.
  const one = async (t: LibraryTrack, seconds: number) => {
    const p = await chooseMusic({ ...ask, film: `Of ${t.id} ${seconds}`, seconds }, async () => [{ id: t.id, score: 1, from: 60 }], undefined, [t], async () => 'fetched.mp3')
    return [p!.from, p!.seconds]
  }
  assert.deepEqual(await one(track('a', { file: own[0]!, start: 40, seconds: 90 }), 30), [20, 70])
  assert.deepEqual(await one(track('b', { cut: 40, seconds: 90 }), 30), [60, 70])
  assert.deepEqual(await one(track('c', { cut: 40, seconds: 25 }), 30), [40, 25])
  assert.equal(await chooseMusic(ask, nothing, undefined, []), null)
})

test('a piece that is not here is fetched, and when that fails the best that is here plays', async () => {
  const all = [track('far'), track('near', { file: own[0]! })]
  const rank = async () => all.map((t, k) => ({ id: t.id, score: 1 - k, from: 0 }))
  assert.equal((await chooseMusic({ ...ask, film: 'A' }, rank, undefined, all, async () => 'far.mp3'))!.file, 'far.mp3')
  assert.equal((await chooseMusic({ ...ask, film: 'B' }, rank, undefined, all, async () => { throw new Error('no internet') }))!.id, 'near')
})

test('only the right file from archive.org is taken, once', async () => {
  const data = Buffer.from('a piece of music')
  const t = track('ok', { sha256: createHash('sha256').update(data).digest('hex') })
  const signal = AbortSignal.timeout(5000)
  const asked: string[] = []
  const get = (body: Buffer, to = 'https://ia800.us.archive.org/1/ok.mp3') => (async (url: string) => {
    asked.push(url)
    return url === t.url ? new Response(null, { status: 302, headers: { location: to } }) : new Response(new Uint8Array(body))
  }) as unknown as typeof fetch
  await assert.rejects(fetchPiece(t, signal, get(Buffer.from('something else'))), /another file/)
  await assert.rejects(fetchPiece(t, signal, get(data, 'https://example.org/ok.mp3')), /not at archive\.org/)
  await assert.rejects(fetchPiece(t, signal, get(data, 'http://archive.org/ok.mp3')), /not at archive\.org/)
  await assert.rejects(fetchPiece(t, signal, get(Buffer.alloc(31_000_000))), /too big/)
  assert.equal(here(t), null)
  const file = await fetchPiece(t, signal, get(data))
  assert.deepEqual(readFileSync(file), data)
  assert.equal(here(t), file)
  assert.equal(asked.at(-1), 'https://ia800.us.archive.org/1/ok.mp3')
})

test('every piece in the library is free, comes from archive.org, and what lies in the app is there', () => {
  const all = library()
  assert.ok(all.length >= 16)
  assert.equal(new Set(all.map(t => t.id)).size, all.length)
  for (const t of all) {
    assert.equal(t.licence, 'CC0-1.0')
    assert.match(t.url, /^https:\/\/archive\.org\//)
    assert.match(t.sha256, /^[0-9a-f]{64}$/)
    if (t.file) assert.ok(existsSync(here(t)!), t.id)
  }
})
