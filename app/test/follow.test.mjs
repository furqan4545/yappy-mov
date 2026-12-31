// Finding the place in the story: many people reading it, well and badly, with and without a speech recognition that helps.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import './stand-ins/hooks.mjs'

const { follow, judge, lay, likeness, plain, tokens } = await import('../src/lib/follow.ts')
const { SENTENCES, STORY, WORDS, fitWords, linesAt } = await import('../src/lib/story.ts')
const N = WORDS.length
const story = WORDS.map(plain)

/** The same "chance" every time. */
const dice = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)

/**
 * What somebody says, as pieces: { text, at: which word of the story it is (or null), from, to } in seconds.
 * `speed` 1 is an ordinary reader: 41 words in about 16 seconds.
 */
function reads(what, { speed = 1, start = 0.8, pause = 0.45, seed = 1 } = {}) {
  const chance = dice(seed)
  let t = start
  return what.map(w => {
    const { text, at = null, after = null } = typeof w === 'number' ? { text: WORDS[w], at: w } : w
    const long = (0.13 + 0.046 * plain(text).length) * (0.85 + chance() * 0.3) / speed
    const piece = { text, at, from: t, to: t + long }
    t += long + (after ?? (/[.!?]$/.test(text) ? pause / speed : /,$/.test(text) ? 0.15 / speed : 0))
    return piece
  })
}
const all = [...WORDS.keys()]

/**
 * Plays it to a follower. `recognition` null: there is none. Otherwise: how late it is, how often it speaks, what it writes for a
 * word, whether it begins an empty page after a silence, and from and until when it is there at all.
 */
function play(said, { recognition = {}, noise = 0.03, voice = 0.5, tail = 5, seed = 7 } = {}) {
  const chance = dice(seed)
  const f = follow(WORDS)
  const end = said.at(-1)?.to ?? 0
  const seen = []
  let stopped = null
  const r = recognition && { late: 0.4, every: 0.25, writes: w => w, empty: false, from: 0, until: Infinity, ...recognition }
  let nextWord = 0
  let page = []
  let lastSaid = 0
  for (let k = 0; k * (1 / 30) < end + tail; k++) {
    const t = k / 30
    const now = said.find(p => t >= p.from && t < p.to)
    f.level(Math.max(0, now ? voice * (0.6 + chance() * 0.8) : noise * (0.8 + chance() * 0.4)), t)
    if (r && t >= r.from && t < r.until && k % Math.round(r.every * 30) === 0) {
      let news = false
      while (nextWord < said.length && said[nextWord].to + r.late <= t) {
        const p = said[nextWord++]
        if (r.empty && p.from - lastSaid > 0.6) page = []
        lastSaid = p.to
        const w = r.writes(p.text, chance)
        if (w) page.push(w)
        news = true
      }
      if (news && page.length) f.heard(page.join(' '), t)
    }
    seen.push({ t, place: f.place(), now: f.now() })
    if (f.done() && stopped === null) stopped = t
  }
  return { f, seen, stopped, end, verdict: f.verdict() }
}

/** How far off the place was while they were speaking, in words: the middle and the worst. */
function off(said, seen) {
  const d = seen.flatMap(s => {
    const p = said.find(x => x.at !== null && s.t >= x.from && s.t < x.to)
    return p ? [Math.abs(s.now - p.at)] : []
  }).sort((a, b) => a - b)
  return { usual: d[Math.floor(d.length * 0.9)], worst: d.at(-1) }
}
function calm(seen) {
  for (let k = 1; k < seen.length; k++) {
    assert.ok(seen[k].place >= seen[k - 1].place, `went back at ${seen[k].t}`)
    assert.ok(seen[k].place - seen[k - 1].place < 0.6, `jumped at ${seen[k].t}: ${seen[k - 1].place} to ${seen[k].place}`)
  }
}
const ends = (r, from, to) => assert.ok(r.stopped !== null && r.stopped - r.end >= from && r.stopped - r.end <= to, `stopped ${r.stopped === null ? 'never' : (r.stopped - r.end).toFixed(2)} after the last word`)

test('the story is the one from docs/first-video.md, and its sentences are all of it', () => {
  assert.equal(SENTENCES.join(' '), STORY)
  assert.equal(SENTENCES.length, 8)
  assert.deepEqual(tokens(STORY), story)
})

