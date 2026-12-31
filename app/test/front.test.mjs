// A film begins by itself. So it only comes on the screen when somebody is there to see it.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import './stand-ins/hooks.mjs'

process.env.PHONE = mkdtempSync(join(tmpdir(), 'yap-front-'))
const { inFront, showing } = await import('../src/lib/front.ts')
const { AppState } = await import('./stand-ins/rn.mjs')
const item = (phase, more = {}) => ({ id: 'a', job: 'job-1', createdAt: 1, seconds: 16, levels: [], style: 'auto', own: [], phase, sent: 0, first: true, ...more })

test('ready while the phone was put away: it begins when they come back, and as something new', () => {
  AppState.go('active')
  let film = showing(null, item('making'))
  assert.equal(film, null)
  AppState.go('background')
  film = showing(film, item('ready', { seen: false }))
  assert.equal(film, null, 'it began behind the Lock Screen')
  // On the way back iOS says "inactive" first.
  AppState.go('inactive')
  assert.equal(showing(film, item('ready', { seen: false })), null)
  AppState.go('active')
  assert.equal(inFront.get(), true)
  assert.deepEqual(showing(film, item('ready', { seen: false })), { job: 'job-1', fresh: true })
})

test('left for a moment, or a question of the phone on top of it: the same film stays', () => {
  AppState.go('active')
  const film = showing(null, item('ready'))
  AppState.go('inactive')
  assert.equal(showing(film, item('ready')), film)
  AppState.go('background')
  // It was marked as watched meanwhile, and still it is the first time.
  assert.equal(showing(film, item('ready', { seen: true })), film)
})

test('opened once more later it isn’t new, and made once more it is another film', () => {
  AppState.go('active')
  assert.deepEqual(showing(null, item('ready', { seen: true })), { job: 'job-1', fresh: false })
  const film = showing(null, item('ready'))
  assert.equal(showing(film, item('making', { job: 'job-2' })), null)
  assert.deepEqual(showing(film, item('ready', { job: 'job-2' })), { job: 'job-2', fresh: true })
  assert.equal(showing(film, undefined), null)
})
