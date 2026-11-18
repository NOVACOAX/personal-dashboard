import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestDb } from '../helpers/db'
import { listEvents, upsertEvents } from '../../server/events/store'
import { runJob } from '../../server/jobs/runner'
import { getSetting } from '../../server/settings/store'
import { setSourceConfig } from '../../server/lib/sourceConfig'
import { jellyfinPlays } from '../../server/sources/jellyfin/jobs'
import { makeOpengymSync } from '../../server/sources/opengym/jobs'
import { immichPrune } from '../../server/sources/immich/jobs'
import { historyToEvents } from '../../server/sources/kavita/map'

const all = { from: new Date('2020-01-01Z'), to: new Date('2030-01-01Z') }

test('Jellyfin: reporting starts at the plugin\'s oldest row, not when the dashboard first asked', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jf', apiKey: 'k', userId: 'a1b2c3d4e5f60718293a4b5c6d7e8f90' })
  const fetch = (async (_: unknown, init?: RequestInit) => {
    const q = JSON.parse(String(init?.body)).CustomQueryString as string
    const body = q.includes('MIN(DateCreated)')
      ? { colums: ['first'], results: [['2026-03-01 20:00:00.0000000']] }
      : { colums: ['rowid'], results: [] }
    return new Response(JSON.stringify(body), { status: 200 })
  }) as typeof globalThis.fetch
  await runJob(db, jellyfinPlays, { fetch, now: () => new Date('2026-11-18T09:00:00Z') })
  expect(await getSetting(db, 'jellyfin.reportingSince')).toBe('2026-03-01T17:00:00.000Z')
})

function ogDir(files: Record<string, object>) {
  const dir = mkdtempSync(join(tmpdir(), 'og-'))
  for (const [name, s] of Object.entries(files)) writeFileSync(join(dir, name), JSON.stringify(s))
  return dir
}
const ogState = (weight: number) => ({ unit: 'kg', _rev: 1, bodyweight: [{ d: '2026-11-17', w: weight, t: Date.parse('2026-11-17T05:00:00Z'), ins: [] }], workouts: [] })

test('openGym: with one profile it is remembered, so a second profile appearing later is never used', async () => {
  const db = await createTestDb()
  const dir = ogDir({ 'state-user.json': ogState(72) })
  const job = makeOpengymSync({ dir, catalogue: {} })
  await runJob(db, job)
  expect(await getSetting(db, 'source.opengym')).toEqual({ file: 'state-user.json' })
  writeFileSync(join(dir, 'state-aaa-guest.json'), JSON.stringify({ ...ogState(95), _rev: 9 }))
  writeFileSync(join(dir, 'state-user.json'), JSON.stringify({ ...ogState(72), _rev: 2 }))
  await runJob(db, job)
  expect((await listEvents(db, all)).map(e => e.data.weight)).toEqual([72])
})

test('openGym: several profiles and none chosen → skip instead of guessing', async () => {
  const db = await createTestDb()
  const job = makeOpengymSync({ dir: ogDir({ 'state-a.json': ogState(70), 'state-b.json': ogState(80) }), catalogue: {} })
  expect((await runJob(db, job)).stats).toEqual({ skipped: 'choose-profile' })
})

test('openGym: the chosen profile disappearing → skip, keep existing data', async () => {
  const db = await createTestDb()
  const dir = ogDir({ 'state-user.json': ogState(72) })
  const job = makeOpengymSync({ dir, catalogue: {} })
  await runJob(db, job)
  const other = makeOpengymSync({ dir: ogDir({ 'state-other.json': ogState(95) }), catalogue: {} })
  expect((await runJob(db, other)).stats).toEqual({ skipped: 'profile-missing' })
  expect((await listEvents(db, all)).map(e => e.data.weight)).toEqual([72])
})

test('Immich: photos deleted in Immich are removed after a full sweep', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'immich', { baseUrl: 'http://im', apiKey: 'k' })
  const ev = (id: string) => ({ source: 'immich', kind: 'photo', externalId: id, startAt: new Date('2026-11-17T07:30:00Z'), data: {} })
  await upsertEvents(db, [ev('keep-1'), ev('gone-1'), ev('keep-2')])
  const fetch = (async (_: unknown, init?: RequestInit) => {
    const page = Number(JSON.parse(String(init?.body)).page)
    const items = page === 1 ? [{ id: 'keep-1' }] : [{ id: 'keep-2' }]
    return new Response(JSON.stringify({ assets: { items, nextPage: page === 1 ? '2' : null } }), { status: 200 })
  }) as typeof globalThis.fetch
  expect((await runJob(db, immichPrune, { fetch })).stats).toMatchObject({ seen: 2, removed: 1 })
  expect((await listEvents(db, all)).map(e => e.externalId).sort()).toEqual(['keep-1', 'keep-2'])
})

test('Immich: an empty sweep (wrong key, empty library) never wipes the timeline', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'immich', { baseUrl: 'http://im', apiKey: 'k' })
  await upsertEvents(db, [{ source: 'immich', kind: 'photo', externalId: 'p', startAt: new Date(), data: {} }])
  const fetch = (async () => new Response(JSON.stringify({ assets: { items: [], nextPage: null } }), { status: 200 })) as typeof globalThis.fetch
  expect((await runJob(db, immichPrune, { fetch })).stats).toMatchObject({ skipped: 'empty-sweep' })
  expect(await listEvents(db, all)).toHaveLength(1)
})

test('Kavita: times without a zone are read as UTC', () => {
  const [e] = historyToEvents([{ sessionId: 1, isGeneratedSession: false, startTimeUtc: '2026-11-17T18:00:00', endTimeUtc: '2026-11-17T18:40:00.123',
    seriesId: 1, seriesName: 'x', seriesFormat: 1, chapters: [], libraryName: 'b', pagesRead: 1, wordsRead: 1, durationSeconds: 1, totalPages: 1 }])
  expect(e.startAt).toEqual(new Date('2026-11-17T18:00:00Z'))
  expect(e.endAt).toEqual(new Date('2026-11-17T18:40:00.123Z'))
})