test('the letters are as large as the room allows, and never too large for the longest word', () => {
  for (const [w, h] of [[327, 330], [345, 520], [392, 620], [272, 300], [560, 700]]) {
    const size = fitWords(WORDS, w, h, 22, 64)
    assert.ok(linesAt(WORDS, size, w) * size * 1.22 <= h || size === 22, `${w}x${h}: ${size}`)
    assert.ok(size >= 22 && size <= 64)
  }
  // Very large letters in a narrow room: "themselves" still fits on one line.
  assert.ok(fitWords(WORDS, 280, 300, 80, 90) <= 280 / 5)
})

test('words that sound alike count, others don’t', () => {
  assert.ok(likeness('write', 'right') > 0.5)
  assert.ok(likeness('walking', 'talking') > 0.5)
  assert.equal(likeness('camera', 'pictures'), 0)
  assert.equal(likeness('no', 'to'), 0)
})

test('one common word never carries it far', () => {
  assert.equal(lay(tokens('Right now I’m just they'), story, 0, 0).end, 4)
  assert.equal(lay(tokens('the and all my to they'), story, 0, 0).end, 0)
  assert.ok(lay(tokens('Right now they were on the screen'), story, 0, 0).end <= 3)
})

test('joined and misheard words are found', () => {
  assert.equal(lay(tokens('write now I am just walking to my phone'), story, 0, 0).end, 8)
  assert.equal(lay(tokens('rightnow I’m just talking'), story, 0, 0).end, 5)
})

for (const speed of [0.55, 0.75, 1, 1.35, 1.8])
  test(`somebody who reads at ${speed} times the usual speed`, () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const said = reads(all, { speed, seed })
      const r = play(said, { seed })
      calm(r.seen)
      const { usual, worst } = off(said, r.seen)
      assert.ok(usual <= (speed > 1.5 ? 3 : 2) && worst <= 4, `usually ${usual}, at worst ${worst} words off`)
      ends(r, 0.7, 2)
      assert.equal(r.f.now(), N)
      assert.equal(r.verdict, 'story')
    }
  })

test('a recognition that gets every fifth word wrong, loses some and joins others', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const said = reads(all, { seed })
    const r = play(said, { seed, recognition: { writes: (w, chance) => (chance() < 0.12 ? 'banana' : chance() < 0.08 ? '' : chance() < 0.1 ? `um ${w}` : w) } })
    calm(r.seen)
    assert.ok(off(said, r.seen).usual <= 3)
    ends(r, 0.6, 4)
    assert.equal(r.verdict, 'story')
  }
})

test('a phone that begins an empty page after every silence', () => {
  for (const seed of [1, 2, 3, 4]) {
    const said = reads(all, { seed, pause: 0.9 })
    const r = play(said, { seed, recognition: { empty: true } })
    calm(r.seen)
    assert.ok(off(said, r.seen).usual <= 2)
    ends(r, 0.7, 2)
    assert.equal(r.verdict, 'story')
  }
})

test('somebody who stumbles, says things twice and says "um"', () => {
  const said = reads([0, 1, { text: 'um' }, 2, 3, { text: 'tal' }, 4, 5, 6, 7, 8, 9, { text: 'no', after: 0.5 }, { text: 'sorry', after: 0.8 }, 10, 11, 12, 13, 14, 15, 13, 14, 15, 16, 17, 18, ...all.slice(19)])
  const r = play(said)
  calm(r.seen)
  assert.ok(off(said, r.seen).usual <= 3)
  ends(r, 0.7, 2)
  assert.equal(r.verdict, 'story')
})

test('somebody who leaves a sentence out', () => {
  const said = reads(all.filter(k => k < 19 || k > 22))
  const r = play(said)
  calm(r.seen)
  assert.ok(off(said, r.seen.filter(s => s.t > said[24].to)).usual <= 3)
  ends(r, 0.7, 2)
})

