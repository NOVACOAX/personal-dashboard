import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { listEvents } from '../../../server/events/store'
import { runJob } from '../../../server/jobs/runner'
import { setSetting } from '../../../server/settings/store'
import { setSourceConfig } from '../../../server/lib/sourceConfig'
import { jellyfinPlays } from '../../../server/sources/jellyfin/jobs'

// Playback Reporting writes a row when playback starts and keeps raising its PlayDuration until it stops.
// These are the real rows for The Fall Guy (finished on the TV, 20–21 Nov 2026; film 8,786 s).
const ME = '5b57c8aa00000000000000000000aaaa'
const cols = ['rowid', 'DateCreated', 'UserId', 'ItemId', 'ItemType', 'ItemName', 'PlaybackMethod', 'ClientName', 'DeviceName', 'PlayDuration']
const fall = (id: number, at: string, dur: number) =>
  [String(id), at, ME, 'c661cc', 'Movie', 'The Fall Guy', 'Transcode (v:h264 a:direct)', 'Jellyfin Android TV', 'Living Room TV', String(dur)]
const items = { Items: [{ Id: 'c661cc', Name: 'The Fall Guy', Type: 'Movie', RunTimeTicks: 87_860_000_000 }] }
const all = { from: new Date('2026-01-01Z'), to: new Date('2027-01-01Z') }
const query = (f: ReturnType<typeof fakeFetch>) =>
  f.calls.filter(c => c.url.includes('submit_custom_query')).map(c => JSON.parse(String(c.init!.body)).CustomQueryString as string)
const reporting = (results: string[][]) => fakeFetch({ 'submit_custom_query': { colums: cols, results }, '/Items?': items })

async function setup() {
  const db = await createTestDb()
  await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jf', apiKey: 'k', userId: ME })
  await setSetting(db, 'jellyfin.reportingSince', '2026-11-18T19:31:28.000Z')
  return db
}
const durations = async (db: Awaited<ReturnType<typeof setup>>) =>
  (await listEvents(db, all)).map(e => [e.externalId, (e.data as { durationSec: number }).durationSec, (e.endAt!.getTime() - e.startAt.getTime()) / 1000])

test('a row read while still playing is read again as it grows (The Fall Guy: 7,974 s, not 681 s)', async () => {
  const db = await setup()
  // 23:00 local, 20 Nov: the first two pieces, the second only 226 s in.
  await runJob(db, jellyfinPlays, {
    fetch: reporting([fall(40, '2026-11-20 22:54:44.0236932', 84), fall(41, '2026-11-20 22:56:21.8104143', 226)]),
    now: () => new Date('2026-11-20T20:00:00Z'),
  })
  // 01:56 local, 21 Nov: the plugin's final rows.
  const later = reporting([
    fall(40, '2026-11-20 22:54:44.0236932', 84), fall(41, '2026-11-20 22:56:21.8104143', 2431),
    fall(42, '2026-11-21 00:22:52.7574394', 216), fall(43, '2026-11-21 00:27:01.6044157', 113), fall(44, '2026-11-21 00:29:32.8572062', 5130),
  ])
  const res = await runJob(db, jellyfinPlays, { fetch: later, now: () => new Date('2026-11-20T22:56:00Z') })
  expect(res.stats).toMatchObject({ rows: 4, saved: 4 }) // 41 grew, 42–44 are new; 40 is unchanged
  // Rows started in the last day are asked for again, not only rows past the cursor.
  expect(query(later)[0]).toMatch(/rowid > 41 OR DateCreated >= '2026-11-20 01:56:00'/)
  expect(await durations(db)).toEqual([
    ['pr:40', 84, 84], ['pr:41', 2431, 2431], ['pr:42', 216, 216], ['pr:43', 113, 113], ['pr:44', 5130, 5130],
  ])
  const total = (await durations(db)).reduce((a, [, d]) => a + Number(d), 0)
  expect(total).toBe(7974)
})

test('unchanged rows in the window cost no item lookup and no writes', async () => {
  const db = await setup()
  const rows = [fall(40, '2026-11-20 22:54:44.0236932', 84)]
  await runJob(db, jellyfinPlays, { fetch: reporting(rows), now: () => new Date('2026-11-20T20:00:00Z') })
  const again = reporting(rows)
  expect((await runJob(db, jellyfinPlays, { fetch: again, now: () => new Date('2026-11-20T20:01:00Z') })).stats).toEqual({ rows: 0, saved: 0 })
  expect(again.calls.some(c => c.url.includes('/Items?'))).toBe(false)
})

test('an install that saved rows before this fix reads every row once more (backfill)', async () => {
  const db = await setup()
  // The old job's state: cursor at the last row, durations frozen at the first read.
  await setSetting(db, 'jellyfin.reportingCursor', 44)
  const fetch = reporting([fall(41, '2026-11-20 22:56:21.8104143', 2431), fall(44, '2026-11-21 00:29:32.8572062', 5130)])
  await runJob(db, jellyfinPlays, { fetch, now: () => new Date('2026-11-22T10:00:00Z') })
  expect(query(fetch)[0]).toContain('rowid > 0 OR')
  expect((await durations(db)).map(([, d]) => d)).toEqual([2431, 5130])
  // After that, the cursor is honoured again.
  const next = reporting([])
  await runJob(db, jellyfinPlays, { fetch: next, now: () => new Date('2026-11-22T10:01:00Z') })
  expect(query(next)[0]).toContain('rowid > 44 OR')
})
