import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { getSetting, setSetting } from '../../../server/settings/store'
import { listEvents } from '../../../server/events/store'
import { snapshot } from '../../../server/db/schema'
import { runJob } from '../../../server/jobs/runner'
import { wakatimeBackfill, wakatimeRecent } from '../../../server/sources/wakatime/jobs'
import durations from '../../fixtures/wakatime/durations.json'
import summaries from '../../fixtures/wakatime/summaries.json'

const now = () => new Date('2026-11-17T12:00:00Z')

test('jobs skip without an API key', async () => {
  const db = await createTestDb()
  expect((await runJob(db, wakatimeRecent, { fetch: fakeFetch({}), now })).stats).toEqual({ skipped: 'no-api-key' })
  expect((await runJob(db, wakatimeBackfill, { fetch: fakeFetch({}), now })).stats).toEqual({ skipped: 'no-api-key' })
})

test('recent job stores snapshots and events for today and yesterday, with basic auth', async () => {
  const db = await createTestDb()
  await setSetting(db, 'wakatime.apiKey', 'k')
  const fetch = fakeFetch({ '/summaries?': summaries, '/durations?date=2026-11-16': durations, '/durations?date=2026-11-17': { data: [] } })
  const res = await runJob(db, wakatimeRecent, { fetch, now })
  expect(res.ok).toBe(true)
  expect(fetch.calls[0].init?.headers).toMatchObject({ Authorization: `Basic ${Buffer.from('k').toString('base64')}` })
  const ev = await listEvents(db, { from: new Date('2026-11-01Z'), to: new Date('2026-12-01Z'), sources: ['wakatime'] })
  expect(ev).toHaveLength(2)
  const kinds = (await db.select().from(snapshot)).map(s => `${s.kind}:${s.takenOn}`).sort()
  expect(kinds).toEqual(['durations:2026-11-16', 'durations:2026-11-17', 'summary:2026-11-16'])
})

test('backfill stops on 402 and marks done; rerun is a no-op', async () => {
  const db = await createTestDb()
  await setSetting(db, 'wakatime.apiKey', 'k')
  const fetch = fakeFetch({
    '/durations?date=2026-11-16': durations,
    '/durations?date=2026-11-15': { status: 402 },
    '/summaries?start=2026-11-16': summaries,
  })
  const first = await runJob(db, wakatimeBackfill, { fetch, now })
  expect(first.ok).toBe(true)
  expect(await getSetting(db, 'wakatime.backfill.done')).toBe(true)
  expect(await getSetting(db, 'wakatime.backfill.oldest')).toBe('2026-11-16')
  expect(await listEvents(db, { from: new Date('2026-11-01Z'), to: new Date('2026-12-01Z') })).toHaveLength(2)
  expect((await runJob(db, wakatimeBackfill, { fetch, now })).stats).toEqual({ skipped: 'already-done' })
})

test('backfill stops after 14 consecutive empty days', async () => {
  const db = await createTestDb()
  await setSetting(db, 'wakatime.apiKey', 'k')
  const fetch = fakeFetch({ '/durations?': { data: [] }, '/summaries?': { data: [] } })
  const res = await runJob(db, wakatimeBackfill, { fetch, now })
  expect(res.stats).toMatchObject({ days: 14, stoppedBecause: 'empty' })
  expect(await getSetting(db, 'wakatime.backfill.done')).toBe(true)
})

test('backfill resumes from the saved oldest day', async () => {
  const db = await createTestDb()
  await setSetting(db, 'wakatime.apiKey', 'k')
  await setSetting(db, 'wakatime.backfill.oldest', '2026-11-10')
  const fetch = fakeFetch({ '/durations?date=2026-11-09': { status: 402 } })
  await runJob(db, wakatimeBackfill, { fetch, now })
  expect(fetch.calls[0].url).toContain('date=2026-11-09')
})

test('recent job removes durations WakaTime no longer reports for that day', async () => {
  const db = await createTestDb()
  await setSetting(db, 'wakatime.apiKey', 'k')
  const day = '2026-11-16'
  await runJob(db, wakatimeRecent, { fetch: fakeFetch({ '/summaries?': summaries, [`/durations?date=${day}`]: durations, '/durations?date=2026-11-17': { data: [] } }), now })
  // WakaTime merged the two durations into one that starts earlier.
  const merged = { data: [{ project: 'project-a', time: 1794899000.0, duration: 3500.0 }] }
  await runJob(db, wakatimeRecent, { fetch: fakeFetch({ '/summaries?': summaries, [`/durations?date=${day}`]: merged, '/durations?date=2026-11-17': { data: [] } }), now })
  const ev = await listEvents(db, { from: new Date('2026-11-01Z'), to: new Date('2026-12-01Z'), sources: ['wakatime'] })
  expect(ev.map(e => e.externalId)).toEqual([`${day}:project-a:1794899000`])
})

test('WakaTime errors carry the reason WakaTime gives', async () => {
  const { wakatimeClient } = await import('../../../server/sources/wakatime/client')
  const client = wakatimeClient('k', fakeFetch({ '/users/current': { status: 403, body: { error: 'Forbidden: key lacks read_stats scope' } } }))
  await expect(client.me()).rejects.toThrow('HTTP 403: Forbidden: key lacks read_stats scope')
})
