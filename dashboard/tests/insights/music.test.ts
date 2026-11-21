import { createTestDb } from '../helpers/db'
import type { Db } from '../../server/db/client'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { putSnapshot } from '../../server/snapshots/store'
import { buildMusicSummary, buildPlaylists, buildPlays, buildTop } from '../../server/insights/music'
import type { MusicSource } from '../../shared/types/music'

const ALL: MusicSource[] = ['spotify', 'jellyfin', 'youtube']
const FROM = '2026-11-01'
const TO = '2026-11-30'
let n = 0

/** A Spotify play ending at `at` (Nairobi = UTC+3). */
function spotify(at: string, ms: number, o: { track?: string; artist?: string; album?: string; context?: string } = {}): NewEvent {
  const end = new Date(at)
  const track = o.track ?? 'Song'
  const artist = o.artist ?? 'Artist'
  return {
    source: 'spotify', kind: 'play', startAt: new Date(end.getTime() - ms), endAt: end, externalId: `s${n++}`,
    data: {
      origin: 'live', uri: `spotify:track:${track}`, type: 'track', name: track,
      artists: [{ uri: `spotify:artist:${artist}`, name: artist }], album: o.album ?? 'Album', msPlayed: ms,
      albumId: `AL-${o.album ?? 'Album'}`, albumImage: 'https://i.scdn.co/image/x', artistIds: [artist],
      context: o.context ? { type: 'playlist', uri: `spotify:playlist:${o.context}` } : null,
    },
  }
}
function jellyfin(at: string, sec: number, o: { name?: string; artist?: string } = {}): NewEvent {
  const start = new Date(at)
  return {
    source: 'jellyfin', kind: 'watch', startAt: start, endAt: new Date(start.getTime() + sec * 1000), externalId: `j${n++}`,
    data: { itemId: `item${n}`, name: o.name ?? 'Jelly song', itemType: 'Audio', genres: ['Afropop'], artists: [o.artist ?? 'Sauti Sol'], album: 'Midnight Train', durationSec: sec },
  }
}
function youtube(at: string, sec: number | null, o: { title?: string; channel?: string } = {}): NewEvent {
  const start = new Date(at)
  return {
    source: 'youtube', kind: 'play', startAt: start, endAt: sec === null ? null : new Date(start.getTime() + sec * 1000),
    externalId: `y${n++}`, data: { videoId: `v${n}`, title: o.title ?? 'Bad Energy', channel: o.channel ?? 'Bien' },
  }
}

async function seed(db: Db, events: NewEvent[]) {
  await upsertEvents(db, events)
}

test('summary splits minutes by source and compares with the period before', async () => {
  const db = await createTestDb()
  await seed(db, [
    spotify('2026-11-10T09:00:00Z', 30 * 60_000),
    jellyfin('2026-11-10T10:00:00Z', 10 * 60),
    youtube('2026-11-11T10:00:00Z', 5 * 60),
    spotify('2026-10-12T09:00:00Z', 20 * 60_000),
  ])
  const s = await buildMusicSummary(db, FROM, TO, ALL)
  expect(s.bySource).toEqual({ spotify: 30, jellyfin: 10, youtube: 5 })
  expect(s.tiles.minutes).toEqual({ value: 45, previous: 20 })
  expect(s.tiles.plays).toEqual({ value: 3, previous: 1 })
  expect(s.perDay).toHaveLength(30)
  const nov10 = s.perDay.find(d => d.date === '2026-11-10')!
  expect(nov10.bySource).toEqual({ spotify: 30, jellyfin: 10, youtube: 0 })
  // The previous period is 2–31 Oct, so 11 Nov (day 11) lines up with 12 Oct.
  expect(s.perDay.find(d => d.date === '2026-11-11')!.previous).toBe(20)
  // Spotify started 11:30 Nairobi time; Jellyfin (10 Nov) and YouTube (11 Nov) both at 13:00.
  expect(s.perHour[11]).toBe(30)
  expect(s.perHour[13]).toBe(15)

  const onlySpotify = await buildMusicSummary(db, FROM, TO, ['spotify'])
  expect(onlySpotify.tiles.minutes.value).toBe(30)
})

test('skipped share counts Spotify plays under thirty seconds', async () => {
  const db = await createTestDb()
  await seed(db, [
    spotify('2026-11-10T09:00:00Z', 20_000),
    spotify('2026-11-10T09:10:00Z', 200_000),
    spotify('2026-11-10T09:20:00Z', 200_000),
    jellyfin('2026-11-10T10:00:00Z', 10), // ten seconds, but Jellyfin never counts as skipped
  ])
  const s = await buildMusicSummary(db, FROM, TO, ALL)
  expect(s.tiles.skippedPct.value).toBe(25)
  const plays = await buildPlays(db, FROM, TO, ALL, 10)
  expect(plays.filter(p => p.skipped)).toHaveLength(1)
  expect(plays[0].source).toBe('jellyfin') // newest first
})

