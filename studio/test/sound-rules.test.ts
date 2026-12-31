// The rules about the ear. The catalogue here is a small pretend one, so that nothing depends on which sounds there are.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CatalogueSound } from '../src/pipeline/sound/catalogue.ts'
import { SPEED } from '../src/pipeline/finish.ts'
import { kitSounds, matchSound, neighbour, rows, seedOf, soundFor } from '../src/pipeline/sound/catalogue.ts'
import { breaches, film, mostAccents, mostMoves, mostSounds, takeOut, type SheetSound } from '../src/pipeline/sound/rules.ts'

let next = 0
export const sound = (id: string, x: Partial<CatalogueSound> = {}): CatalogueSound => ({ id, says: id.replace('/', ' '), group: 'thing', seconds: 0.5, loop: false, tonal: false, learned: true, feel: { energy: 0.5, bright: 0.5, tense: 0.3, warm: 0.5 }, moods: {}, alike: ++next, quality: 0.8, ...x })
const all = [
  sound('cup/set'), sound('door/close', { alike: 500 }), sound('door/slam', { alike: 500 }), sound('door/creak', { seconds: 0.9 }), sound('close/door'), sound('page/turn'), sound('coin/drop'), sound('zip/pull'),
  sound('bell/shop', { tonal: true }), sound('bell/desk', { tonal: true }), sound('chime/glass', { group: 'accent', tonal: true }),
  sound('whoosh/soft', { group: 'move' }), sound('whoosh/long', { group: 'move', seconds: 1.2 }), sound('whoosh/rope', { group: 'move', seconds: 0.6 }), sound('hit/deep', { group: 'accent' }), sound('hit/low', { group: 'accent' }), sound('rise/air', { group: 'accent' }),
  sound('rain/window', { group: 'place', loop: true, seconds: 12 }), sound('cafe/busy', { group: 'place', loop: true, seconds: 20 }), sound('typing/keys', { seconds: 3 }),
]
const known = new Map(all.map(s => [s.id, s]))
/** Times are given as they are heard. */
const at = (heard: number, id: string, x: Partial<SheetSound> = {}): SheetSound => ({ at: film(heard), id, why: '', role: 'thing', level: 0, ...x, ...(x.until === undefined ? {} : { until: film(x.until) }) })
const says = (...sounds: SheetSound[]) => breaches(sounds, film(60), known).map(b => b.says)

test('a sheet that keeps to the rules is left alone', () => {
  const good = [at(1, 'cup/set'), at(4, 'door/close'), at(5, 'page/turn'), at(9, 'whoosh/soft', { role: 'move' }), at(20, 'cup/set'), at(30, 'rise/air', { role: 'accent' }), at(30, 'hit/deep', { role: 'accent' }), at(2, 'rain/window', { role: 'place', until: 12 }), at(14, 'cafe/busy', { role: 'place', until: 50 })]
  assert.deepEqual(says(...good), [])
  const t = takeOut(good, film(60), known)
  assert.equal(t.left.length, good.length)
  assert.deepEqual(t.out, [])
})

test('the same sound is heard twice at most, never soon again, and another name is no other sound', () => {
  assert.match(says(at(10, 'cup/set'), at(15, 'cup/set'))[0]!, /cup\/set at .* is the same sound as the one at .*, too soon after it/)
  assert.match(says(at(10, 'door/close'), at(17.9, 'door/slam'))[0]!, /door\/slam at .* sounds the same as door\/close/)
  assert.deepEqual(says(at(10, 'door/close'), at(18.1, 'door/slam')), [])
  assert.match(says(at(1, 'cup/set'), at(20, 'cup/set'), at(40, 'cup/set'))[0]!, /third time/)
  // Two may come back in a film, not more.
  const pair = (from: number, id: string) => [at(from, id), at(from + 30, id)]
  assert.deepEqual(says(...pair(1, 'cup/set'), ...pair(5, 'page/turn')), [])
  assert.match(says(...pair(1, 'cup/set'), ...pair(5, 'page/turn'), ...pair(9, 'coin/drop'))[0]!, /3 sounds come back a second time/)
  // Eight seconds are counted from where the first one is over.
  assert.equal(says(at(1, 'typing/keys', { until: 10 }), at(15, 'typing/keys')).length, 1)
})

test('two bells are the most, not of one kind, and not close together', () => {
  assert.match(says(at(10, 'bell/shop'), at(14, 'chime/glass'))[0]!, /second bell within 5 s/)
  assert.match(says(at(10, 'bell/shop'), at(30, 'bell/desk'))[0]!, /second bell of the same kind/)
  assert.deepEqual(says(at(10, 'bell/shop'), at(16, 'chime/glass')), [])
  const t = takeOut([at(10, 'bell/shop'), at(20, 'chime/glass'), at(40, 'bell/desk')], film(60), known)
  assert.equal(t.left.length, 2)
})

