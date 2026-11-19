import { createTestDb } from '../../helpers/db'
import { type NewEvent, upsertEvents } from '../../../server/events/store'
import { runJob } from '../../../server/jobs/runner'
import { artistGenres, makeMusicbrainzGenres } from '../../../server/sources/musicbrainz/genres'
import { buildMusicSummary } from '../../../server/insights/music'

let n = 0
const spotify = (at: string, artist: string, id: string): NewEvent => ({
  source: 'spotify', kind: 'play', startAt: new Date(at), endAt: new Date(new Date(at).getTime() + 180_000), externalId: `s${n++}`,
  data: { origin: 'live', uri: `spotify:track:t${n}`, type: 'track', name: 'Song', artists: [{ uri: `spotify:artist:${id}`, name: artist }], album: 'A', msPlayed: 180_000, artistIds: [id] },
})
const jellyfin = (at: string, artist: string): NewEvent => ({
  source: 'jellyfin', kind: 'watch', startAt: new Date(at), endAt: new Date(new Date(at).getTime() + 240_000), externalId: `j${n++}`,
  data: { itemId: `i${n}`, name: 'Song', itemType: 'Audio', genres: [], artists: [artist], durationSec: 240 },
})

type Route = (url: URL) => unknown
function mb(routes: Record<string, Route>) {
  const calls: { url: string; ua: string | null }[] = []
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    calls.push({ url: url.href, ua: new Headers(init?.headers).get('user-agent') })
    for (const [k, f] of Object.entries(routes)) if (url.href.includes(k)) return new Response(JSON.stringify(f(url)), { status: 200 })
    return new Response('{"error":"Not Found"}', { status: 404 })
  }) as typeof fetch & { calls: typeof calls }
  fn.calls = calls
  return fn
}

test('Spotify artists are matched by their Spotify link, others by exact name; genres are kept by count', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [spotify('2026-11-10T08:00:00Z', 'Burna Boy', 'SP1'), spotify('2026-11-10T09:00:00Z', 'Burna Boy', 'SP1'), jellyfin('2026-11-10T10:00:00Z', 'Sauti Sol')])
  const fetch = mb({
    'url?resource=https%3A%2F%2Fopen.spotify.com%2Fartist%2FSP1': () => ({ relations: [{ artist: { id: 'mb-burna', name: 'Burna Boy' } }] }),
    'artist/mb-burna': () => ({ id: 'mb-burna', genres: [{ name: 'reggae', count: 1 }, { name: 'afrobeats', count: 4 }, { name: 'dancehall', count: 2 }, { name: 'pop', count: 1 }] }),
    'artist/?query=': () => ({ artists: [{ id: 'mb-other', name: 'Sauti Sol Tribute', score: 100 }, { id: 'mb-sauti', name: 'Sauti Sol', score: 98 }] }),
    'artist/mb-sauti': () => ({ id: 'mb-sauti', genres: [{ name: 'afropop', count: 2 }] }),
  })
  const job = makeMusicbrainzGenres({ sleep: async () => {} })
  const res = await runJob(db, job, { fetch, now: () => new Date('2026-11-12T00:00:00Z') })
  expect(res.stats).toEqual({ looked: 2, found: 2, withGenres: 2 })
  expect(fetch.calls.every(c => c.ua?.startsWith('PersonalDashboard/1.0'))).toBe(true)
  const g = await artistGenres(db, ['burna boy', 'sauti sol'])
  expect(g.get('burna boy')).toEqual(['afrobeats', 'dancehall', 'reggae'])
  expect(g.get('sauti sol')).toEqual(['afropop'])

  // The summary now has genres for Spotify plays.
  const s = await buildMusicSummary(db, '2026-11-01', '2026-11-30', ['spotify', 'jellyfin', 'youtube'])
  expect(s.genres.map(x => x.name)).toEqual(['afropop', 'afrobeats', 'dancehall', 'reggae'])
  expect(s.tiles.topGenre.value).toBe('afropop')
})

test('artists MusicBrainz does not know are asked about again only after 30 days', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [jellyfin('2026-11-10T10:00:00Z', 'Nobody Knows')])
  const fetch = mb({ 'artist/?query=': () => ({ artists: [] }) })
  const job = makeMusicbrainzGenres({ sleep: async () => {} })
  const at = (d: string) => () => new Date(d)
  expect((await runJob(db, job, { fetch, now: at('2026-11-12T00:00:00Z') })).stats).toEqual({ looked: 1, found: 0, withGenres: 0 })
  expect((await runJob(db, job, { fetch, now: at('2026-12-01T00:00:00Z') })).stats).toEqual({ looked: 0, found: 0, withGenres: 0 })
  expect((await runJob(db, job, { fetch, now: at('2026-12-13T00:00:00Z') })).stats).toEqual({ looked: 1, found: 0, withGenres: 0 })
})

test('a MusicBrainz slow-down (503) that lasts ends the run early without failing it', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [jellyfin('2026-11-10T10:00:00Z', 'A'), jellyfin('2026-11-10T11:00:00Z', 'B')])
  let calls = 0
  const fetch = (async () => { calls++; return new Response('slow down', { status: 503 }) }) as typeof globalThis.fetch
  const waits: number[] = []
  const res = await runJob(db, makeMusicbrainzGenres({ sleep: async (ms) => { waits.push(ms) } }), { fetch, now: () => new Date('2026-11-12T00:00:00Z') })
  expect(res).toMatchObject({ ok: true, stats: { looked: 0, found: 0, withGenres: 0, rateLimited: true } })
  expect(calls).toBe(5)
  expect(waits).toEqual([2_000, 4_000, 8_000, 16_000])
  expect(await artistGenres(db, ['a', 'b'])).toEqual(new Map())
})

test('a passing "busy" reply is waited out, honouring Retry-After', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [jellyfin('2026-11-10T10:00:00Z', 'Sauti Sol')])
  let busy = 2
  const fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (busy-- > 0) return new Response('busy', { status: 503, headers: busy === 1 ? { 'Retry-After': '5' } : {} })
    if (url.includes('artist/?query=')) return new Response(JSON.stringify({ artists: [{ id: 'mb-sauti', name: 'Sauti Sol', score: 100 }] }))
    return new Response(JSON.stringify({ genres: [{ name: 'afropop', count: 1 }] }))
  }) as typeof globalThis.fetch
  const waits: number[] = []
  const res = await runJob(db, makeMusicbrainzGenres({ sleep: async (ms) => { waits.push(ms) } }), { fetch, now: () => new Date('2026-11-12T00:00:00Z') })
  expect(res.stats).toEqual({ looked: 1, found: 1, withGenres: 1 })
  expect(waits.slice(0, 2)).toEqual([5_000, 4_000])
})

test('a dropped connection is retried before giving up on an artist', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [jellyfin('2026-11-10T10:00:00Z', 'Sauti Sol')])
  let tries = 0
  const fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('artist/?query=') && tries++ < 2) throw new TypeError('fetch failed') // socket reset
    if (url.includes('artist/?query=')) return new Response(JSON.stringify({ artists: [{ id: 'mb-sauti', name: 'Sauti Sol', score: 100 }] }))
    return new Response(JSON.stringify({ genres: [{ name: 'afropop', count: 1 }] }))
  }) as typeof globalThis.fetch
  const res = await runJob(db, makeMusicbrainzGenres({ sleep: async () => {} }), { fetch, now: () => new Date('2026-11-12T00:00:00Z') })
  expect(res.stats).toEqual({ looked: 1, found: 1, withGenres: 1 })
})
