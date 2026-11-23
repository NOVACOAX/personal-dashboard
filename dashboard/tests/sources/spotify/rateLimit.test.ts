import { createTestDb } from '../../helpers/db'
import { connectSpotify } from '../../helpers/spotify'
import { upsertEvents } from '../../../server/events/store'
import { runJob } from '../../../server/jobs/runner'
import { getSetting } from '../../../server/settings/store'
import { spotifySnapshot } from '../../../server/sources/spotify/jobs'
import { playToEvent } from '../../../server/sources/spotify/plays'
import { spotifyArtwork } from '../../../server/sources/spotify/artwork'

const S = 1000
const H = 3600 * S
const T0 = Date.parse('2026-11-23T10:00:00Z')

/** Lists answer empty; any artist or track lookup is refused with 429 (and `retryAfter` seconds, if given). */
function limitedFetch(retryAfter?: string) {
  const calls: string[] = []
  const fn = (async (input: RequestInfo | URL) => {
    const url = String(input)
    calls.push(url)
    if (url.includes('/v1/artists') || url.includes('/v1/tracks')) {
      return new Response('{"error":{"status":429}}', { status: 429, headers: retryAfter ? { 'retry-after': retryAfter } : {} })
    }
    return new Response(JSON.stringify({ items: [], next: null }), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch & { calls: string[] }
  fn.calls = calls
  return fn
}

async function seedPlays(db: Awaited<ReturnType<typeof createTestDb>>) {
  await upsertEvents(db, Array.from({ length: 3 }, (_, i) => playToEvent({
    origin: 'history', uri: `spotify:track:T${i}`, type: 'track', name: `Song ${i}`,
    artists: [{ uri: `spotify:artist:A${i}`, name: `Artist ${i}` }],
    album: 'Album', endAt: new Date(T0 - (i + 1) * 300 * S), msPlayed: 200 * S,
  })))
}

test('a 429 on the artist lookups skips the artists for now instead of failing the snapshot', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  await seedPlays(db)
  const fetch = limitedFetch('7200')
  const res = await runJob(db, spotifySnapshot, { fetch, now: () => new Date(T0) })
  expect(res).toMatchObject({ ok: true, stats: { rateLimited: ['artists'] } })
  expect(await getSetting(db, 'spotify.lookupsPausedUntil')).toBe(new Date(T0 + 2 * H).toISOString())
})

test('artwork lookups wait out Spotify’s Retry-After, then start again', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  await seedPlays(db)
  const fetch = limitedFetch('3600')
  const first = await runJob(db, spotifyArtwork, { fetch, now: () => new Date(T0) })
  expect(first).toMatchObject({ ok: true, stats: { rateLimited: true } })
  expect(fetch.calls).toHaveLength(1)

  // Within the hour: no calls at all.
  fetch.calls.length = 0
  const waiting = await runJob(db, spotifyArtwork, { fetch, now: () => new Date(T0 + 30 * 60 * S) })
  expect(waiting).toMatchObject({ ok: true, stats: { skipped: 'rate-limited' } })
  expect(fetch.calls).toHaveLength(0)

  // The snapshot skips its artist lookups too, but still takes the lists.
  const snap = await runJob(db, spotifySnapshot, { fetch, now: () => new Date(T0 + 30 * 60 * S) })
  expect(snap).toMatchObject({ ok: true, stats: { rateLimited: ['artists'] } })
  expect(fetch.calls.some(c => c.includes('/v1/artists'))).toBe(false)
  expect(fetch.calls.some(c => c.includes('/me/top/'))).toBe(true)

  // After the hour: it asks again.
  fetch.calls.length = 0
  await runJob(db, spotifyArtwork, { fetch, now: () => new Date(T0 + H + S) })
  expect(fetch.calls).toHaveLength(1)
})

test('without Retry-After the lookups pause for an hour; a huge Retry-After is capped at a day', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  await seedPlays(db)
  await runJob(db, spotifyArtwork, { fetch: limitedFetch(), now: () => new Date(T0) })
  expect(await getSetting(db, 'spotify.lookupsPausedUntil')).toBe(new Date(T0 + H).toISOString())

  await runJob(db, spotifyArtwork, { fetch: limitedFetch('999999'), now: () => new Date(T0 + 2 * H) })
  expect(await getSetting(db, 'spotify.lookupsPausedUntil')).toBe(new Date(T0 + 26 * H).toISOString())
})
