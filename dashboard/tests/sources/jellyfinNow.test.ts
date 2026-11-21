import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import { runJob } from '../../server/jobs/runner'
import { getSetting } from '../../server/settings/store'
import { setSourceConfig } from '../../server/lib/sourceConfig'
import { type JellyfinSession } from '../../server/sources/jellyfin/client'
import { jellyfinNow } from '../../server/sources/jellyfin/jobs'
import { nowFromSessions } from '../../server/sources/jellyfin/now'

const ME = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'
const OTHER = 'ffffffffffffffffffffffffffffffff'
const AT = new Date('2026-11-21T18:00:00Z')
const TV = "Living Room TV"

const myEpisode: JellyfinSession = {
  Id: 's1', UserId: ME, UserName: 'The user', Client: 'Android TV', DeviceName: TV,
  NowPlayingItem: { Id: 'ep5', Name: 'The Return', Type: 'Episode', SeriesName: 'Slow Horses', SeriesId: 'ser1', ParentIndexNumber: 2, IndexNumber: 5, RunTimeTicks: 30_000_000_000 },
  PlayState: { PositionTicks: 6_000_000_000, IsPaused: true },
}
const otherFilm: JellyfinSession = {
  Id: 's2', UserId: OTHER, UserName: 'Sam', Client: 'Android TV', DeviceName: TV,
  NowPlayingItem: { Id: 'm1', Name: 'Some Film', Type: 'Movie', RunTimeTicks: 60_000_000_000 },
  PlayState: { PositionTicks: 100, IsPaused: false },
}
const idle: JellyfinSession = { Id: 's3', UserId: ME, UserName: 'The user', Client: 'Jellyfin Web', DeviceName: 'Chrome' }
const channel: JellyfinSession = {
  Id: 's4', UserId: ME, UserName: 'The user', Client: 'Jellyfin Web', DeviceName: 'Chrome',
  NowPlayingItem: { Id: 'ch1', Name: 'KTN News', Type: 'TvChannel', CurrentProgram: { Name: 'Evening News' } },
  PlayState: { PositionTicks: 1_000_000_000, IsPaused: false },
}

test("the user's paused episode on the TV is one item", () => {
  expect(nowFromSessions([myEpisode], ME, AT, 'http://jf:8096')).toEqual([{
    source: 'jellyfin', kind: 'episode', title: 'The Return', subtitle: 'Slow Horses · S2 E5',
    image: '/api/images/jellyfin/ep5', isPlaying: false, progressMs: 600_000, durationMs: 3_000_000,
    device: TV, client: 'Android TV', sampledAt: AT.toISOString(), link: 'http://jf:8096/web/#/details?id=ep5',
    item: { id: 'ep5', type: 'Episode', series: 'Slow Horses', season: 2, episode: 5 },
  }])
})

test("someone else's film on the shared TV is not the user's", () => {
  expect(nowFromSessions([otherFilm], ME, AT, null)).toEqual([])
})

test('a session with nothing playing is left out', () => {
  expect(nowFromSessions([idle], ME, AT, null)).toEqual([])
})

test('a live TV channel has no duration and names the programme', () => {
  const [item] = nowFromSessions([channel], ME, AT, null)
  expect(item).toMatchObject({ kind: 'tv', title: 'KTN News', subtitle: 'Evening News', durationMs: null, isPlaying: true, link: null })
})

test('item types map to kinds', () => {
  const kind = (Type: string) => nowFromSessions([{ ...myEpisode, NowPlayingItem: { Id: 'x', Name: 'x', Type } }], ME, AT, null)[0].kind
  expect(['Audio', 'Episode', 'Movie', 'TvChannel', 'Program', 'Recording', 'LiveTvProgram', 'Trailer'].map(kind))
    .toEqual(['track', 'episode', 'film', 'tv', 'tv', 'tv', 'tv', 'other'])
})

test('a track names its artists and uses the album art', () => {
  const [item] = nowFromSessions([{ ...myEpisode, NowPlayingItem: { Id: 't1', Name: 'Song', Type: 'Audio', Artists: ['A', 'B'], AlbumId: 'al1', RunTimeTicks: 1_800_000_000 } }], ME, AT, null)
  expect(item).toMatchObject({ kind: 'track', subtitle: 'A, B', image: '/api/images/jellyfin/al1', durationMs: 180_000 })
})

test('jellyfin-now saves the items each minute; not configured is skipped', async () => {
  const db = await createTestDb()
  expect((await runJob(db, jellyfinNow, { fetch: fakeFetch({}) })).stats).toEqual({ skipped: 'not-configured' })
  await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jf', apiKey: 'k', userId: ME })
  const fetch = fakeFetch({ '/Sessions?activeWithinSeconds=120': [myEpisode, otherFilm, idle] })
  const res = await runJob(db, jellyfinNow, { fetch, now: () => AT })
  expect(res.stats).toEqual({ sessions: 3, items: 1 })
  expect(await getSetting(db, 'jellyfin.now')).toMatchObject({ at: AT.toISOString(), items: [{ title: 'The Return' }] })
})

test("the user's id is matched however it was typed (dashes, capitals)", () => {
  const dashed = 'A1B2C3D4-E5F6-0718-293A-4B5C6D7E8F90'
  expect(nowFromSessions([myEpisode], dashed, AT, null)).toHaveLength(1)
  expect(nowFromSessions([{ ...myEpisode, UserId: dashed }], ME, AT, null)).toHaveLength(1)
})

test('jellyfin-now remembers since when an item has been paused', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jf', apiKey: 'k', userId: ME })
  const fetch = fakeFetch({ '/Sessions?activeWithinSeconds=120': [myEpisode] })
  await runJob(db, jellyfinNow, { fetch, now: () => AT })
  await runJob(db, jellyfinNow, { fetch, now: () => new Date(AT.getTime() + 60_000) })
  expect(await getSetting(db, 'jellyfin.now')).toMatchObject({ items: [{ isPlaying: false, pausedSince: AT.toISOString() }] })
  const playing = fakeFetch({ '/Sessions?activeWithinSeconds=120': [{ ...myEpisode, PlayState: { PositionTicks: 1, IsPaused: false } }] })
  await runJob(db, jellyfinNow, { fetch: playing, now: () => new Date(AT.getTime() + 120_000) })
  expect(await getSetting(db, 'jellyfin.now')).toMatchObject({ items: [{ isPlaying: true, pausedSince: null }] })
})

test('jellyfin-now keeps the item details and since when it has been playing', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jf', apiKey: 'k', userId: ME })
  const fetch = fakeFetch({ '/Sessions?activeWithinSeconds=120': [myEpisode] })
  await runJob(db, jellyfinNow, { fetch, now: () => AT })
  await runJob(db, jellyfinNow, { fetch, now: () => new Date(AT.getTime() + 60_000) })
  expect(await getSetting(db, 'jellyfin.now')).toMatchObject({ items: [{
    startedAt: AT.toISOString(),
    item: { id: 'ep5', type: 'Episode', series: 'Slow Horses', season: 2, episode: 5 },
  }] })
  const other = fakeFetch({ '/Sessions?activeWithinSeconds=120': [{ ...myEpisode, NowPlayingItem: { ...myEpisode.NowPlayingItem!, Id: 'ep6', Name: 'Next' } }] })
  await runJob(db, jellyfinNow, { fetch: other, now: () => new Date(AT.getTime() + 120_000) })
  expect(await getSetting(db, 'jellyfin.now')).toMatchObject({ items: [{ startedAt: new Date(AT.getTime() + 120_000).toISOString() }] })
})