test('somebody who begins again from the top', () => {
  const said = reads([...all.slice(0, 15), { text: 'wait', after: 1 }, ...all])
  const r = play(said)
  calm(r.seen)
  ends(r, 0.7, 2)
  assert.equal(r.verdict, 'story')
  // And with an empty page in between.
  const again = play(said, { recognition: { empty: true } })
  calm(again.seen)
  ends(again, 0.7, 2)
  assert.equal(again.verdict, 'story')
})

test('somebody who says something quite different', () => {
  const words = 'So today I want to tell you about the best pasta I ever had in Rome with my sister and her dog because it was raining all day and we had no umbrella'.split(' ')
  const r = play(reads(words.map(text => ({ text }))))
  calm(r.seen)
  assert.ok(r.f.now() < 12, `it went on to ${r.f.now()}`)
  assert.equal(r.stopped, null)
  assert.equal(r.verdict, 'other')
})

test('somebody who stops in the middle: it waits, and knows that it was only a part', () => {
  const r = play(reads(all.slice(0, 14)), { tail: 20 })
  calm(r.seen)
  assert.equal(r.stopped, null)
  assert.ok(r.f.now() >= 13 && r.f.now() <= 16)
  assert.equal(r.verdict, 'part')
})

test('silence: nothing moves, nothing stops', () => {
  for (const noise of [0, 0.05, 0.2]) {
    const r = play([], { noise, tail: 20 })
    assert.ok(r.f.place() < 3, `${noise}: went on to ${r.f.place()}`)
    assert.equal(r.stopped, null)
  }
})

for (const speed of [0.6, 0.8, 1, 1.25, 1.8])
  test(`no recognition at all, at ${speed} times the usual speed: it follows the voice`, () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const said = reads(all, { speed, seed })
      const r = play(said, { seed, recognition: null })
      calm(r.seen)
      // Before the second breath nobody can know how fast they are.
      assert.ok(off(said, r.seen).usual <= 5, `usually ${off(said, r.seen).usual} words off`)
      assert.ok(off(said, r.seen.filter(s => s.t > said[10].to)).usual <= 2)
      assert.equal(r.f.now(), N)
      // Never while they are still reading.
      ends(r, 1.3, 2.5)
      assert.equal(r.verdict, 'unsure')
    }
  })

test('no recognition, and somebody who never breathes: it still ends by itself', () => {
  for (const speed of [0.8, 1, 1.6]) {
    const r = play(reads(all, { speed, pause: 0.05 }), { recognition: null, tail: 8 })
    calm(r.seen)
    ends(r, 1.3, 5.5)
  }
})

/** How loud something is, 0 to 1, as the phone reckons it from decibels. */
const loud = db => Math.max(0, (db + 50) / 50) ** 1.3

test('somebody who reads softly is heard, and never cut off', () => {
  for (const db of [-34, -38, -40, -42, -45])
    for (const seed of [1, 2, 3, 4]) {
      const said = reads(all, { seed })
      const at = { seed, noise: loud(-58), voice: loud(db) }
      const r = play(said, at)
      calm(r.seen)
      assert.equal(r.verdict, 'story')
      assert.ok(off(said, r.seen).usual <= 3)
      ends(r, 0.3, 2.6)
      const alone = play(said, { ...at, recognition: null, tail: 8 })
      calm(alone.seen)
      assert.equal(alone.verdict, 'unsure', `${db}: nobody was heard`)
      ends(alone, 1.2, 5.5)
    }
})

test('a voice too soft to be measured: the words that were understood count', () => {
  const said = reads(all)
  const r = play(said, { voice: 0.005, noise: 0.004 })
  calm(r.seen)
  assert.equal(r.verdict, 'story')
  assert.equal(r.f.now(), N)
  ends(r, 0, 2.6)
  // The same from its recognised text alone.
  const f = follow(WORDS)
  for (let k = 0; k < 480; k++) f.level(k % 30 < 24 ? 0.12 : 0.01, k / 30)
  f.heard(STORY, 16)
  assert.equal(f.verdict(), 'story')
})

test('no recognition, and a long silence in the middle: it stands still meanwhile', () => {
  const said = reads(all.map(k => (k === 11 ? { text: WORDS[11], at: 11, after: 4 } : k)))
  const r = play(said, { recognition: null })
  calm(r.seen)
  const [a, b] = [said[11].to + 0.6, said[12].from - 0.1].map(t => r.seen.find(s => s.t >= t).place)
  assert.equal(a, b)
  assert.ok(r.stopped > said.at(-1).to)
})

