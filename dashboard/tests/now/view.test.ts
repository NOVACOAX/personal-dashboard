import { createTestDb } from '../helpers/db'
import { setSetting } from '../../server/settings/store'
import { forgetExcluded } from '../../server/sources/jellyfin/excluded'
import { buildNow, isFresh } from '../../server/now/view'
import { nowFromSpotify } from '../../server/sources/spotify/now'
import type { Sample } from '../../server/sources/spotify/live'
import type { NowItem } from '../../shared/types/now'

const NOW = new Date('2026-11-21T18:00:00Z')
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString()
const sample: Sample = {
  isPlaying: true, progressMs: 30_000, uri: 'spotify:track:T1', type: 'track', name: 'Song', durationMs: 200_000,
  artists: [{ uri: 'a', name: 'A' }, { uri: 'b', name: 'B' }], album: 'Album', deviceType: 'Computer', deviceName: 'The user’s MacBook',
  art: { albumId: 'AL1', albumImage: 'https://i.scdn.co/x', artistIds: [], context: null },
}
const jf = (kind: NowItem['kind'], min = 1): NowItem => ({
  source: 'jellyfin', kind, title: kind, subtitle: null, image: null, isPlaying: true, progressMs: 0, durationMs: null,
  device: 'TV', client: 'Android TV', sampledAt: ago(min), link: null,
})

test('nothing sampled yet → empty parts', async () => {
  const db = await createTestDb()
  expect(await buildNow(db, NOW)).toEqual({ music: [], watching: [], at: NOW.toISOString() })
})

test('a Spotify sample 2 min old is playing now; 4 min old is not', async () => {
  const db = await createTestDb()
  await setSetting(db, 'spotify.now', { sample, at: ago(2) })
  expect((await buildNow(db, NOW)).music).toMatchObject([{ source: 'spotify', title: 'Song', subtitle: 'A, B', device: 'The user’s MacBook' }])
  await setSetting(db, 'spotify.now', { sample, at: ago(4) })
  expect((await buildNow(db, NOW)).music).toEqual([])
})

test('Jellyfin tracks go to music, the rest to watching', async () => {
  const db = await createTestDb()
  await setSetting(db, 'jellyfin.now', { items: [jf('track'), jf('episode'), jf('film'), jf('tv'), jf('other'), jf('episode', 5)], at: ago(1) })
  const v = await buildNow(db, NOW)
  expect(v.music.map(i => i.kind)).toEqual(['track'])
  expect(v.watching.map(i => i.kind)).toEqual(['episode', 'film', 'tv', 'other'])
})

test('a stored value of the wrong shape reads as nothing playing', async () => {
  const db = await createTestDb()
  await setSetting(db, 'spotify.now', 'junk')
  await setSetting(db, 'jellyfin.now', { items: 'junk' })
  expect(await buildNow(db, NOW)).toEqual({ music: [], watching: [], at: NOW.toISOString() })
})

test('isFresh: within 3 minutes', () => {
  expect(isFresh(jf('tv', 3), NOW)).toBe(true)
  expect(isFresh(jf('tv', 3.1), NOW)).toBe(false)
})

test('nowFromSpotify: links, art, device; nothing playing → null', () => {
  expect(nowFromSpotify({ sample, at: ago(0) })).toEqual({
    source: 'spotify', kind: 'track', title: 'Song', subtitle: 'A, B', image: '/api/images/spotify-album/AL1',
    isPlaying: true, progressMs: 30_000, durationMs: 200_000, device: 'The user’s MacBook', client: 'Spotify',
    sampledAt: ago(0), link: 'https://open.spotify.com/track/T1', pausedSince: null,
  })
  expect(nowFromSpotify({ sample: null, at: ago(0) })).toBeNull()
  expect(nowFromSpotify(null)).toBeNull()
  const local = nowFromSpotify({ sample: { ...sample, uri: 'local:Song:A', deviceName: undefined, art: undefined }, at: ago(0) })
  expect(local).toMatchObject({ link: null, image: null, device: 'Computer' })
  const ep = nowFromSpotify({ sample: { ...sample, type: 'episode', uri: 'spotify:episode:E1', artists: [{ uri: 's', name: 'The Show' }] }, at: ago(0) })
  expect(ep).toMatchObject({ kind: 'episode', subtitle: 'The Show', link: 'https://open.spotify.com/episode/E1' })
})

test('an item paused for over 10 minutes is no longer "now"', async () => {
  const db = await createTestDb()
  const paused = (min: number): NowItem => ({ ...jf('episode'), isPlaying: false, pausedSince: ago(min) })
  await setSetting(db, 'jellyfin.now', { items: [{ ...paused(5), title: 'recent' }, { ...paused(11), title: 'old' }], at: ago(1) })
  expect((await buildNow(db, NOW)).watching.map(i => i.title)).toEqual(['recent'])
  await setSetting(db, 'spotify.now', { sample: { ...sample, isPlaying: false }, at: ago(1), pausedSince: ago(30) })
  expect((await buildNow(db, NOW)).music).toEqual([])
})

test('a trailer playing on the TV is not "now watching"', async () => {
  const db = await createTestDb()
  forgetExcluded()
  await setSetting(db, 'jellyfin.excludedItemIds', { libraries: ['Trailers'], ids: ['trailer1'], at: NOW.toISOString() })
  const trailer = { ...jf('film'), title: 'A trailer', item: { id: 'TRAILER1', type: 'Movie', series: null, season: null, episode: null } }
  const film = { ...jf('film'), title: 'A film', item: { id: 'film1', type: 'Movie', series: null, season: null, episode: null } }
  await setSetting(db, 'jellyfin.now', { items: [trailer, film], at: ago(1) })
  expect((await buildNow(db, NOW)).watching.map(i => i.title)).toEqual(['A film'])
})
