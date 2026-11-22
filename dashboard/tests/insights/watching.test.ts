import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { setSourceConfig } from '../../server/lib/sourceConfig'
import { setSetting } from '../../server/settings/store'
import { forgetExcluded } from '../../server/sources/jellyfin/excluded'
import { buildContinue, buildFilms, buildHistory, buildWatchingSummary } from '../../server/insights/watching'

let n = 0
/** A Playback Reporting watch starting at `at` (UTC). */
function watch(at: string, min: number, o: { type?: string; name?: string; series?: string | null; seriesId?: string; season?: number; episode?: number; runtimeMin?: number; genres?: string[]; itemId?: string } = {}): NewEvent {
  const start = new Date(at)
  return {
    source: 'jellyfin', kind: 'watch', startAt: start, endAt: new Date(start.getTime() + min * 60_000), externalId: `pr:${n++}`,
    data: {
      itemId: o.itemId ?? `it${n}`, name: o.name ?? 'Thing', itemType: o.type ?? 'Episode', series: o.series ?? null, seriesId: o.seriesId ?? null,
      season: o.season ?? null, episode: o.episode ?? null, genres: o.genres ?? ['Drama'], runtimeSec: (o.runtimeMin ?? min) * 60,
      durationSec: min * 60, client: 'Jellyfin Web', device: 'Chrome',
    },
  }
}
function played(at: string, runtimeMin: number, name: string): NewEvent {
  const start = new Date(at)
  return {
    source: 'jellyfin', kind: 'watch', startAt: start, endAt: new Date(start.getTime() + runtimeMin * 60_000), externalId: `played:${name}`,
    data: { itemId: `p-${name}`, name, itemType: 'Movie', genres: ['Comedy'], runtimeSec: runtimeMin * 60, origin: 'played-flag', playCount: 1 },
  }
}

test('audio is excluded from watching', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [watch('2026-11-10T18:00:00Z', 40), watch('2026-11-10T19:00:00Z', 4, { type: 'Audio' })])
  const s = await buildWatchingSummary(db, '2026-11-01', '2026-11-30')
  expect(s.tiles.minutes.value).toBe(40)
  expect(s.tiles.episodes.value).toBe(1)
  const h = await buildHistory(db, '2026-11-01', '2026-11-30', 1)
  expect(h.total).toBe(1)
})

test('films group by calendar month, newest first, with stopped-partway marked', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    watch('2026-01-14T17:00:00Z', 106, { type: 'Movie', name: 'Past Lives', itemId: 'f1' }),
    watch('2026-11-15T17:00:00Z', 72, { type: 'Movie', name: 'The Holdovers', runtimeMin: 133, itemId: 'f2' }),
    watch('2026-11-14T17:00:00Z', 166, { type: 'Movie', name: 'Dune: Part Two', itemId: 'f3' }),
    watch('2025-12-20T17:00:00Z', 100, { type: 'Movie', name: 'Last year' }),
    watch('2026-11-14T20:00:00Z', 50, { series: 'Severance' }),
  ])
  await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jf', apiKey: 'k', userId: 'u1' })
  // Jellyfin: The Holdovers not played, with no saved position, so Playback Reporting's minutes stand.
  const jf = fakeFetch({ '/Users/u1/Items': { Items: [{ Id: 'f2', Name: 'The Holdovers', Type: 'Movie', UserData: { Played: false, PlaybackPositionTicks: 0 } }] } })
  const months = await buildFilms(db, '2026-01-01', '2026-11-21', jf)
  expect(months).toHaveLength(11)
  expect(months.map(m => m.month)[0]).toBe('2026-11')
  expect(months[10]).toMatchObject({ month: '2026-01', minutes: 106, films: [{ itemId: 'f1', title: 'Past Lives', date: '2026-01-14', runtimeMin: 106, stoppedAtMin: null }] })
  expect(months[0]!.films.map(f => f.title)).toEqual(['Dune: Part Two', 'The Holdovers'])
  expect(months[0]!.films[1]).toMatchObject({ stoppedAtMin: 72, runtimeMin: 133 })
  expect(months[0]!.minutes).toBe(238)
  expect(months[5]).toEqual({ month: '2026-06', films: [], minutes: 0 })
})

test('films follow the range: only watches inside it, one row per month it touches', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    watch('2026-10-10T17:00:00Z', 100, { type: 'Movie', name: 'Too early', itemId: 'e' }),
    watch('2026-10-20T17:00:00Z', 100, { type: 'Movie', name: 'In October', itemId: 'o' }),
    watch('2026-11-02T17:00:00Z', 100, { type: 'Movie', name: 'In November', itemId: 'n' }),
  ])
  const months = await buildFilms(db, '2026-10-15', '2026-11-21')
  expect(months.map(m => m.month)).toEqual(['2026-11', '2026-10'])
  expect(months[1]!.films.map(f => f.title)).toEqual(['In October'])
  expect(months[0]!.films.map(f => f.title)).toEqual(['In November'])
})

