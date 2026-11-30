// Backlog items 6, 7, 13, 15, 17, 18 (docs/backlog.md).
import { mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import { jobRun } from '../../server/db/schema'
import { listEvents, upsertEvents } from '../../server/events/store'
import { runJob } from '../../server/jobs/runner'
import { getSetting, setSetting } from '../../server/settings/store'
import { setSourceConfig } from '../../server/lib/sourceConfig'
import { jobRunPrune } from '../../server/jobs/prune'
import { isPublicApiPath, requiresAuth } from '../../server/auth/public'
import { mergeSourceConfig } from '../../server/lib/sourceConfig'
import { calendarRecheck } from '../../server/sources/google/jobs'
import { makeOpengymSync } from '../../server/sources/opengym/jobs'
import { ingestWeb } from '../../server/sources/web/ingest'
import { ingestScreentime } from '../../server/sources/screentime/ingest'
import { makeScreentimeAppNames } from '../../server/sources/screentime/names'

const all = { from: new Date('2020-01-01Z'), to: new Date('2030-01-01Z') }

test('#6 old successful job runs are pruned; failures are kept longer', async () => {
  const db = await createTestDb()
  const at = (d: string) => new Date(`2026-${d}T10:00:00Z`)
  await db.insert(jobRun).values([
    { job: 'a', startedAt: at('11-01'), finishedAt: at('11-01'), ok: true },
    { job: 'a', startedAt: at('11-15'), finishedAt: at('11-15'), ok: true },
    { job: 'a', startedAt: at('09-01'), finishedAt: at('09-01'), ok: false, error: 'x' },
    { job: 'a', startedAt: at('07-01'), finishedAt: at('07-01'), ok: false, error: 'y' },
  ])
  const res = await runJob(db, jobRunPrune, { now: () => at('11-18') })
  expect(res.stats).toEqual({ removed: 2 })
  // Only the seeded rows: the prune job's own run is logged at the real clock time.
  expect((await db.select().from(jobRun)).filter(r => r.job === 'a').map(r => r.startedAt.toISOString().slice(5, 10)).sort()).toEqual(['09-01', '11-15'])
})

test('#7 every API route needs a login or token, except health, login and the auth module', () => {
  const root = join(__dirname, '../../server/api')
  const files: string[] = []
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p) } }
  walk(root)
  const paths = files.map(f => `/api/${relative(root, f).replace(/(\/index)?\.(get|post|put|delete)\.ts$/, '').replace(/\[([^\]]+)\]/g, 'x')}`)
  expect(paths.length).toBeGreaterThan(20)
  const open = paths.filter(isPublicApiPath).sort()
  // A reminder button's signed, one-time URL is its own auth; every other reminders route needs a login.
  expect(open).toEqual(['/api/auth/login', '/api/health', '/api/reminders/act'])
  for (const p of ['/api/reminders/test', '/api/reminders/devices', '/api/reminders/devices/1/topic', '/api/reminders/recent']) expect(requiresAuth(p)).toBe(true)
  expect(isPublicApiPath('/api/_auth/session')).toBe(true)
  for (const sneaky of ['/api/healthz', '/api/health/../tokens', '/api/auth/login2', '/API/tokens', '/api/reminders/act/',
    '/api/reminders/actx', '/api/reminders/test', '/api/reminders/devices', '/API/reminders/act']) expect(isPublicApiPath(sneaky)).toBe(false)
})

test('#13 changing a source address forgets the account chosen on the old server', () => {
  expect(mergeSourceConfig({ baseUrl: 'http://a', apiKey: 'k', userId: 'u1' }, { baseUrl: 'http://b', apiKey: 'k2' })).toEqual({ baseUrl: 'http://b', apiKey: 'k2' })
  expect(mergeSourceConfig({ baseUrl: 'http://a', apiKey: 'k', userId: 'u1' }, { baseUrl: 'http://a', apiKey: 'k2' })).toEqual({ baseUrl: 'http://a', apiKey: 'k2', userId: 'u1' })
})

