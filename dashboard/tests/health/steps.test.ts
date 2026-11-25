import { createTestDb } from '../helpers/db'
import { fromLocal } from '../../server/lib/dates'
import { upsertBuckets } from '../../server/health/store'
import { dailySteps, hourlySteps } from '../../server/health/steps'

const at = (wall: string) => fromLocal(wall)
const steps = (wall: string, value: number) => ({ metric: 'steps', start: at(wall), bucketSec: 60, value })

it('takes the higher device per minute, not the sum', async () => {
  const db = await createTestDb()
  await upsertBuckets(db, 'android-1', [steps('2026-11-22T09:00', 100)])
  await upsertBuckets(db, 'iphone-1', [steps('2026-11-22T09:00', 80), steps('2026-11-22T09:01', 50)])
  expect(await dailySteps(db, '2026-11-22', '2026-11-22')).toEqual([{ date: '2026-11-22', steps: 150, byDevice: { 'android-1': 100, 'iphone-1': 50 } }])
})

it('a re-sent minute replaces, never adds', async () => {
  const db = await createTestDb()
  await upsertBuckets(db, 'android-1', [steps('2026-11-22T09:00', 100)])
  await upsertBuckets(db, 'android-1', [steps('2026-11-22T09:00', 100)])
  expect((await dailySteps(db, '2026-11-22', '2026-11-22'))[0]!.steps).toBe(100)
  await upsertBuckets(db, 'android-1', [steps('2026-11-22T09:00', 120)])
  expect((await dailySteps(db, '2026-11-22', '2026-11-22'))[0]!.steps).toBe(120)
})

it('a tie goes to the lexically first device', async () => {
  const db = await createTestDb()
  await upsertBuckets(db, 'b-phone', [steps('2026-11-22T09:00', 70)])
  await upsertBuckets(db, 'a-phone', [steps('2026-11-22T09:00', 70)])
  expect(await dailySteps(db, '2026-11-22', '2026-11-22')).toEqual([{ date: '2026-11-22', steps: 70, byDevice: { 'a-phone': 70 } }])
})

it('splits days at Nairobi midnight', async () => {
  const db = await createTestDb()
  await upsertBuckets(db, 'android-1', [steps('2026-11-22T23:59', 30), steps('2026-11-23T00:00', 40)])
  expect((await dailySteps(db, '2026-11-22', '2026-11-23')).map(d => [d.date, d.steps])).toEqual([['2026-11-22', 30], ['2026-11-23', 40]])
})

it('fills empty days with 0', async () => {
  const db = await createTestDb()
  await upsertBuckets(db, 'android-1', [steps('2026-11-22T12:00', 500)])
  expect(await dailySteps(db, '2026-11-21', '2026-11-23')).toEqual([
    { date: '2026-11-21', steps: 0, byDevice: {} },
    { date: '2026-11-22', steps: 500, byDevice: { 'android-1': 500 } },
    { date: '2026-11-23', steps: 0, byDevice: {} },
  ])
})

it('only steps count, and other metrics keep their min and max', async () => {
  const db = await createTestDb()
  expect(await upsertBuckets(db, 'android-1', [
    steps('2026-11-22T09:00', 10),
    { metric: 'heart_rate', start: at('2026-11-22T09:00'), bucketSec: 60, value: 72, min: 60, max: 90 },
  ])).toBe(2)
  expect((await dailySteps(db, '2026-11-22', '2026-11-22'))[0]!.steps).toBe(10)
})

it('upserts large batches', async () => {
  const db = await createTestDb()
  const rows = Array.from({ length: 5000 }, (_, i) => ({ metric: 'steps', start: new Date(at('2026-11-22T00:00').getTime() + i * 60_000), bucketSec: 60, value: 1 }))
  expect(await upsertBuckets(db, 'android-1', rows)).toBe(5000)
  const days = await dailySteps(db, '2026-11-22', '2026-11-25')
  expect(days.reduce((n, d) => n + d.steps, 0)).toBe(5000)
})

it('steps by hour take the higher phone each minute, and add up to the day', async () => {
  const db = await createTestDb()
  const run = (start: string, n: number, each: number) => Array.from({ length: n }, (_, i) => ({ metric: 'steps', start: new Date(at(start).getTime() + i * 60_000), bucketSec: 60, value: each }))
  await upsertBuckets(db, 'android-1', run('2026-11-22T09:10', 10, 10)) // 09:10–09:20, 100 steps
  await upsertBuckets(db, 'iphone-1', run('2026-11-22T09:15', 10, 10)) // 09:15–09:25, 100 steps
  await upsertBuckets(db, 'android-1', [steps('2026-11-22T23:59', 7), steps('2026-11-23T00:00', 9)])
  const h = await hourlySteps(db, '2026-11-22')
  expect(h).toHaveLength(24)
  expect(h[9]).toBe(150)
  expect(h[23]).toBe(7)
  expect(h.reduce((a, b) => a + b, 0)).toBe((await dailySteps(db, '2026-11-22', '2026-11-22'))[0]!.steps)
})

it('an empty day has 24 zero hours', async () => {
  const db = await createTestDb()
  expect(await hourlySteps(db, '2026-11-22')).toEqual(Array(24).fill(0))
})
