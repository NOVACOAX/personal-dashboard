import type { Db } from '../../server/db/client'
import { listEvents } from '../../server/events/store'
import { ingestHealth } from '../../server/health/ingest'
import { buildToday } from '../../server/insights/today'
import { weightSeries } from '../../server/insights/workouts'
import { fromLocal } from '../../server/lib/dates'
import { queryRows } from '../../server/lib/sql'
import { getSetting } from '../../server/settings/store'
import { sql } from 'drizzle-orm'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

const s = (wall: string) => fromLocal(wall).getTime() / 1000
const NOW = new Date('2026-11-22T12:00:00Z')
const payload = (over: Record<string, unknown> = {}) => ({
  appVersion: '1.0.0', sentAt: s('2026-11-22T15:00'),
  device: { id: 'android-1', name: 'android-pixel', platform: 'android' },
  buckets: [
    { metric: 'steps', start: s('2026-11-22T09:00'), bucketSec: 60, value: 100 },
    { metric: 'steps', start: s('2026-11-22T09:01'), bucketSec: 60, value: 50 },
    { metric: 'heart_rate', start: s('2026-11-22T09:00'), bucketSec: 60, value: 92, min: 80, max: 110 },
    { metric: 'distance_m', start: s('2026-11-22T09:00'), bucketSec: 3600, value: 140.5 },
  ],
  samples: [
    { id: 'w1', metric: 'weight_kg', start: s('2026-11-22T07:00'), value: 71.4 },
    { id: 'r1', metric: 'resting_hr', start: s('2026-11-22T06:00'), end: s('2026-11-22T07:00'), value: 54 },
  ],
  workouts: [
    { id: 'x1', start: s('2026-11-22T18:00'), end: s('2026-11-22T18:30'), type: 'running', title: 'Evening run', sourcePackage: 'com.google.android.apps.fitness', kcal: 250, distanceM: 4000, avgHr: 150 },
  ],
  ...over,
})
const count = async (table: 'health_bucket' | 'event') => Number((await queryRows<{ n: number }>(db, sql`select count(*)::int as n from ${sql.raw(table)}`))[0]!.n)

it('rejects a session login without a device token', async () => {
  db = await createTestDb()
  expect(await statusOf(callRoute('../../server/api/ingest/health.post.ts', { params: {}, body: payload(), context: {} }))).toBe(401)
  expect(await statusOf(callRoute('../../server/api/ingest/health.post.ts', { params: {}, body: payload(), context: { session: { user: 'mine' } } }))).toBe(401)
})

it('400s on a malformed upload', async () => {
  db = await createTestDb()
  expect(await statusOf(callRoute('../../server/api/ingest/health.post.ts', { params: {}, body: { device: {} }, context: { device: { id: 1, name: 'android' } } }))).toBe(400)
})

it('accepts an upload with a device token', async () => {
  db = await createTestDb()
  const out = await callRoute('../../server/api/ingest/health.post.ts', { params: {}, body: payload(), context: { device: { id: 1, name: 'android' } } })
  expect(out).toMatchObject({ ok: true, buckets: 4, samples: 2, workouts: 1, droppedOpengym: 0 })
})

it('stores buckets, samples and workouts; re-sending changes nothing', async () => {
  db = await createTestDb()
  await ingestHealth(db, payload(), NOW)
  const first = [await count('health_bucket'), await count('event')]
  await ingestHealth(db, payload(), NOW)
  expect([await count('health_bucket'), await count('event')]).toEqual(first)
  expect(first).toEqual([4, 3])
  const events = await listEvents(db, { from: fromLocal('2026-11-22T00:00'), to: fromLocal('2026-11-23T00:00') })
  expect(events.find(e => e.kind === 'weight')).toMatchObject({ source: 'health', externalId: 'android-1:w1', data: { value: 71.4, metric: 'weight_kg', deviceId: 'android-1' } })
  expect(events.find(e => e.kind === 'resting-hr')).toMatchObject({ endAt: fromLocal('2026-11-22T07:00') })
  expect(events.find(e => e.kind === 'workout')).toMatchObject({
    source: 'health', externalId: 'android-1:x1', device: 'android-pixel',
    data: { type: 'running', title: 'Evening run', kcal: 250, distanceM: 4000, avgHr: 150, deviceId: 'android-1' },
  })
  const devices = await getSetting<Record<string, { lastHealthAt?: string }>>(db, 'app.devices')
  expect(devices!['android-1']!.lastHealthAt).toBe(NOW.toISOString())
})

