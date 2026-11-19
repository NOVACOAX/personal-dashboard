import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { connectSpotify } from '../../helpers/spotify'
import { listEvents, upsertEvents } from '../../../server/events/store'
import { runJob } from '../../../server/jobs/runner'
import { spotifyLive } from '../../../server/sources/spotify/jobs'
import { playToEvent } from '../../../server/sources/spotify/plays'
import { spotifyArtwork } from '../../../server/sources/spotify/artwork'

const S = 1000
const T0 = Date.parse('2026-11-17T10:00:00Z')
const images = [
  { url: 'https://i.scdn.co/image/640', width: 640, height: 640 },
  { url: 'https://i.scdn.co/image/300', width: 300, height: 300 },
  { url: 'https://i.scdn.co/image/64', width: 64, height: 64 },
]

test('live plays keep album art, artist ids and the playlist context', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  const playing = (progress: number) => ({
    is_playing: true, progress_ms: progress, currently_playing_type: 'track',
    context: { type: 'playlist', uri: 'spotify:playlist:PL1', href: 'x' },
    item: {
      uri: 'spotify:track:A', type: 'track', name: 'Song A', duration_ms: 150 * S,
      artists: [{ uri: 'spotify:artist:X', name: 'X', id: 'X' }, { uri: 'spotify:artist:Y', name: 'Y', id: 'Y' }],
      album: { id: 'AL1', name: 'Album', images },
    },
  })
  await runJob(db, spotifyLive, { fetch: fakeFetch({ 'currently-playing': playing(10 * S) }), now: () => new Date(T0) })
  await runJob(db, spotifyLive, { fetch: fakeFetch({ 'currently-playing': playing(70 * S) }), now: () => new Date(T0 + 60 * S) })
  await runJob(db, spotifyLive, { fetch: fakeFetch({ 'currently-playing': { status: 204 } }), now: () => new Date(T0 + 120 * S) })
  const [ev] = await listEvents(db, { from: new Date('2026-11-17Z'), to: new Date('2026-11-18Z') })
  expect(ev.data).toMatchObject({
    albumId: 'AL1',
    albumImage: 'https://i.scdn.co/image/64',
    artistIds: ['X', 'Y'],
    context: { type: 'playlist', uri: 'spotify:playlist:PL1' },
  })
})

test('artwork job fills missing art in batches of fifty', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  const plays = Array.from({ length: 120 }, (_, i) => playToEvent({
    origin: 'history', uri: `spotify:track:T${i}`, type: 'track', name: `Song ${i}`, artists: [{ name: 'X' }],
    album: 'Album', endAt: new Date(T0 + i * 300 * S), msPlayed: 200 * S,
  }))
  await upsertEvents(db, plays)
  const fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    const ids = url.searchParams.get('ids')!.split(',')
    return new Response(JSON.stringify({
      tracks: ids.map(id => ({ id, album: { id: `AL-${id}`, images }, artists: [{ id: `AR-${id}` }] })),
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof globalThis.fetch
  const calls: string[] = []
  const counting = (async (input: RequestInfo | URL, init?: RequestInit) => { calls.push(String(input)); return fetch(input, init) }) as typeof globalThis.fetch

  const res = await runJob(db, spotifyArtwork, { fetch: counting, now: () => new Date(T0 + 200 * 300 * S) })
  expect(res).toMatchObject({ ok: true, stats: { updated: 120, calls: 3 } })
  expect(calls.every(c => c.includes('/v1/tracks?ids='))).toBe(true)
  const evs = await listEvents(db, { from: new Date(T0 - 300 * S), to: new Date(T0 + 130 * 300 * S), sources: ['spotify'] })
  expect(evs.filter(e => e.data.albumImage === 'https://i.scdn.co/image/64')).toHaveLength(120)
  expect(evs.find(e => e.data.uri === 'spotify:track:T7')!.data).toMatchObject({ albumId: 'AL-T7', artistIds: ['AR-T7'] })

  // A second run finds nothing left to do.
  const again = await runJob(db, spotifyArtwork, { fetch: counting, now: () => new Date(T0 + 200 * 300 * S) })
  expect(again.stats).toMatchObject({ updated: 0, calls: 0 })
})

test('when Spotify refuses the batch lookup, art comes one track at a time and the refusal is remembered', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  await upsertEvents(db, Array.from({ length: 3 }, (_, i) => playToEvent({
    origin: 'history', uri: `spotify:track:T${i}`, type: 'track', name: `Song ${i}`, artists: [{ name: 'X' }],
    album: 'Album', endAt: new Date(T0 + i * 300 * S), msPlayed: 200 * S,
  })))
  const calls: string[] = []
  const fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    calls.push(url)
    if (url.includes('/tracks?ids=')) return new Response('{"error":{"status":403}}', { status: 403 })
    const id = url.split('/tracks/')[1]!
    return new Response(JSON.stringify({ id, album: { id: `AL-${id}`, images }, artists: [{ id: `AR-${id}` }] }), { status: 200 })
  }) as typeof globalThis.fetch
  const res = await runJob(db, spotifyArtwork, { fetch, now: () => new Date(T0 + 200 * 300 * S) })
  expect(res).toMatchObject({ ok: true, stats: { updated: 3, calls: 4 } })
  expect(calls.filter(c => c.includes('/tracks/'))).toHaveLength(3)
  // Next run goes straight to single lookups.
  await upsertEvents(db, [playToEvent({ origin: 'history', uri: 'spotify:track:T9', type: 'track', name: 'S', artists: [{ name: 'X' }], album: 'A', endAt: new Date(T0 + 9_000 * S), msPlayed: 1000 })])
  calls.length = 0
  await runJob(db, spotifyArtwork, { fetch, now: () => new Date(T0 + 200 * 300 * S) })
  expect(calls).toEqual(['https://api.spotify.com/v1/tracks/T9'])
})