test('the recognition comes late, or goes away in the middle: nobody sees a jump', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const said = reads(all, { seed })
    for (const recognition of [{ from: 5 }, { from: 10 }, { until: 6 }, { until: 12 }, { until: 14 }]) {
      const r = play(said, { seed, recognition })
      calm(r.seen)
      // Gone just before the end nobody can say whether it was the last word, only that they have stopped.
      if (recognition.until !== 14) assert.equal(r.f.now(), N)
      assert.ok(r.stopped > r.end, 'stopped while they were reading')
      ends(r, 0.6, recognition.until === 14 ? 5.2 : 2.6)
    }
  }
})

test('a loud place: it still stops when no new words come', () => {
  for (const seed of [1, 2, 3]) {
    const said = reads(all, { seed })
    const r = play(said, { seed, noise: 0.42, voice: 0.55, tail: 8 })
    calm(r.seen)
    ends(r, 0.6, 3.2)
  }
})

/** What the screen makes of a reading. */
const judged = (r, how = 'read', seconds = r.end + 1) => judge({ how, seconds, verdict: r.f.verdict(), share: r.f.now() / N, heard: r.f.heardOf() })

test('all of it: that is enough, whoever reads it', () => {
  for (const speed of [0.6, 1, 1.8])
    for (const seed of [1, 2, 3]) {
      assert.equal(judged(play(reads(all, { speed, seed }), { seed })), 'whole')
      assert.equal(judged(play(reads(all, { speed, seed }), { seed, recognition: null })), 'whole')
      // They press the button themselves, right after the last word.
      assert.equal(judged(play(reads(all, { speed, seed }), { seed, recognition: null, tail: 0.6 }), 'pressed'), 'whole')
    }
  // An accent: nearly half of the words are written down wrong, and still nobody is told that they left something out.
  for (const seed of [1, 2, 3, 4]) {
    const r = play(reads(all, { seed }), { seed, tail: 8, recognition: { writes: (w, chance) => (chance() < 0.4 ? 'banana' : w) } })
    assert.equal(judged(r), 'whole', JSON.stringify([r.f.verdict(), r.f.heardOf(), r.f.now()]))
  }
})

test('what is offered as good enough is enough for the Mac', async () => {
  const { ENOUGH, lineUp } = await import('../../studio/src/pipeline/first.ts')
  const seen = new Set()
  for (let k = 3; k <= N; k++) {
    const r = play(reads(all.slice(0, k)), { tail: 0.8 })
    const what = judged(r, 'pressed')
    seen.add(what)
    const enough = lineUp(WORDS, WORDS.slice(0, k)).share >= ENOUGH
    if (what === 'whole' || what === 'most') assert.ok(enough, `${k} words are ${what}, and the Mac can do nothing with them`)
  }
  // A sentence in the middle left out, or only the first and the last one read.
  assert.equal(judged(play(reads([...all.slice(0, 8), ...all.slice(35)]))), 'part')
  assert.deepEqual([...seen], ['part', 'most', 'whole'])
})

test('too little, something else, too soft, nothing', () => {
  const said = text => text.split(' ').map(t => ({ text: t }))
  assert.equal(judged(play(reads(said('Today I want to tell you about the best pasta I ever had in Rome with my sister and her dog')), { tail: 1 }), 'pressed'), 'other')
  assert.equal(judged(play([], { tail: 3 }), 'pressed', 3), 'nothing')
  assert.equal(judged(play([], { tail: 12 }), 'pressed', 12), 'soft')
  assert.equal(judged(play(reads(all)), 'read', 1), 'nothing')
  // Without a recognition: nobody reads all of it in six seconds, and after ten seconds only they know.
  assert.equal(judged(play(reads(all.slice(0, 12)), { recognition: null, tail: 0.6 }), 'pressed', 6), 'part')
  assert.equal(judged(play(reads(all.slice(0, 22)), { recognition: null, tail: 0.6 }), 'pressed', 10), 'ask')
  assert.equal(judged(play(reads(all.slice(0, 22)), { recognition: null, tail: 0.6 }), 'cut', 10), 'part')
})
