import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { connectSpotify } from '../../helpers/spotify'
import { listEvents } from '../../../server/events/store'
import { getSetting } from '../../../server/settings/store'
import { runJob } from '../../../server/jobs/runner'
import { type Sample, advancePlayback } from '../../../server/sources/spotify/live'
import { spotifyLive } from '../../../server/sources/spotify/jobs'
import { spotifyClient } from '../../../server/sources/spotify/client'

const T0 = Date.parse('2026-11-17T10:00:00Z')
const S = 1000
const sample = (uri: string, progressMs: number, isPlaying = true): Sample => ({
  isPlaying, progressMs, uri, type: 'track', name: `Song ${uri}`, artists: [{ uri: 'spotify:artist:X', name: 'X' }],
  album: 'Album', durationMs: 150 * S, deviceType: null,
})

test('continuous play accumulates and closes on track change', () => {
  let r = advancePlayback(null, sample('A', 10 * S), T0)
  r = advancePlayback(r.state, sample('A', 70 * S), T0 + 60 * S)
  r = advancePlayback(r.state, sample('A', 130 * S), T0 + 120 * S)
  expect(r.closed).toBeNull()
  r = advancePlayback(r.state, sample('B', 20 * S), T0 + 180 * S)
  expect(r.closed).toMatchObject({ origin: 'live', uri: 'A', msPlayed: 150 * S, endAt: new Date(T0 + 140 * S), name: 'Song A', album: 'Album' })
  expect(r.state).toMatchObject({ uri: 'B', startedAt: T0 + 160 * S, playedMs: 20 * S })
})

test('stop (nothing playing) closes the play at lastSeenAt', () => {
  let r = advancePlayback(null, sample('A', 10 * S), T0)
  r = advancePlayback(r.state, sample('A', 70 * S), T0 + 60 * S)
  r = advancePlayback(r.state, null, T0 + 120 * S)
  expect(r.state).toBeNull()
  expect(r.closed).toMatchObject({ uri: 'A', msPlayed: 70 * S, endAt: new Date(T0 + 60 * S) })
})

test('short pause then resume is one play with no double counting', () => {
  let r = advancePlayback(null, sample('A', 10 * S), T0)
  r = advancePlayback(r.state, sample('A', 70 * S), T0 + 60 * S)
  r = advancePlayback(r.state, sample('A', 70 * S, false), T0 + 120 * S)
  expect(r.closed).toBeNull()
  r = advancePlayback(r.state, sample('A', 70 * S, false), T0 + 180 * S)
  r = advancePlayback(r.state, sample('A', 130 * S), T0 + 240 * S)
  expect(r.closed).toBeNull()
  r = advancePlayback(r.state, sample('B', 5 * S), T0 + 270 * S)
  expect(r.closed).toMatchObject({ uri: 'A', msPlayed: 150 * S })
})

test('long pause splits the play but the total never exceeds what was heard', () => {
  let r = advancePlayback(null, sample('A', 10 * S), T0)
  r = advancePlayback(r.state, sample('A', 70 * S), T0 + 60 * S)
  r = advancePlayback(r.state, sample('A', 70 * S, false), T0 + 120 * S)
  r = advancePlayback(r.state, sample('A', 70 * S, false), T0 + 8 * 60 * S)
  const first = r.closed
  expect(first).toMatchObject({ uri: 'A', msPlayed: 70 * S, endAt: new Date(T0 + 60 * S) })
  r = advancePlayback(r.state, sample('A', 100 * S), T0 + 9 * 60 * S)
  r = advancePlayback(r.state, null, T0 + 10 * 60 * S)
  expect(r.closed!.msPlayed).toBe(30 * S)
  expect(first!.msPlayed + r.closed!.msPlayed).toBe(100 * S)
})

test('restart after >5 min gap with same track closes old play and starts new', () => {
  let r = advancePlayback(null, sample('A', 10 * S), T0)
  r = advancePlayback(r.state, sample('A', 30 * S), T0 + 10 * 60 * S)
  expect(r.closed).toMatchObject({ uri: 'A', msPlayed: 10 * S, endAt: new Date(T0) })
  // Resuming the same track further along counts only the new 20 s, not the 10 s already saved.
  expect(r.state).toMatchObject({ uri: 'A', startedAt: T0 + 10 * 60 * S - 20 * S, playedMs: 20 * S })
})

test('seek backwards on same track (repeat) starts a new play', () => {
  let r = advancePlayback(null, sample('A', 100 * S), T0)
  r = advancePlayback(r.state, sample('A', 5 * S), T0 + 60 * S)
  expect(r.closed).toMatchObject({ uri: 'A', msPlayed: 150 * S, endAt: new Date(T0 + 50 * S) })
  expect(r.state).toMatchObject({ uri: 'A', playedMs: 5 * S })
})

