import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { type NewEvent, upsertEvents } from '../../../server/events/store'
import { getSetting, setSetting } from '../../../server/settings/store'
import { snapshot } from '../../../server/db/schema'
import { runJob } from '../../../server/jobs/runner'
import { wakatimeExtras } from '../../../server/sources/wakatime/extras'
import durationsLanguage from '../../fixtures/wakatime/durations-language.json'
import projectSummary from '../../fixtures/wakatime/project-summary.json'

// 15:00 local on 19 Nov: today is the 19th, yesterday the 18th.
const now = () => new Date('2026-11-19T12:00:00Z')

const coding = (date: string, project: string, n = 0): NewEvent => ({
  source: 'wakatime', kind: 'coding', startAt: new Date(`${date}T09:0${n}:00+03:00`), endAt: new Date(`${date}T09:3${n}:00+03:00`),
  externalId: `${date}:${project}:${n}`, data: { project },
})

const snaps = async (db: Awaited<ReturnType<typeof createTestDb>>) =>
  (await db.select().from(snapshot)).map(s => `${s.kind}@${s.takenOn}`).sort()

test('extras store language durations and per-project summaries for active days', async () => {
  const db = await createTestDb()
  await setSetting(db, 'wakatime.apiKey', 'k')
  await upsertEvents(db, [coding('2026-11-18', 'personal-dashboard'), coding('2026-11-18', 'home-server', 1)])
  const fetch = fakeFetch({ 'slice_by=language': durationsLanguage, '/summaries?project=': projectSummary })
  const res = await runJob(db, wakatimeExtras, { fetch, now })
  expect(res.ok).toBe(true)
  expect(res.stats).toMatchObject({ calls: 3, days: 1, projects: 2 })
  expect(await snaps(db)).toEqual(['durations-language@2026-11-18', 'project:home-server@2026-11-18', 'project:personal-dashboard@2026-11-18'])
  const [proj] = (await db.select().from(snapshot)).filter(s => s.kind === 'project:personal-dashboard')
  expect((proj!.data as { entities: unknown[]; branches: unknown[] }).entities).toHaveLength(4)
  // Project names are URL-encoded in the request.
  expect(fetch.calls.some(c => c.url.includes('project=home-server&start=2026-11-18&end=2026-11-18'))).toBe(true)
})

test('project names with spaces and slashes are encoded in the request', async () => {
  const db = await createTestDb()
  await setSetting(db, 'wakatime.apiKey', 'k')
  await upsertEvents(db, [coding('2026-11-19', 'audio/v2 & co')])
  const fetch = fakeFetch({ 'slice_by=language': durationsLanguage, '/summaries?project=': projectSummary })
  await runJob(db, wakatimeExtras, { fetch, now })
  expect(fetch.calls.map(c => c.url)).toContainEqual(expect.stringContaining('project=audio%2Fv2%20%26%20co&'))
  expect(await snaps(db)).toContain('project:audio/v2 & co@2026-11-19')
})

test('backfill stops after 40 calls and resumes from the saved date', async () => {
  const db = await createTestDb()
  await setSetting(db, 'wakatime.apiKey', 'k')
  // 30 active days before yesterday, one project each: 2 calls a day.
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 10, 17 - i)).toISOString().slice(0, 10))
  await upsertEvents(db, days.map(d => coding(d, 'p')))
  const fetch = fakeFetch({ 'slice_by=language': durationsLanguage, '/summaries?project=': projectSummary })
  const first = await runJob(db, wakatimeExtras, { fetch, now })
  expect(first.stats).toMatchObject({ calls: 40, days: 20 })
  expect(fetch.calls).toHaveLength(40)
  expect(await getSetting(db, 'wakatime.extras.oldest')).toBe(days[19])

  const second = await runJob(db, wakatimeExtras, { fetch: fakeFetch({ 'slice_by=language': durationsLanguage, '/summaries?project=': projectSummary }), now })
  expect(second.stats).toMatchObject({ calls: 20, days: 10 })
  expect(await getSetting(db, 'wakatime.extras.oldest')).toBe(days[29])
  expect((await snaps(db)).filter(s => s.startsWith('durations-language'))).toHaveLength(30)
})

test('backfill never goes before the first saved summary day', async () => {
  const db = await createTestDb()
  await setSetting(db, 'wakatime.apiKey', 'k')
  await setSetting(db, 'wakatime.extras.oldest', '2026-01-28')
  await upsertEvents(db, [coding('2026-01-27', 'old')])
  const fetch = fakeFetch({ 'slice_by=language': durationsLanguage, '/summaries?project=': projectSummary })
  const res = await runJob(db, wakatimeExtras, { fetch, now })
  expect(res.stats).toMatchObject({ calls: 0, days: 0 })
  expect(fetch.calls.some(c => c.url.includes('2026-01-27'))).toBe(false)
})

test('extras skip without a token and never throw into the main job', async () => {
  const db = await createTestDb()
  expect((await runJob(db, wakatimeExtras, { fetch: fakeFetch({}), now })).stats).toEqual({ skipped: 'no-api-key' })
  await setSetting(db, 'wakatime.apiKey', 'revoked')
  await upsertEvents(db, [coding('2026-11-19', 'p')])
  const res = await runJob(db, wakatimeExtras, { fetch: fakeFetch({ 'wakatime.com': { status: 403 } }), now })
  expect(res).toEqual({ ok: true, stats: { skipped: 'token-rejected' } })
  const res401 = await runJob(db, wakatimeExtras, { fetch: fakeFetch({ 'wakatime.com': { status: 401 } }), now })
  expect(res401.stats).toEqual({ skipped: 'token-rejected' })
})
