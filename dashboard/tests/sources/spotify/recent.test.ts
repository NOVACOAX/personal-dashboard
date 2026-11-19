import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { connectSpotify } from '../../helpers/spotify'
import { getSetting } from '../../../server/settings/store'
import { eq } from 'drizzle-orm'
import { listEvents, upsertEvents } from '../../../server/events/store'
import { snapshot } from '../../../server/db/schema'
import { runJob } from '../../../server/jobs/runner'
import { recentToPlays } from '../../../server/sources/spotify/recent'
import { spotifyRecent, spotifySnapshot } from '../../../server/sources/spotify/jobs'

const item = (uri: string, playedAt: string) => ({
  played_at: playedAt,
  track: { uri, type: 'track', name: `Song ${uri}`, duration_ms: 200000, artists: [{ uri: 'spotify:artist:X', name: 'Artist X', id: 'X' }], album: { name: 'Album' } },
})
const now = () => new Date('2026-11-17T12:00:00Z')

test('recentToPlays marks duration as estimated', () => {
  const [play] = recentToPlays([item('spotify:track:A', '2026-11-17T10:00:00.000Z')])
  expect(play).toMatchObject({ origin: 'recent', uri: 'spotify:track:A', type: 'track', name: 'Song spotify:track:A',
    artists: [{ uri: 'spotify:artist:X', name: 'Artist X' }], album: 'Album', endAt: new Date('2026-11-17T10:00:00Z'),
    msPlayed: 200000, msPlayedEstimated: true })
})

test('recent job saves plays and advances the cursor', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  const fetch = fakeFetch({ '/me/player/recently-played': { items: [item('spotify:track:A', '2026-11-17T10:00:00.000Z'), item('spotify:track:B', '2026-11-17T10:04:00.000Z')] } })
  const res = await runJob(db, spotifyRecent, { fetch, now })
  expect(res).toMatchObject({ ok: true, stats: { fetched: 2, saved: 2 } })
  expect((fetch.calls[0].init!.headers as Record<string, string>).Authorization).toBe('Bearer tok')
  expect(await getSetting(db, 'spotify.recent.cursor')).toBe(Date.parse('2026-11-17T10:04:00Z'))
  await runJob(db, spotifyRecent, { fetch, now })
  expect(fetch.calls[1].url).toContain(`after=${Date.parse('2026-11-17T10:04:00Z')}`)
  expect(await listEvents(db, { from: new Date('2026-11-17Z'), to: new Date('2026-11-18Z') })).toHaveLength(2)
})

test('jobs skip when spotify is not connected', async () => {
  const db = await createTestDb()
  expect((await runJob(db, spotifyRecent, { fetch: fakeFetch({}), now })).stats).toEqual({ skipped: 'not-connected' })
})

test('snapshot job records closed endpoints as unavailable and stores the rest', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  const fetch = fakeFetch({
    '/me/top/artists': { status: 403 },
    '/me/top/tracks': { items: [{ id: 't' }], next: null },
    '/me/tracks': { items: [{ track: { id: 't' } }], next: null },
    '/me/playlists': { items: [{ id: 'p' }], next: null },
    '/me/following': { artists: { items: [{ id: 'X' }], next: null } },
    '/me': { id: 'mine' },
  })
  const res = await runJob(db, spotifySnapshot, { fetch, now })
  expect(res.ok).toBe(true)
  expect(res.stats!.unavailable).toEqual(['top-artists:short_term', 'top-artists:medium_term', 'top-artists:long_term'])
  const kinds = (await db.select().from(snapshot)).map(s => s.kind).sort()
  expect(kinds).toEqual(['followed-artists', 'me', 'playlists', 'saved-tracks',
    'top-tracks:long_term', 'top-tracks:medium_term', 'top-tracks:short_term'])
})