test('no sample and no state is a no-op', () => {
  expect(advancePlayback(null, null, T0)).toEqual({ state: null, closed: null })
})

test('live job persists state across runs and saves the closed play', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  const playing = (progress: number) => ({ is_playing: true, progress_ms: progress, currently_playing_type: 'track',
    item: { uri: 'spotify:track:A', type: 'track', name: 'Song A', duration_ms: 150 * S, artists: [{ uri: 'spotify:artist:X', name: 'X' }], album: { name: 'Album' } } })
  await runJob(db, spotifyLive, { fetch: fakeFetch({ '/me/player?': playing(10 * S) }), now: () => new Date(T0) })
  await runJob(db, spotifyLive, { fetch: fakeFetch({ '/me/player?': playing(70 * S) }), now: () => new Date(T0 + 60 * S) })
  expect(await getSetting(db, 'spotify.live')).toMatchObject({ uri: 'spotify:track:A', playedMs: 70 * S })
  const res = await runJob(db, spotifyLive, { fetch: fakeFetch({ '/me/player?': { status: 204 } }), now: () => new Date(T0 + 120 * S) })
  expect(res.stats).toMatchObject({ closed: 1 })
  expect(await getSetting(db, 'spotify.live')).toBeNull()
  const ev = await listEvents(db, { from: new Date('2026-11-17Z'), to: new Date('2026-11-18Z') })
  expect(ev).toHaveLength(1)
  expect(ev[0].data).toMatchObject({ origin: 'live', uri: 'spotify:track:A', msPlayed: 70 * S })
})

describe('the player sample (GET /me/player)', () => {
  const player = {
    is_playing: true, progress_ms: 42_000, currently_playing_type: 'track',
    device: { id: 'd1', name: 'The user’s MacBook', type: 'Computer' },
    item: { uri: 'spotify:track:A', type: 'track', name: 'Song A', duration_ms: 150 * S, artists: [{ uri: 'spotify:artist:X', name: 'X' }], album: { id: 'AL1', name: 'Album' } },
  }

  test('keeps the device name and type', async () => {
    const fetch = fakeFetch({ '/me/player?': player })
    const s = await spotifyClient('tok', fetch).currentlyPlaying()
    expect(s).toMatchObject({ deviceName: 'The user’s MacBook', deviceType: 'Computer', progressMs: 42_000 })
    expect(fetch.calls[0].url).toBe('https://api.spotify.com/v1/me/player?additional_types=episode')
  })

  test('a 204 means nothing plays', async () => {
    expect(await spotifyClient('tok', fakeFetch({ '/me/player?': { status: 204 } })).currentlyPlaying()).toBeNull()
  })

  test('each live run saves the latest sample in spotify.now, also when nothing plays', async () => {
    const db = await createTestDb()
    await connectSpotify(db)
    await runJob(db, spotifyLive, { fetch: fakeFetch({ '/me/player?': player }), now: () => new Date(T0) })
    expect(await getSetting(db, 'spotify.now')).toMatchObject({
      at: new Date(T0).toISOString(),
      sample: { uri: 'spotify:track:A', deviceName: 'The user’s MacBook', isPlaying: true, progressMs: 42_000 },
    })
    await runJob(db, spotifyLive, { fetch: fakeFetch({ '/me/player?': { status: 204 } }), now: () => new Date(T0 + 60 * S) })
    expect(await getSetting(db, 'spotify.now')).toEqual({ sample: null, at: new Date(T0 + 60 * S).toISOString(), pausedSince: null })
  })
})

test('spotify.now remembers since when the same track has been paused', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  const at = (progress: number, playing: boolean) => ({ is_playing: playing, progress_ms: progress, item: { uri: 'spotify:track:A', type: 'track', name: 'Song A', duration_ms: 150 * S, artists: [], album: { name: 'Album' } } })
  await runJob(db, spotifyLive, { fetch: fakeFetch({ '/me/player?': at(10 * S, true) }), now: () => new Date(T0) })
  expect(await getSetting(db, 'spotify.now')).toMatchObject({ pausedSince: null })
  await runJob(db, spotifyLive, { fetch: fakeFetch({ '/me/player?': at(20 * S, false) }), now: () => new Date(T0 + 60 * S) })
  await runJob(db, spotifyLive, { fetch: fakeFetch({ '/me/player?': at(20 * S, false) }), now: () => new Date(T0 + 120 * S) })
  expect(await getSetting(db, 'spotify.now')).toMatchObject({ pausedSince: new Date(T0 + 60 * S).toISOString() })
})
