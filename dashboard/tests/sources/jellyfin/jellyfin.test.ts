import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { listEvents } from '../../../server/events/store'
import { runJob } from '../../../server/jobs/runner'
import { getSetting, setSetting } from '../../../server/settings/store'
import { setSourceConfig } from '../../../server/lib/sourceConfig'
import { jellyfinPlayedBackfill, jellyfinPlays } from '../../../server/sources/jellyfin/jobs'
import { playedToEvents, reportingRowsToEvents } from '../../../server/sources/jellyfin/map'

const ME = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'
const OTHER = 'ffffffffffffffffffffffffffffffff'
const cols = ['rowid', 'DateCreated', 'UserId', 'ItemId', 'ItemType', 'ItemName', 'PlaybackMethod', 'ClientName', 'DeviceName', 'PlayDuration']
const row = (id: number, user: string, item = 'ep1', at = '2026-11-17 20:00:00.0000000', dur = '1500') =>
  [String(id), at, user, item, 'Episode', 'Show - s01e01 - Pilot', 'DirectPlay', 'Jellyfin Web', 'Chrome', dur]
const items = { Items: [{ Id: 'ep1', Name: 'Pilot', Type: 'Episode', SeriesName: 'Show', ParentIndexNumber: 1, IndexNumber: 1,
  Genres: ['Drama'], ProductionYear: 2020, RunTimeTicks: 18_000_000_000 }] }
const day = { from: new Date('2026-01-01Z'), to: new Date('2027-01-01Z') }

async function setup() {
  const db = await createTestDb()
  await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jf', apiKey: 'k', userId: ME })
  return db
}

test('plays by other Jellyfin users are dropped', () => {
  const ev = reportingRowsToEvents([row(1, ME), row(2, OTHER)].map(r => Object.fromEntries(cols.map((c, i) => [c, r[i]]))), new Map(), ME)
  expect(ev).toHaveLength(1)
})

test('reporting rows map to watch events in Nairobi time with genres from items', () => {
  const byId = new Map(items.Items.map(i => [i.Id, i]))
  const [e] = reportingRowsToEvents([Object.fromEntries(cols.map((c, i) => [c, row(7, ME)[i]]))], byId, ME)
  expect(e).toMatchObject({
    source: 'jellyfin', kind: 'watch', externalId: 'pr:7',
    startAt: new Date('2026-11-17T17:00:00Z'), endAt: new Date('2026-11-17T17:25:00Z'),
    data: { itemId: 'ep1', name: 'Pilot', itemType: 'Episode', series: 'Show', season: 1, episode: 1, genres: ['Drama'],
      year: 2020, client: 'Jellyfin Web', device: 'Chrome', playMethod: 'DirectPlay', durationSec: 1500, runtimeSec: 1800 },
  })
})

test('jobs skip when Jellyfin is not configured', async () => {
  const db = await createTestDb()
  expect((await runJob(db, jellyfinPlays, { fetch: fakeFetch({}) })).stats).toEqual({ skipped: 'not-configured' })
})

test('cursor advances and a re-run adds nothing; API key sent as MediaBrowser token', async () => {
  const db = await setup()
  const fetch = fakeFetch({
    'submit_custom_query': { colums: cols, results: [row(1, ME), row(2, OTHER), row(3, ME, 'ep1', '2026-11-17 21:00:00.0000000')] },
    '/Items?': items,
  })
  const first = await runJob(db, jellyfinPlays, { fetch })
  expect(first.stats).toMatchObject({ rows: 3, saved: 2 })
  expect((fetch.calls[0].init!.headers as Record<string, string>).Authorization).toBe('MediaBrowser Token="k"')
  expect(await getSetting(db, 'jellyfin.reportingCursor')).toBe(3)
  const body = JSON.parse(String(fetch.calls[0].init!.body))
  expect(body.CustomQueryString).toContain('rowid > 0')
  const empty = fakeFetch({ 'submit_custom_query': { colums: cols, results: [] } })
  await runJob(db, jellyfinPlays, { fetch: empty })
  expect(JSON.parse(String(empty.calls[0].init!.body)).CustomQueryString).toContain('rowid > 3')
  expect(await listEvents(db, day)).toHaveLength(2)
})

test('missing plugin is a clean skip', async () => {
  const db = await setup()
  const res = await runJob(db, jellyfinPlays, { fetch: fakeFetch({ 'submit_custom_query': { status: 404 } }) })
  expect(res).toMatchObject({ ok: true, stats: { skipped: 'playback-reporting-not-installed' } })
})

test('first successful reporting query records when reporting started', async () => {
  const db = await setup()
  await runJob(db, jellyfinPlays, { fetch: fakeFetch({ 'submit_custom_query': { colums: cols, results: [] } }), now: () => new Date('2026-11-18T09:00:00Z') })
  expect(await getSetting(db, 'jellyfin.reportingSince')).toBe('2026-11-18T09:00:00.000Z')
})

test('played-flag backfill only covers time before reporting started', async () => {
  const played = [
    { Id: 'm1', Name: 'Old Film', Type: 'Movie', Genres: ['Action'], RunTimeTicks: 72_000_000_000, UserData: { Played: true, PlayCount: 2, LastPlayedDate: '2026-03-01T20:00:00.0000000Z' } },
    { Id: 'm2', Name: 'New Film', Type: 'Movie', Genres: [], RunTimeTicks: 60_000_000_000, UserData: { Played: true, PlayCount: 1, LastPlayedDate: '2026-11-18T20:00:00.0000000Z' } },
  ]
  const ev = playedToEvents(played, new Date('2026-11-18T09:00:00Z'))
  expect(ev).toHaveLength(1)
  expect(ev[0]).toMatchObject({ externalId: 'played:m1', startAt: new Date('2026-03-01T20:00:00Z'), endAt: new Date('2026-03-01T22:00:00Z'),
    data: { origin: 'played-flag', playCount: 2, genres: ['Action'] } })

  const db = await setup()
  await setSetting(db, 'jellyfin.reportingSince', '2026-11-18T09:00:00.000Z')
  const fetch = fakeFetch({ [`/Users/${ME}/Items`]: { Items: played, TotalRecordCount: 2 } })
  expect((await runJob(db, jellyfinPlayedBackfill, { fetch })).stats).toMatchObject({ saved: 1 })
  expect((await runJob(db, jellyfinPlayedBackfill, { fetch })).stats).toEqual({ skipped: 'already-done' })
})

test('audio plays keep their artists and album', () => {
  const song = { Id: 'au1', Name: 'Extravaganza', Type: 'Audio', Artists: ['Sauti Sol'], Album: 'Midnight Train', Genres: ['Afropop'], RunTimeTicks: 2_240_000_000 }
  const [ev] = playedToEvents([{ ...song, UserData: { LastPlayedDate: '2026-11-01T10:00:00Z' } }], new Date('2026-12-01Z'))
  expect(ev.data).toMatchObject({ itemType: 'Audio', artists: ['Sauti Sol'], album: 'Midnight Train' })
  const [film] = playedToEvents([{ Id: 'f1', Name: 'Film', Type: 'Movie', UserData: { LastPlayedDate: '2026-11-01T10:00:00Z' } }], new Date('2026-12-01Z'))
  expect(film.data).not.toHaveProperty('artists')
})