test('not too many: in one second, in the whole film, of movements and of accents', () => {
  assert.match(says(at(10, 'cup/set'), at(10.2, 'page/turn'), at(10.4, 'coin/drop'), at(10.6, 'zip/pull'))[0]!, /4 sounds within one second/)
  const many = Array.from({ length: 300 }, (_, k): SheetSound => at(k * 0.2, all[k % 7]!.id, { role: k % 3 ? 'move' : 'thing' }))
  const { left, out } = takeOut(many, film(60), known)
  assert.equal(left.length + out.length, 300)
  assert.deepEqual(breaches(left, film(60), known), [])
  assert.ok(left.length <= mostSounds(film(60)))
  assert.ok(left.filter(s => s.role === 'move').length <= mostMoves(film(60)))
  assert.equal(mostSounds(film(60)), 60)
  assert.equal(mostAccents(film(20)), 2)
  assert.equal(mostAccents(film(300)), 4)
})

test('before an accent there is room, except for what swells up to it, and the weaker one goes', () => {
  const hit = at(20, 'hit/deep', { role: 'accent' })
  assert.match(says(at(19.6, 'whoosh/soft', { role: 'move' }), hit)[0]!, /right before hit\/deep .* takes its room/)
  assert.deepEqual(says(at(19.95, 'rise/air', { role: 'accent' }), hit), [])
  const t = takeOut([at(19.6, 'whoosh/soft', { role: 'move' }), hit], film(60), known)
  assert.deepEqual(t.left.map(s => s.id), ['hit/deep'])
  assert.deepEqual(t.out.map(x => x.sound.id), ['whoosh/soft'])
})

test('one place at a time, and only sounds that exist, inside the film', () => {
  assert.match(says(at(1, 'rain/window', { role: 'place', until: 12 }), at(5, 'cafe/busy', { role: 'place', until: 20 }))[0]!, /one place at a time/)
  assert.match(says(at(1, 'boing/loud'))[0]!, /no sound called "boing\/loud"/)
  assert.match(says(at(70, 'cup/set'))[0]!, /the film goes from 0/)
  assert.deepEqual(takeOut([at(1, 'boing/loud'), at(70, 'cup/set'), at(5, 'page/turn')], film(60), known).left.map(s => s.id), ['page/turn'])
})

test('something else for the same moment: near in feeling, different to the ear, and never another thing', () => {
  // The other door sounds alike, so it is no help, and one that creaks does something else.
  assert.equal(neighbour(known.get('door/close')!, all, new Set())?.id, 'close/door')
  // What opens like a book is still no book.
  const book = sound('book/open', { says: 'a book opened' })
  assert.equal(neighbour(book, [...all, sound('door/slide', { says: 'a door opening' })], new Set()), null)
  assert.equal(neighbour(book, [...all, sound('open/book', { says: 'an old book opened' })], new Set())?.id, 'open/book')
  // A cup is never replaced by a coin.
  assert.equal(neighbour(known.get('cup/set')!, all, new Set()), null)
  const w = neighbour(known.get('whoosh/soft')!, all, new Set())
  assert.equal(w?.id, 'whoosh/rope')
  assert.equal(neighbour(known.get('whoosh/soft')!, all, new Set(), c => c.seconds > 1)?.id, 'whoosh/long')
})

test('the kit is a catalogue too: three pitches of one tile are one sound, and every file is there', () => {
  const kit = kitSounds()
  assert.ok(kit.length > 100)
  const of = (id: string) => kit.find(s => s.id === id)!
  assert.equal(of('stage/pop-a').alike, of('stage/pop-c').alike)
  assert.notEqual(of('stage/pop-a').alike, of('stage/tick-a').alike)
  assert.ok(of('stage/shimmer').tonal && of('kit/church-bell').tonal && !of('kit/door-close').tonal)
  assert.equal(soundFor('a car door closing', kit)?.id, 'kit/car-door')
  assert.equal(soundFor('a spaceship landing', kit), null)
  assert.equal(matchSound('rain', [{ main: ['rain'], words: [] }])?.main[0], 'rain')
  assert.equal(soundFor('a page is turned', all)?.id, 'page/turn')
})

test('one line for each sound, with a number where others sound the same', () => {
  const lines = rows(all.slice(0, 4))
  assert.match(lines[0]!, /^cup\/set: cup set \(0\.5 s\)$/)
  assert.match(lines[1]!, /#500$/)
  assert.match(rows([known.get('rain/window')!, known.get('bell/shop')!]).join(), /goes on\).*bell or note\)/)
})

test('the same words give the same take, others another one', () => {
  assert.equal(seedOf('Rain 12.40'), seedOf('Rain 12.40'))
  assert.notEqual(seedOf('Rain 12.40'), seedOf('Rain 12.41'))
  assert.ok(SPEED > 0)
})