test('new artists are first played inside the range', async () => {
  const db = await createTestDb()
  await seed(db, [
    spotify('2026-09-01T09:00:00Z', 60_000, { artist: 'Old' }),
    spotify('2026-11-03T09:00:00Z', 60_000, { artist: 'Old' }),
    spotify('2026-11-04T09:00:00Z', 60_000, { artist: 'Fresh' }),
    jellyfin('2026-11-05T09:00:00Z', 60, { artist: 'Also fresh' }),
  ])
  const s = await buildMusicSummary(db, FROM, TO, ALL)
  expect(s.tiles.artists.value).toBe(3)
  expect(s.tiles.newArtists.value).toBe(2)
})

test('playlist plays come from the play context', async () => {
  const db = await createTestDb()
  await putSnapshot(db, { source: 'spotify', kind: 'playlists', takenOn: '2026-11-20', data: [
    { id: 'PL1', name: 'Morning run', tracks: 84, image: 'https://i.scdn.co/image/pl1' },
    { id: 'PL2', name: 'Deep focus', tracks: 212, image: null },
  ] })
  await seed(db, [
    spotify('2026-11-10T09:00:00Z', 60_000, { context: 'PL2' }),
    spotify('2026-11-10T09:05:00Z', 60_000, { context: 'PL2' }),
    spotify('2026-11-10T09:10:00Z', 60_000, { context: 'PL1' }),
    spotify('2026-11-10T09:15:00Z', 60_000),
    spotify('2026-10-10T09:15:00Z', 60_000, { context: 'PL1' }), // outside the range
  ])
  const pl = await buildPlaylists(db, FROM, TO)
  expect(pl.map(p => [p.id, p.playsInRange])).toEqual([['PL2', 2], ['PL1', 1]])
  expect(pl[1]).toMatchObject({ name: 'Morning run', tracks: 84, url: 'https://open.spotify.com/playlist/PL1', image: '/api/images/spotify-playlist/PL1' })
  expect(pl[0].image).toBeNull()
})

test('top tracks rank by plays and show the previous rank', async () => {
  const db = await createTestDb()
  const plays = (track: string, times: number, day: string) =>
    Array.from({ length: times }, (_, i) => spotify(`${day}T0${i}:00:00Z`, 60_000, { track, artist: `${track} artist` }))
  await seed(db, [
    ...plays('A', 3, '2026-11-10'), ...plays('B', 5, '2026-11-11'), ...plays('C', 1, '2026-11-12'),
    ...plays('A', 4, '2026-10-10'), ...plays('B', 1, '2026-10-11'),
  ])
  const top = await buildTop(db, 'tracks', FROM, TO, ALL)
  expect(top.map(t => [t.rank, t.name, t.value, t.previousRank])).toEqual([[1, 'B', 5, 2], [2, 'A', 3, 1], [3, 'C', 1, null]])
  expect(top[0].sub).toBe('B artist · Spotify')
  expect(top[0].image).toBe('/api/images/spotify-album/AL-Album')
})

test('youtube plays without a length count as plays with zero minutes', async () => {
  const db = await createTestDb()
  await seed(db, [youtube('2026-11-10T09:00:00Z', null), youtube('2026-11-10T10:00:00Z', 185)])
  const s = await buildMusicSummary(db, FROM, TO, ['youtube'])
  expect(s.tiles.plays.value).toBe(2)
  expect(s.tiles.minutes.value).toBe(3.1) // 185 s, rounded to a tenth of a minute
  expect(s.youtubeMissingKey).toBe(true)
  const top = await buildTop(db, 'artists', FROM, TO, ['youtube'])
  expect(top[0]).toMatchObject({ name: 'Bien', sub: 'YouTube' })
})

test('a top artist without its own snapshot uses its image from a Spotify top list', async () => {
  const db = await createTestDb()
  await putSnapshot(db, { source: 'spotify', kind: 'top-artists:short_term', takenOn: '2026-11-20', data: [{ id: 'Mumford', name: 'Mumford & Sons', image: 'https://i.scdn.co/image/m' }] })
  await seed(db, [spotify('2026-11-10T09:00:00Z', 60_000, { artist: 'Mumford' }), spotify('2026-11-10T09:05:00Z', 30_000, { artist: 'Nobody' })])
  const top = await buildTop(db, 'artists', FROM, TO, ALL)
  expect(top.map(t => [t.name, t.image])).toEqual([['Mumford', '/api/images/spotify-artist/Mumford'], ['Nobody', null]])
})

test('a music video watched live (youtube/watch, music) counts as a YouTube play', async () => {
  const db = await createTestDb()
  const at = new Date('2026-11-10T09:00:00Z')
  await seed(db, [
    { source: 'youtube', kind: 'watch', startAt: at, endAt: new Date(at.getTime() + 240_000), externalId: 'live1', data: { videoId: 'v1', title: 'Song', channel: 'Bien', seconds: 240, origin: 'extension', owner: 'mine', music: true } },
    { source: 'youtube', kind: 'watch', startAt: at, endAt: new Date(at.getTime() + 600_000), externalId: 'live2', data: { videoId: 'v2', title: 'Talk', channel: 'Pod', seconds: 600, origin: 'extension', owner: 'mine' } },
  ])
  const s = await buildMusicSummary(db, FROM, TO, ['youtube'])
  expect(s.tiles.plays.value).toBe(1)
  expect(s.tiles.minutes.value).toBe(4)
})
