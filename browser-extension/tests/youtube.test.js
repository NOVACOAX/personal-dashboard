import assert from 'node:assert/strict'
import { test } from 'node:test'
import '../youtube.js'

const { createVideoTracker } = globalThis
const S = 1000

/** timeupdate every second from `from` to `to` (video time), at wall clock `t0 + i s`. */
function play(t, from, to, t0, paused = false) {
  for (let i = 0; i <= to - from; i++) t.onTime(from + i, paused, t0 + i * S)
}

test('30 s of timeupdate at 1 s steps counts 30 s', () => {
  const t = createVideoTracker()
  t.onVideo('dQw4w9WgXcQ', 'Never Gonna Give You Up', 0)
  t.onChannel('Rick Astley')
  play(t, 0, 30, 0)
  assert.deepEqual(t.flush(31 * S), { videoId: 'dQw4w9WgXcQ', title: 'Never Gonna Give You Up', channel: 'Rick Astley', start: 0, end: 31 * S, playedSec: 30 })
})

test('a seek of +300 s adds nothing', () => {
  const t = createVideoTracker()
  t.onVideo('aaaaaaaaaaa', 'A', 0)
  play(t, 0, 10, 0)
  t.onTime(310, false, 11 * S)
  play(t, 310, 315, 11 * S)
  assert.equal(t.flush(20 * S).playedSec, 15)
})

test('paused time adds nothing', () => {
  const t = createVideoTracker()
  t.onVideo('aaaaaaaaaaa', 'A', 0)
  play(t, 0, 10, 0)
  play(t, 10, 10, 11 * S, true)
  for (let i = 0; i < 20; i++) t.onTime(10, true, (12 + i) * S)
  play(t, 10, 15, 40 * S)
  assert.equal(t.flush(50 * S).playedSec, 15)
})

test('a new id flushes the old one', () => {
  const t = createVideoTracker()
  t.onVideo('aaaaaaaaaaa', 'A', 0)
  play(t, 0, 20, 0)
  const done = t.onVideo('bbbbbbbbbbb', 'B', 30 * S)
  assert.deepEqual(done, { videoId: 'aaaaaaaaaaa', title: 'A', channel: null, start: 0, end: 30 * S, playedSec: 20 })
  play(t, 0, 6, 30 * S)
  assert.equal(t.flush(40 * S).videoId, 'bbbbbbbbbbb')
})

test('under 5 s → nothing sent', () => {
  const t = createVideoTracker()
  t.onVideo('aaaaaaaaaaa', 'A', 0)
  play(t, 0, 4, 0)
  assert.equal(t.flush(10 * S), null)
  assert.equal(t.onVideo('bbbbbbbbbbb', 'B', 10 * S), null)
})

test('video ids from watch and shorts addresses, titles without " - YouTube"', () => {
  const { videoIdOf, titleOf } = globalThis.youtubeTrackerParts
  assert.equal(videoIdOf('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5'), 'dQw4w9WgXcQ')
  assert.equal(videoIdOf('https://www.youtube.com/shorts/abcdefghijk'), 'abcdefghijk')
  assert.equal(videoIdOf('https://www.youtube.com/feed/subscriptions'), null)
  assert.equal(titleOf('(3) Never Gonna Give You Up - YouTube'), 'Never Gonna Give You Up')
})
