import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTracker, domainOf } from '../tracker.js'

const S = 1000

test('counts only while a site is active, the window focused and the user active', () => {
  const t = createTracker()
  t.onActive('youtube.com', 0)
  t.onFocus(false, 60 * S)
  t.onFocus(true, 120 * S)
  t.onIdle('idle', 150 * S)
  t.onIdle('active', 200 * S)
  t.onActive(null, 230 * S)
  assert.deepEqual(t.drain(300 * S), [
    { domain: 'youtube.com', start: 0, end: 60 * S },
    { domain: 'youtube.com', start: 120 * S, end: 150 * S },
    { domain: 'youtube.com', start: 200 * S, end: 230 * S },
  ])
})

test('a domain change closes the visit and starts another', () => {
  const t = createTracker()
  t.onActive('github.com', 0)
  t.onActive('youtube.com', 30 * S)
  t.onActive('youtube.com', 40 * S) // same site again (e.g. another video) changes nothing
  assert.deepEqual(t.drain(90 * S), [
    { domain: 'github.com', start: 0, end: 30 * S },
    { domain: 'youtube.com', start: 30 * S, end: 90 * S },
  ])
})

test('locked screen pauses counting', () => {
  const t = createTracker()
  t.onActive('x.com', 0)
  t.onIdle('locked', 20 * S)
  assert.deepEqual(t.drain(600 * S), [{ domain: 'x.com', start: 0, end: 20 * S }])
})

test('drain splits a long visit without losing time', () => {
  const t = createTracker()
  t.onActive('youtube.com', 0)
  assert.deepEqual(t.drain(60 * S), [{ domain: 'youtube.com', start: 0, end: 60 * S }])
  assert.deepEqual(t.drain(120 * S), [{ domain: 'youtube.com', start: 60 * S, end: 120 * S }])
  assert.deepEqual(t.drain(122 * S), [], 'a 2 s piece waits for the next drain')
  assert.deepEqual(t.drain(180 * S), [{ domain: 'youtube.com', start: 120 * S, end: 180 * S }])
})

test('visits under 5 s are dropped', () => {
  const t = createTracker()
  t.onActive('a.com', 0)
  t.onActive('b.com', 3 * S)
  t.onActive(null, 20 * S)
  assert.deepEqual(t.drain(30 * S), [{ domain: 'b.com', start: 3 * S, end: 20 * S }])
})

test('non-web URLs are ignored and www. is dropped', () => {
  assert.equal(domainOf('https://www.youtube.com/watch?v=abc'), 'youtube.com')
  assert.equal(domainOf('http://192.168.1.10:8790/settings'), '192.168.1.10')
  assert.equal(domainOf('chrome://extensions'), null)
  assert.equal(domainOf('file:///Users/x/a.html'), null)
  assert.equal(domainOf('chrome-extension://abc/options.html'), null)
  assert.equal(domainOf('not a url'), null)
  assert.equal(domainOf(undefined), null)
})

test('state survives the background worker being stopped and restarted', () => {
  const t = createTracker()
  t.onActive('youtube.com', 0)
  t.onActive('github.com', 30 * S)
  const saved = JSON.parse(JSON.stringify(t.snapshot()))
  const revived = createTracker({ state: saved })
  revived.onActive(null, 90 * S)
  assert.deepEqual(revived.drain(100 * S), [
    { domain: 'youtube.com', start: 0, end: 30 * S },
    { domain: 'github.com', start: 30 * S, end: 90 * S },
  ])
})

test('sleep or a closed browser is not counted: a long silence ends the visit when last seen', () => {
  const t = createTracker()
  t.onActive('youtube.com', 0)
  assert.deepEqual(t.drain(60 * S), [{ domain: 'youtube.com', start: 0, end: 60 * S }]) // the 1-minute alarm
  // Lid closed for an hour; on wake the next event (or alarm) arrives at 3660 s.
  assert.deepEqual(t.drain(3660 * S), [])
  assert.deepEqual(t.drain(3720 * S), [{ domain: 'youtube.com', start: 3660 * S, end: 3720 * S }])
})

test('the silence check survives a restart of the worker', () => {
  const t = createTracker()
  t.onActive('x.com', 0)
  t.drain(60 * S)
  const revived = createTracker({ state: JSON.parse(JSON.stringify(t.snapshot())) })
  revived.onActive('y.com', 7200 * S) // browser reopened two hours later
  assert.deepEqual(revived.drain(7260 * S), [{ domain: 'y.com', start: 7200 * S, end: 7260 * S }])
})