test('a range with no films still lists its months, empty', async () => {
  const db = await createTestDb()
  expect(await buildFilms(db, '2026-10-15', '2026-11-21')).toEqual([
    { month: '2026-11', films: [], minutes: 0 },
    { month: '2026-10', films: [], minutes: 0 },
  ])
})

test('marked-as-watched rows have no time and say so', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [played('2026-08-12T09:00:00Z', 110, 'Arcane film'), watch('2026-08-13T18:00:00Z', 45, { series: 'Arcane', name: 'Ep', season: 1, episode: 2, itemId: 'e2' })])
  const h = await buildHistory(db, '2026-08-01', '2026-08-31', 1)
  expect(h.rows).toHaveLength(2)
  expect(h.rows[0]).toMatchObject({ title: 'Arcane', episodeTitle: 'Ep', season: 1, episode: 2, watchedMin: 45, recordedBy: 'Playback Reporting', image: '/api/images/jellyfin/e2' })
  expect(h.rows[0]!.at).toBe('2026-08-13T18:00:00.000Z')
  expect(h.rows[1]).toMatchObject({ at: null, date: '2026-08-12', title: 'Arcane film', episodeTitle: null, watchedMin: null, runtimeMin: 110, recordedBy: 'Marked as watched' })
})

test('usual start is the median start time', async () => {
  const db = await createTestDb()
  // Nairobi is UTC+3: 18:00Z, 18:10Z and 21:00Z start at 21:00, 21:10 and 00:00.
  await upsertEvents(db, [watch('2026-11-10T18:00:00Z', 30), watch('2026-11-11T18:10:00Z', 30), watch('2026-11-12T21:00:00Z', 30), watch('2026-10-12T15:00:00Z', 30)])
  const s = await buildWatchingSummary(db, '2026-11-01', '2026-11-30')
  expect(s.tiles.usualStart).toEqual({ value: '21:10', previous: '18:00' })
  expect(s.perHour[21]).toBe(60)
})

test('a film watched in several sittings in a month is one entry with the sittings added up', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    watch('2026-11-19T09:00:00Z', 2, { type: 'Movie', name: 'Now You See Me 2', runtimeMin: 129, itemId: 'nys' }),
    watch('2026-11-19T10:00:00Z', 11, { type: 'Movie', name: 'Now You See Me 2', runtimeMin: 129, itemId: 'nys' }),
    watch('2026-11-19T11:00:00Z', 12, { type: 'Movie', name: 'Now You See Me 2', runtimeMin: 129, itemId: 'nys' }),
    watch('2026-11-20T18:00:00Z', 120, { type: 'Movie', name: 'Now You See Me 2', runtimeMin: 129, itemId: 'nys' }),
  ])
  const nov = (await buildFilms(db, '2026-11-01', '2026-11-21'))[0]!
  expect(nov.films).toEqual([{ itemId: 'nys', title: 'Now You See Me 2', date: '2026-11-20', runtimeMin: 129, stoppedAtMin: null }])
  expect(nov.minutes).toBe(145)
})

test('four watching types: film, series, TV from Playback Reporting, and no music', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    watch('2026-11-10T17:00:00Z', 100, { type: 'Movie', name: 'Past Lives' }),
    watch('2026-11-10T19:00:00Z', 40, { series: 'Severance' }),
    watch('2026-11-11T17:00:00Z', 60, { type: 'TvChannel', name: 'KTN News', runtimeMin: 0 }),
    watch('2026-11-11T19:00:00Z', 4, { type: 'Audio' }),
  ])
  const s = await buildWatchingSummary(db, '2026-11-09', '2026-11-15')
  expect(s.byKind).toEqual([{ kind: 'film', minutes: 100 }, { kind: 'series', minutes: 40 }, { kind: 'tv', minutes: 60 }, { kind: 'youtube', minutes: 0 }])
  expect(s.perWeek).toEqual([{ weekStart: '2026-11-09', seriesMin: 40, filmMin: 100, tvMin: 60, youtubeMin: 0 }])
  expect(s.tiles.tvMinutes.value).toBe(60)
  expect(s.tiles.youtubeMinutes.value).toBe(0)
  expect(s.tiles.minutes.value).toBe(200)
  const h = await buildHistory(db, '2026-11-09', '2026-11-15', 1)
  expect(h.rows.map(r => r.kind)).toEqual(['tv', 'episode', 'film'])
  expect(h.rows[0]).toMatchObject({ title: 'KTN News' })
})