test('#15 weekly calendar recheck fixes older events and drops calendars no longer ticked', async () => {
  const db = await createTestDb()
  await setSetting(db, 'google.client', { clientId: 'c', clientSecret: 's' })
  await setSetting(db, 'google.token', { refreshToken: 'r', accessToken: 'tok', expiresAt: Date.parse('2100-01-01'), scope: '' })
  await setSetting(db, 'google.status', 'connected')
  const ev = (id: string, iso: string) => ({ source: 'calendar', kind: 'calendar', externalId: id, startAt: new Date(iso), data: {} })
  await upsertEvents(db, [ev('work:old-moved', '2026-10-01T10:00:00Z'), ev('gone:x', '2026-10-05T10:00:00Z'), ev('work:keep', '2026-10-10T10:00:00Z')])
  const fetch = fakeFetch({
    '/calendarList': { items: [{ id: 'work', summary: 'Work', selected: true }, { id: 'gone', summary: 'Old', selected: false }] },
    '/calendars/work/events': { items: [{ id: 'keep', start: { dateTime: '2026-10-10T10:00:00Z' }, end: { dateTime: '2026-10-10T11:00:00Z' } }] },
  })
  const res = await runJob(db, calendarRecheck, { fetch, now: () => new Date('2026-11-18T09:00:00Z') })
  expect(res.stats).toMatchObject({ droppedCalendars: 1 })
  expect((await listEvents(db, all)).map(e => e.externalId)).toEqual(['work:keep'])
})

test('#17 openGym can be disconnected', async () => {
  const db = await createTestDb()
  const dir = mkdtempSync(join(tmpdir(), 'og-'))
  writeFileSync(join(dir, 'state-user.json'), JSON.stringify({ unit: 'kg', _rev: 1, bodyweight: [], workouts: [] }))
  await setSourceConfig(db, 'opengym', { disabled: true })
  expect((await runJob(db, makeOpengymSync({ dir, catalogue: {} }))).stats).toEqual({ skipped: 'disconnected' })
})

test('#18a website visits: bad items are skipped, not the whole batch; underscores allowed', async () => {
  const db = await createTestDb()
  const T = Date.parse('2026-11-18T09:00:00Z')
  const res = await ingestWeb(db, 'chrome-mac', { browser: 'Chrome', visits: [
    { domain: 'foo_bar.example.com', start: T, end: T + 10_000 },
    { domain: 'https://bad.example/full/url', start: T, end: T + 10_000 },
    { domain: 'ok.com', start: T, end: T - 1 },
  ] })
  expect(res).toEqual({ ok: true, stored: 1, skipped: 2, videos: 0 })
})

test('#18a screen time: a bad session is skipped, not the whole upload', async () => {
  const db = await createTestDb()
  const res = await ingestScreentime(db, { helperVersion: '1', sentAt: 0, names: {}, devices: [{ id: 'M', name: 'Mac', platform: 'macos', osBuild: null, source: 'k',
    sessions: [{ bundleId: '', start: 1, end: 2 }, { bundleId: 'ok', start: 1_000_000, end: 1_000_060 }] }] })
  expect(res).toEqual({ ok: true, stored: 1, skipped: 1, icons: 0 })
})

test('#18b one failed App Store lookup does not lose the others; progress is saved; lookups are paced', async () => {
  const db = await createTestDb()
  await ingestScreentime(db, { helperVersion: '1', sentAt: 0, names: {}, devices: [{ id: 'P', name: 'iPhone', platform: 'ios', osBuild: null, source: 'biome:App.InFocus',
    sessions: [{ bundleId: 'com.a', start: 1_000_000, end: 1_000_060 }, { bundleId: 'com.b', start: 1_000_100, end: 1_000_160 }] }] })
  const fetch = fakeFetch({ 'bundleId=com.a': { status: 503 }, 'bundleId=com.b': { resultCount: 1, results: [{ trackName: 'B' }] } })
  const waits: number[] = []
  const job = makeScreentimeAppNames({ sleep: async (ms) => { waits.push(ms) } })
  const res = await runJob(db, job, { fetch })
  expect(res.stats).toMatchObject({ looked: 2, found: 1, failed: 1 })
  expect(await getSetting(db, 'screentime.appNames')).toEqual({ 'com.b': 'B' })
  expect(waits.length).toBeGreaterThanOrEqual(1)
  expect(waits[0]).toBeGreaterThanOrEqual(3000)
})
