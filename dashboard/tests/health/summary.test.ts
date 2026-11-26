import type { Db } from '../../server/db/client'
import { fromLocal } from '../../server/lib/dates'
import { upsertBuckets } from '../../server/health/store'
import { dailySteps } from '../../server/health/steps'
import { upsertEvents } from '../../server/events/store'
import { setSetting } from '../../server/settings/store'
import { healthSummary } from '../../server/health/summary'
import { isPublicApiPath, requiresAuth } from '../../server/auth/public'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

const at = (wall: string) => fromLocal(wall)
const b = (metric: string, wall: string, value: number, bucketSec = 60, min?: number, max?: number) => ({ metric, start: at(wall), bucketSec, value, min, max })
const sample = (id: string, kind: string, wall: string, value: number, deviceId = 'android-1') =>
  ({ source: 'health', kind, startAt: at(wall), device: 'Xiaomi', externalId: `${deviceId}:${id}`, data: { value, deviceId } })
const D = '2026-11-22'
const day = async (date = D) => (await healthSummary(db, date, date, date)).days[0]!

beforeEach(async () => { db = await createTestDb() })

it('steps and their split by phone are dailySteps\' own', async () => {
  await upsertBuckets(db, 'android-1', [b('steps', `${D}T09:00`, 100), b('steps', '2026-11-21T09:00', 10)])
  await upsertBuckets(db, 'iphone-1', [b('steps', `${D}T09:00`, 80), b('steps', `${D}T09:01`, 50)])
  await setSetting(db, 'app.devices', { 'android-1': { name: 'Xiaomi', platform: 'android' }, 'iphone-1': { name: 'iPhone', platform: 'ios' } })
  const s = await healthSummary(db, '2026-11-21', D, D)
  const ds = await dailySteps(db, '2026-11-21', D)
  expect(s.days.map(d => [d.date, d.steps, d.stepsByDevice])).toEqual(ds.map(d => [d.date, d.steps, d.byDevice]))
  expect(s.devices).toEqual([{ id: 'android-1', name: 'Xiaomi' }, { id: 'iphone-1', name: 'iPhone' }])
  expect(s.todayByHour[9]).toBe(150)
  expect(s.todayByHour.length).toBe(24)
})

it('days before any step data have null steps; a quiet day after has 0', async () => {
  await upsertBuckets(db, 'android-1', [b('steps', '2026-11-21T09:00', 10)])
  const s = await healthSummary(db, '2026-11-20', D, D)
  expect(s.days.map(d => d.steps)).toEqual([null, 10, 0])
  expect(s.devices).toEqual([{ id: 'android-1', name: 'android-1' }])
})

it('a phone that sent nothing in the range is not listed', async () => {
  await upsertBuckets(db, 'android-1', [b('steps', `${D}T09:00`, 10)])
  await upsertBuckets(db, 'iphone-1', [b('steps', '2026-11-01T09:00', 10)])
  expect((await healthSummary(db, D, D, D)).devices.map(d => d.id)).toEqual(['android-1'])
})

it('distance and energy take the higher phone each hour, not the sum', async () => {
  await upsertBuckets(db, 'android-1', [b('distance_m', `${D}T09:00`, 1000, 3600), b('active_kcal', `${D}T09:00`, 100, 3600), b('distance_m', `${D}T10:00`, 500, 3600)])
  // The iPhone sends per minute: 09:00 adds up to 1,200 m in the hour, more than the Android's 1,000.
  await upsertBuckets(db, 'iphone-1', [b('distance_m', `${D}T09:00`, 700), b('distance_m', `${D}T09:30`, 500), b('active_kcal', `${D}T09:10`, 60)])
  const d = await day()
  expect(d.distanceKm).toBe(1.7)
  expect(d.activeKcal).toBe(100)
})

it('a day with no heart data gives nulls, not 0', async () => {
  await upsertBuckets(db, 'android-1', [b('steps', `${D}T09:00`, 10)])
  const d = await day()
  expect([d.restingHr, d.hrvMs, d.hrMin, d.hrAvg, d.hrMax, d.distanceKm, d.activeKcal, d.weightKg, d.weightFrom]).toEqual([null, null, null, null, null, null, null, null, null])
})

it('heart rate: min, average and max over the day\'s minutes; resting and HRV the newest sample', async () => {
  await upsertBuckets(db, 'android-1', [b('heart_rate', `${D}T09:00`, 70, 60, 60, 90), b('heart_rate', `${D}T09:01`, 80, 60, 75, 140), b('heart_rate', '2026-11-23T00:01', 50, 60, 40, 55)])
  await upsertBuckets(db, 'iphone-1', [b('heart_rate', `${D}T12:00`, 90)])
  await upsertEvents(db, [sample('r1', 'resting-hr', `${D}T06:00`, 58), sample('r2', 'resting-hr', `${D}T07:00`, 61, 'iphone-1'), sample('h1', 'hrv', `${D}T06:00`, 47.4)])
  const d = await day()
  expect([d.hrMin, d.hrAvg, d.hrMax]).toEqual([60, 80, 140])
  expect([d.restingHr, d.hrvMs]).toEqual([61, 47])
})

it('weight: openGym on a day that has both, the phone on a day with only the phone', async () => {
  await upsertEvents(db, [
    { source: 'opengym', kind: 'weigh-in', startAt: at(`${D}T07:30`), externalId: 'w1', data: { weight: 78.4, unit: 'kg' } },
    sample('wp1', 'weight', `${D}T08:00`, 79),
    sample('wp2', 'weight', '2026-11-23T08:00', 78.9),
  ])
  const s = await healthSummary(db, D, '2026-11-23', '2026-11-23')
  expect(s.days.map(d => [d.weightKg, d.weightFrom])).toEqual([[78.4, 'opengym'], [78.9, 'phone']])
})

it('the route answers a range, and refuses a backwards or too long one with 400', async () => {
  await upsertBuckets(db, 'android-1', [b('steps', `${D}T09:00`, 10)])
  const s = await callRoute<{ days: unknown[] }>('../../server/api/health/summary.get.ts', { params: {}, query: { from: '2026-11-21', to: D } })
  expect(s.days.length).toBe(2)
  expect(await statusOf(callRoute('../../server/api/health/summary.get.ts', { params: {}, query: { from: D, to: '2026-11-21' } }))).toBe(400)
  expect(await statusOf(callRoute('../../server/api/health/summary.get.ts', { params: {}, query: { from: '2025-01-01', to: D } }))).toBe(400)
  expect(await statusOf(callRoute('../../server/api/health/summary.get.ts', { params: {}, query: {} }))).toBe(400)
})

it('/api/health stays public and /api/health/summary needs a login or token', () => {
  expect(isPublicApiPath('/api/health')).toBe(true)
  expect(requiresAuth('/api/health/summary')).toBe(true)
  expect(requiresAuth('/api/health')).toBe(false)
})