test('trailers are left out of summary and history', async () => {
  const db = await createTestDb()
  forgetExcluded()
  await setSetting(db, 'jellyfin.excludedItemIds', { libraries: ['Trailers'], ids: ['trailer1'], at: '2026-11-21T00:00:00Z' })
  await upsertEvents(db, [
    watch('2026-11-10T17:00:00Z', 100, { type: 'Movie', name: 'Past Lives', itemId: 'film1' }),
    watch('2026-11-10T20:00:00Z', 2, { type: 'Movie', name: 'Dune trailer', itemId: 'TRAILER-1' }),
  ])
  const s = await buildWatchingSummary(db, '2026-11-09', '2026-11-15')
  expect(s.tiles.minutes.value).toBe(100)
  expect(s.tiles.films.value).toBe(1)
  expect((await buildHistory(db, '2026-11-09', '2026-11-15', 1)).rows.map(r => r.itemId)).toEqual(['film1'])
  expect((await buildFilms(db, '2026-11-09', '2026-11-15'))[0]!.films.map(f => f.itemId)).toEqual(['film1'])
})

describe('YouTube on the Watching page', () => {
  const yt = (id: string, at: string, sec: number, d: Record<string, unknown>): NewEvent => ({
    source: 'youtube', kind: 'watch', startAt: new Date(at), endAt: new Date(Date.parse(at) + sec * 1000), externalId: id, data: { seconds: sec, ...d },
  })
  const seed = () => [
    yt('mac1', '2026-11-10T18:00:00Z', 600, { videoId: 'dQw4w9WgXcQ', title: 'Never Gonna Give You Up', channel: 'Rick Astley', device: 'mac', origin: 'extension', owner: 'mine' }),
    yt('tv1', '2026-11-11T18:00:00Z', 1200, { title: 'Someone else', channel: 'Kids TV', device: 'tv', origin: 'tv', owner: null }),
  ]

  test('owned YouTube counts; unowned TV YouTube is shown as unmatched, not counted', async () => {
    const db = await createTestDb()
    await upsertEvents(db, seed())
    const s = await buildWatchingSummary(db, '2026-11-09', '2026-11-15')
    expect(s.tiles.youtubeMinutes.value).toBe(10)
    expect(s.youtubeUnmatchedMinutes).toBe(20)
    expect(s.tiles.minutes.value).toBe(10)
  })

  test('a history row for the Mac video', async () => {
    const db = await createTestDb()
    await upsertEvents(db, seed())
    const h = await buildHistory(db, '2026-11-09', '2026-11-15', 1)
    expect(h.total).toBe(1)
    expect(h.rows[0]).toMatchObject({
      kind: 'youtube', title: 'Never Gonna Give You Up', episodeTitle: 'Rick Astley · Mac', itemId: 'dQw4w9WgXcQ', watchedMin: 10,
      image: '/api/images/youtube-thumb/dQw4w9WgXcQ', recordedBy: 'Browser extension', link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    })
  })
})

describe("films: complete or stopped is Jellyfin's own state (the user, 2026-11-22)", () => {
  const TICKS = 10_000_000
  // The Fall Guy as Playback Reporting kept it: short pieces of a film the user finished.
  const pieces = () => [84, 226, 216, 113, 42].map((sec, i) => watch(`2026-11-20T${String(19 + Math.floor(i / 3)).padStart(2, '0')}:${String((i * 17) % 60).padStart(2, '0')}:00Z`, sec / 60, { type: 'Movie', name: 'The Fall Guy', runtimeMin: 146, itemId: 'fall' }))
  async function setup(userData: Record<string, unknown> | null) {
    const db = await createTestDb()
    await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jf', apiKey: 'k', userId: 'u1' })
    await upsertEvents(db, pieces())
    const fetch = userData === null
      ? (async () => { throw new TypeError('fetch failed') }) as unknown as typeof globalThis.fetch
      : fakeFetch({ '/Users/u1/Items': { Items: [{ Id: 'fall', Name: 'The Fall Guy', Type: 'Movie', UserData: userData }] } })
    return (await buildFilms(db, '2026-11-01', '2026-11-21', fetch))[0]!.films[0]!
  }

  test('a film Jellyfin marks played is complete, whatever Playback Reporting kept', async () => {
    expect(await setup({ Played: true, PlaybackPositionTicks: 0 })).toMatchObject({ title: 'The Fall Guy', stoppedAtMin: null, runtimeMin: 146 })
  })

  test("a film left partway stops at Jellyfin's saved position", async () => {
    expect(await setup({ Played: false, PlaybackPositionTicks: 72 * 60 * TICKS })).toMatchObject({ stoppedAtMin: 72 })
  })

  test('Jellyfin not answering: no "stopped" claim from the short pieces', async () => {
    expect(await setup(null)).toMatchObject({ stoppedAtMin: null })
  })
})
