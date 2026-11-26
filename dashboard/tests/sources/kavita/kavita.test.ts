import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { listEvents } from '../../../server/events/store'
import { runJob } from '../../../server/jobs/runner'
import { getSetting, setSetting } from '../../../server/settings/store'
import { setSourceConfig } from '../../../server/lib/sourceConfig'
import { kavitaClient } from '../../../server/sources/kavita/client'
import { kavitaBackfill, kavitaReading } from '../../../server/sources/kavita/jobs'
import { historyToEvents } from '../../../server/sources/kavita/map'

const session = (id: number, start = '2026-11-17T18:00:00Z', end = '2026-11-17T18:40:00Z') => ({
  sessionDataIds: [1], sessionId: id, isGeneratedSession: false, startTimeUtc: start, endTimeUtc: end, localDate: '2026-11-17',
  seriesId: 5, seriesName: 'Dune', seriesFormat: 3, chapters: [{ chapterId: 9, title: 'Book One' }], libraryId: 1, libraryName: 'Books',
  pagesRead: 30, wordsRead: 9000, durationSeconds: 2400, totalPages: 600,
})
const cfg = { baseUrl: 'http://kv', apiKey: 'key-123456' }
const LIBS = [{ id: 1, name: 'Books', type: 2 }, { id: 3, name: 'Manga', type: 0 }]
const now = () => new Date('2026-11-18T09:00:00Z')

test('reading sessions map to reading events', () => {
  const [e] = historyToEvents([session(42)])
  expect(e).toMatchObject({
    source: 'kavita', kind: 'reading', externalId: 'session:42:5',
    startAt: new Date('2026-11-17T18:00:00Z'), endAt: new Date('2026-11-17T18:40:00Z'),
    data: { seriesId: 5, seriesName: 'Dune', library: 'Books', pagesRead: 30, wordsRead: 9000, durationSec: 2400, generated: false, medium: 'digital' },
  })
})

test('logs in with the api key, then sends the token as Bearer', async () => {
  const fetch = fakeFetch({ '/api/Plugin/authenticate': { token: 'jwt1' }, '/api/Stats/reading-history': [session(1)] })
  const items = await kavitaClient(cfg, fetch).readingHistory({ start: '2026-11-15', end: '2026-11-18', page: 1 })
  expect(items).toHaveLength(1)
  expect(fetch.calls[0].url).toContain('apiKey=key-123456')
  expect((fetch.calls[1].init!.headers as Record<string, string>).Authorization).toBe('Bearer jwt1')
  expect(fetch.calls[1].url).toContain('TimeZoneId=Africa%2FNairobi')
})

test('401 re-authenticates once then retries', async () => {
  let historyCalls = 0
  const fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/authenticate')) return new Response(JSON.stringify({ token: `jwt${historyCalls}` }), { status: 200 })
    historyCalls++
    return historyCalls === 1 ? new Response('expired', { status: 401 }) : new Response(JSON.stringify([session(2)]), { status: 200 })
  }) as typeof globalThis.fetch
  const items = await kavitaClient(cfg, fetch).readingHistory({ start: '2026-11-15', end: '2026-11-18', page: 1 })
  expect(items).toHaveLength(1)
  expect(historyCalls).toBe(2)
})

test('recent job saves sessions; jobs skip when not configured', async () => {
  const db = await createTestDb()
  expect((await runJob(db, kavitaReading, { fetch: fakeFetch({}), now })).stats).toEqual({ skipped: 'not-configured' })
  await setSourceConfig(db, 'kavita', cfg)
  const fetch = fakeFetch({ '/api/Plugin/authenticate': { token: 't' }, '/api/Library/libraries': LIBS, '/api/Stats/reading-history': [session(1), session(2, '2026-11-16T18:00:00Z', '2026-11-16T19:00:00Z')] })
  expect((await runJob(db, kavitaReading, { fetch, now })).stats).toMatchObject({ saved: 2 })
  expect(await listEvents(db, { from: new Date('2026-11-01Z'), to: new Date('2026-12-01Z') })).toHaveLength(2)
})

test('backfill walks 30-day windows over a year once and marks done', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'kavita', cfg)
  const fetch = fakeFetch({ '/api/Plugin/authenticate': { token: 't' }, '/api/Library/libraries': LIBS, '/api/Stats/reading-history': [] })
  const res = await runJob(db, kavitaBackfill, { fetch, now })
  expect(res.stats).toMatchObject({ windows: 13 })
  const windows = fetch.calls.filter(c => c.url.includes('reading-history')).map(c => new URL(c.url).searchParams.get('StartDate'))
  expect(windows[0]).toBe('2026-10-19')
  expect(await getSetting(db, 'kavita.backfillDone.v2')).toBe(true)
  expect((await runJob(db, kavitaBackfill, { fetch, now })).stats).toEqual({ skipped: 'already-done' })
})

test('a backfill done before the Libraries fix (which fetched nothing) runs once more', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'kavita', cfg)
  await setSetting(db, 'kavita.backfillDone', true)
  const fetch = fakeFetch({ '/api/Plugin/authenticate': { token: 't' }, '/api/Library/libraries': LIBS, '/api/Stats/reading-history': [session(1)] })
  expect((await runJob(db, kavitaBackfill, { fetch, now })).stats).toMatchObject({ windows: 13 })
})

test('reading history asks for every library (Kavita returns nothing without them)', async () => {
  const fetch = fakeFetch({ '/api/Plugin/authenticate': { token: 't' }, '/api/Library/libraries': LIBS, '/api/Stats/reading-history': [session(1)] })
  const items = await kavitaClient({ baseUrl: 'http://kv-libs', apiKey: 'k' }, fetch).readingHistoryAll('2026-11-15', '2026-11-18')
  expect(items).toHaveLength(1)
  const q = new URL(fetch.calls.find(c => c.url.includes('reading-history'))!.url).searchParams
  expect(q.getAll('Libraries')).toEqual(['1', '3'])
  expect(fetch.calls.filter(c => c.url.includes('/api/Library/libraries'))).toHaveLength(1)
})

test('one Kavita session reading two series is two events', () => {
  const events = historyToEvents([session(9), { ...session(9), seriesId: 6, seriesName: 'Piranesi' }])
  expect(events.map(e => e.externalId)).toEqual(['session:9:5', 'session:9:6'])
})

test('the minute job reuses its Kavita login across runs instead of logging in every minute', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'kavita', { baseUrl: 'http://kavita-reuse', apiKey: 'reuse-key' })
  const fetch = fakeFetch({ '/api/Plugin/authenticate': { token: 'jwt' }, '/api/Library/libraries': LIBS, '/api/Stats/reading-history': [] })
  for (let i = 0; i < 3; i++) await runJob(db, kavitaReading, { fetch, now: () => new Date('2026-11-18T10:00:00Z') })
  expect(fetch.calls.filter(c => c.url.includes('/authenticate'))).toHaveLength(1)
})