it('drops workouts written by the openGym app', async () => {
  db = await createTestDb()
  const out = await ingestHealth(db, payload({ workouts: [{ id: 'g', start: s('2026-11-22T09:00'), end: s('2026-11-22T10:00'), type: 'strength', sourcePackage: 'com.OpenGym.app' }] }), NOW)
  expect(out).toMatchObject({ workouts: 0, droppedOpengym: 1 })
  expect((await listEvents(db, { from: fromLocal('2026-11-22T00:00'), to: fromLocal('2026-11-23T00:00') })).filter(e => e.kind === 'workout')).toEqual([])
})

it('rejects buckets of an unknown size', async () => {
  db = await createTestDb()
  await expect(ingestHealth(db, payload({ buckets: [{ metric: 'steps', start: s('2026-11-22T09:00'), bucketSec: 5, value: 1 }] }), NOW)).rejects.toThrow()
})

it('today shows steps as a count, with the 30-day average of days with steps', async () => {
  db = await createTestDb()
  await ingestHealth(db, payload(), NOW)
  await ingestHealth(db, payload({ buckets: [{ metric: 'steps', start: s('2026-11-20T09:00'), bucketSec: 60, value: 300 }], samples: [], workouts: [] }), NOW)
  const today = await buildToday(db, '2026-11-22', new Date('2026-11-22T12:00:00Z'))
  expect(today.tiles.find(t => t.key === 'steps')).toMatchObject({ count: 150, avg30: 300, better: 'more', minutes: null, note: 'android-pixel' })
})

it('today names the share of each phone once there are two', async () => {
  db = await createTestDb()
  await ingestHealth(db, payload(), NOW)
  await ingestHealth(db, payload({ device: { id: 'iphone-1', name: 'iPhone', platform: 'ios' }, buckets: [{ metric: 'steps', start: s('2026-11-22T10:00'), bucketSec: 60, value: 50 }], samples: [], workouts: [] }), NOW)
  const steps = (await buildToday(db, '2026-11-22', new Date('2026-11-22T12:00:00Z'))).tiles.find(t => t.key === 'steps')!
  expect(steps).toMatchObject({ count: 200, note: 'iPhone 25% · Android 75%' })
})

it('today says the steps come with the phone app until any arrive', async () => {
  db = await createTestDb()
  const steps = (await buildToday(db, '2026-11-22', new Date('2026-11-22T12:00:00Z'))).tiles.find(t => t.key === 'steps')!
  expect(steps).toMatchObject({ count: null, avg30: null, note: 'Comes with the phone app' })
})

it('weight falls back to the phone only on days without an openGym weigh-in', async () => {
  db = await createTestDb()
  const { upsertEvents } = await import('../../server/events/store')
  await upsertEvents(db, [{ source: 'opengym', kind: 'weigh-in', startAt: fromLocal('2026-11-21T07:00'), externalId: 'og-w', data: { weight: 72, unit: 'kg' } }])
  await ingestHealth(db, payload({
    buckets: [], workouts: [],
    samples: [
      { id: 'a', metric: 'weight_kg', start: s('2026-11-21T08:00'), value: 70 },
      { id: 'b', metric: 'weight_kg', start: s('2026-11-22T08:00'), value: 71 },
    ],
  }), NOW)
  const w = await weightSeries(db, '2026-11-21', '2026-11-22')
  expect(w.points.map(p => p.weight)).toEqual([72, 71])
})
