// Backlog items 1, 2, 3, 5, 10, 12 (docs/backlog.md).
import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import { connectSpotify } from '../helpers/spotify'
import { listEvents, upsertEvents } from '../../server/events/store'
import { runJob } from '../../server/jobs/runner'
import { getSetting, setSetting } from '../../server/settings/store'
import { snapshot } from '../../server/db/schema'
import { type Play, reconcilePlays } from '../../server/sources/spotify/plays'
import { recentToPlays } from '../../server/sources/spotify/recent'
import { spotifyClient } from '../../server/sources/spotify/client'
import { spotifySnapshot } from '../../server/sources/spotify/jobs'
import { oauthProvider } from '../../server/lib/oauth'

test('#1 an event ending exactly at midnight is not listed on the next day', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    { source: 's', kind: 'k', externalId: 'a', startAt: new Date('2026-11-17T23:00:00Z'), endAt: new Date('2026-11-18T00:00:00Z'), data: {} },
    { source: 's', kind: 'k', externalId: 'instant', startAt: new Date('2026-11-18T00:00:00Z'), data: {} },
  ])
  const next = await listEvents(db, { from: new Date('2026-11-18Z'), to: new Date('2026-11-19Z') })
  expect(next.map(e => e.externalId)).toEqual(['instant'])
})

const p = (origin: Play['origin'], endIso: string, uri = 'spotify:track:A', ms = 60_000): Play =>
  ({ origin, uri, type: 'track', name: 'n', artists: [], album: null, endAt: new Date(endIso), msPlayed: ms })

test('#2 a short song replayed back to back is two plays, not one', () => {
  const r = reconcilePlays([], [p('history', '2026-11-17T10:01:00Z'), p('history', '2026-11-17T10:02:00Z')])
  expect(r.save).toHaveLength(2)
  // …but the same history row twice (overlapping export files) is still one play
  expect(reconcilePlays([], [p('history', '2026-11-17T10:01:00Z'), p('history', '2026-11-17T10:01:00Z')]).save).toHaveLength(1)
  // …and across origins the 90 s matching still applies
  expect(reconcilePlays([], [p('live', '2026-11-17T10:01:30Z'), p('history', '2026-11-17T10:01:00Z')]).save.map(x => x.origin)).toEqual(['history'])
})

test('#3 local files get the same id live, in recently-played and in the export', async () => {
  const fetch = fakeFetch({ 'currently-playing': { is_playing: true, progress_ms: 1000, item: { uri: 'spotify:local:Local+Artist:Album:My+Local+Song:200', type: 'track', name: 'My Local Song', duration_ms: 200000, artists: [{ uri: '', name: 'Local Artist' }], album: { name: 'Album' } } } })
  const live = await spotifyClient('tok', fetch).currentlyPlaying()
  expect(live!.uri).toBe('local:My Local Song:Local Artist')
  const [recent] = recentToPlays([{ played_at: '2026-11-17T10:00:00Z', track: { uri: 'spotify:local:Local+Artist:Album:My+Local+Song:200', name: 'My Local Song', duration_ms: 200000, artists: [{ uri: '', name: 'Local Artist' }] } }])
  expect(recent.uri).toBe('local:My Local Song:Local Artist')
  expect(recent.type).toBe('local')
})

test('#5 a rate-limited library endpoint is skipped, the rest still stored', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  const fetch = fakeFetch({ '/me/top/artists': { status: 429 }, '/me/top/tracks': { items: [], next: null }, '/me/tracks': { items: [], next: null }, '/me/playlists': { items: [], next: null }, '/me/following': { artists: { items: [], next: null } }, '/me': { id: 'h' } })
  const res = await runJob(db, spotifySnapshot, { fetch })
  expect(res.ok).toBe(true)
  expect(res.stats!.rateLimited).toEqual(['top-artists:short_term', 'top-artists:medium_term', 'top-artists:long_term'])
})

test('#10 saved tracks are stored only when the list changed', async () => {
  const db = await createTestDb()
  await connectSpotify(db)
  const routes = { '/me/tracks': { items: [{ added_at: 'x', track: { id: 't1' } }], next: null }, '/me': { status: 403 } }
  await runJob(db, spotifySnapshot, { fetch: fakeFetch(routes), now: () => new Date('2026-11-17T09:00:00Z') })
  const second = await runJob(db, spotifySnapshot, { fetch: fakeFetch(routes), now: () => new Date('2026-11-18T09:00:00Z') })
  expect(second.stats!.unchanged).toEqual(['saved-tracks'])
  const saved = (await db.select().from(snapshot)).filter(s => s.kind === 'saved-tracks')
  expect(saved.map(s => s.takenOn)).toEqual(['2026-11-17'])
})

test('#12 a token response without a refresh token keeps the previous one', async () => {
  const db = await createTestDb()
  const prov = oauthProvider({ name: 'demo', authorizeUrl: 'https://a', tokenUrl: 'https://t/token', scopes: 's', clientAuth: 'body' })
  await setSetting(db, 'demo.client', { clientId: 'c', clientSecret: 's' })
  await setSetting(db, 'demo.token', { refreshToken: 'old-r', accessToken: 'a', expiresAt: 0, scope: '' })
  await prov.exchangeCode(db, 'code', 'http://127.0.0.1:8888/callback', fakeFetch({ '/token': { access_token: 'new-a', expires_in: 3600 } }))
  expect(await getSetting(db, 'demo.token')).toMatchObject({ refreshToken: 'old-r', accessToken: 'new-a' })
})

test('#12 …and with no previous one the exchange fails clearly', async () => {
  const db = await createTestDb()
  const prov = oauthProvider({ name: 'demo2', authorizeUrl: 'https://a', tokenUrl: 'https://t/token', scopes: 's', clientAuth: 'body' })
  await setSetting(db, 'demo2.client', { clientId: 'c', clientSecret: 's' })
  await expect(prov.exchangeCode(db, 'code', 'r', fakeFetch({ '/token': { access_token: 'a', expires_in: 3600 } }))).rejects.toThrow('no refresh token')
})