test('snapshot falls back to single artist lookups when batch lookup is closed', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  await runJob(db, spotifyRecent, { fetch: fakeFetch({ '/me/player/recently-played': { items: [item('spotify:track:A', '2026-11-17T10:00:00.000Z')] } }), now })
  const fetch = fakeFetch({ '/artists?ids=X': { status: 403 }, '/artists/X': { id: 'X', genres: ['afrobeats'] }, '/me': { status: 403 } })
  const res = await runJob(db, spotifySnapshot, { fetch, now })
  expect(res.stats).toMatchObject({ artists: 1 })
  const artist = (await db.select().from(snapshot)).find(s => s.kind === 'artist:X')
  expect(artist?.data).toMatchObject({ id: 'X', genres: ['afrobeats'] })
  const again = await runJob(db, spotifySnapshot, { fetch, now })
  expect(again.stats).toMatchObject({ artists: 0 })
})

test('top lists stop at 200 entries and tracks are stored without bulky fields', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  const fullTrack = (n: number) => ({ id: `t${n}`, uri: `spotify:track:t${n}`, name: `Song ${n}`, duration_ms: 1000, popularity: 50, explicit: false,
    available_markets: Array(180).fill('KE'), external_ids: { isrc: 'X' },
    artists: [{ id: 'a', uri: 'spotify:artist:a', name: 'A', href: 'h', external_urls: {} }],
    album: { id: 'al', name: 'Album', release_date: '2020-01-01', available_markets: Array(180).fill('KE'), images: [{ url: 'big' }, { url: 'small' }] } })
  // An endless top-tracks feed: every page points to another.
  const others = fakeFetch({ '/me/tracks': { items: [{ added_at: '2026-01-01T00:00:00Z', track: fullTrack(1) }], next: null } })
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (!url.includes('/me/top/tracks')) return others(input, init)
    const offset = Number(new URL(url).searchParams.get('offset') ?? 0)
    const body = { items: Array.from({ length: 50 }, (_, i) => fullTrack(offset + i)), next: `https://api.spotify.com/v1/me/top/tracks?offset=${offset + 50}` }
    return new Response(JSON.stringify(body), { status: 200 })
  }) as typeof globalThis.fetch
  await runJob(db, spotifySnapshot, { fetch, now })
  const rows = await db.select().from(snapshot)
  const top = rows.find(r => r.kind === 'top-tracks:long_term')!.data as Record<string, unknown>[]
  expect(top).toHaveLength(200)
  expect(top[0]).toEqual({ id: 't0', uri: 'spotify:track:t0', name: 'Song 0', duration_ms: 1000, popularity: 50, explicit: false,
    artists: [{ id: 'a', uri: 'spotify:artist:a', name: 'A' }], album: { id: 'al', name: 'Album', release_date: '2020-01-01', image: 'small' } })
  const saved = rows.find(r => r.kind === 'saved-tracks')!.data as Record<string, unknown>[]
  expect(saved[0]).toMatchObject({ added_at: '2026-01-01T00:00:00Z', track: { id: 't1' } })
  expect(JSON.stringify(saved)).not.toContain('available_markets')
})

test('artists known only by id (history plays after the artwork lookup) get snapshots too', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  await upsertEvents(db, [{
    source: 'spotify', kind: 'play', startAt: new Date('2026-11-17T09:00:00Z'), endAt: new Date('2026-11-17T09:03:00Z'), externalId: 'history:a',
    data: { origin: 'history', uri: 'spotify:track:T', artists: [{ name: 'Mumford & Sons' }], artistIds: ['MUM'] },
  }])
  const fetch = fakeFetch({ '/artists?ids=MUM': { artists: [{ id: 'MUM', name: 'Mumford & Sons', genres: [], images: [{ url: 'https://i.scdn.co/image/m' }] }] }, '/me': { status: 403 } })
  await runJob(db, spotifySnapshot, { fetch, now })
  const [snap] = await db.select().from(snapshot).where(eq(snapshot.kind, 'artist:MUM'))
  expect(snap?.data).toMatchObject({ name: 'Mumford & Sons', image: 'https://i.scdn.co/image/m' })
})
