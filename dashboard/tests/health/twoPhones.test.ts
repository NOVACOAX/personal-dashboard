import { sql } from 'drizzle-orm'
import type { Db } from '../../server/db/client'
import { ingestHealth } from '../../server/health/ingest'
import { dailySteps } from '../../server/health/steps'
import { buildToday } from '../../server/insights/today'
import { ensureBuiltins, listHabits } from '../../server/habits/store'
import { dayValues } from '../../server/habits/values'
import { fromLocal } from '../../server/lib/dates'
import { queryRows } from '../../server/lib/sql'
import { appExpiry, getAppDevices } from '../../server/settings/appDevices'
import { createTestDb } from '../helpers/db'
import { callRoute } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))
vi.mock('../../server/sources/opengym/read', () => ({ listStateFiles: async () => [] }))

const D = '2026-11-24'
const s = (hm: string) => fromLocal(`${D}T${hm}`).getTime() / 1000
const EXPIRES = s('14:45') + 6 * 86_400 // Mon 30 Nov 14:45
const android = { id: 'android-1', name: 'android', platform: 'android' }
const iphone = { id: 'hearth-ios-1', name: 'iphone', platform: 'ios', appExpiresAt: EXPIRES }
const upload = (device: Record<string, unknown>, steps: [string, number][], over: Record<string, unknown> = {}) => ({
  appVersion: '1.2.0', sentAt: s('12:00'), device,
  buckets: steps.map(([hm, value]) => ({ metric: 'steps', start: s(hm), bucketSec: 60, value })),
  ...over,
})
const NOW = new Date(fromLocal(`${D}T18:00`))

beforeEach(async () => { db = await createTestDb() })

it('two phones: each minute counts the higher phone, the day is not the sum', async () => {
  await ingestHealth(db, upload(android, [['10:00', 30], ['10:01', 0]]), NOW)
  await ingestHealth(db, upload(iphone, [['10:00', 25], ['10:01', 40]]), NOW)
  const [day] = await dailySteps(db, D, D)
  expect(day!.steps).toBe(70)
  const tile = (await buildToday(db, D, NOW)).tiles.find(t => t.key === 'steps')!
  expect(tile.count).toBe(70)
  expect(tile.note).toBe('iPhone 57% · Android 43%')
})

it('the steps habit equals the Today tile with both phones', async () => {
  await ensureBuiltins(db)
  const habit = (await listHabits(db)).find(h => h.key === 'steps')!
  await ingestHealth(db, upload(android, [['08:00', 500], ['08:01', 300], ['17:00', 90]]), NOW)
  await ingestHealth(db, upload(iphone, [['08:00', 450], ['08:01', 320], ['12:30', 1000]]), NOW)
  const tile = (await buildToday(db, D, NOW)).tiles.find(t => t.key === 'steps')!
  expect(tile.count).toBe(500 + 320 + 1000 + 90)
  expect((await dayValues(db, habit, D, D)).get(D)!.value).toBe(tile.count)
})

it('an iOS upload stores the app expiry and the status route reports days left', async () => {
  await ingestHealth(db, upload(iphone, [['10:00', 25]]), NOW)
  expect((await getAppDevices(db))['hearth-ios-1']).toMatchObject({ platform: 'ios', appExpiresAt: new Date(EXPIRES * 1000).toISOString() })
  vi.setSystemTime(new Date((EXPIRES - 1.5 * 86_400) * 1000))
  try {
    const status = await callRoute<{ app: { expiresAt: string; daysLeft: number; warn: boolean } | null }>(
      '../../server/api/app/status.get.ts', { params: {}, query: { deviceId: 'hearth-ios-1' }, context: { device: { id: 1, name: 'iphone' } } })
    expect(status.app).toEqual({ expiresAt: new Date(EXPIRES * 1000).toISOString(), daysLeft: 1, warn: true })
  } finally {
    vi.useRealTimers()
  }
})

it('an Android upload has no expiry, and an older upload without one keeps the stored date', async () => {
  await ingestHealth(db, upload(android, [['10:00', 25]]), NOW)
  expect((await getAppDevices(db))['android-1']!.appExpiresAt).toBeUndefined()
  await ingestHealth(db, upload(iphone, [['10:00', 25]]), NOW)
  await ingestHealth(db, upload({ ...iphone, appExpiresAt: undefined }, [['10:01', 5]]), NOW)
  expect((await getAppDevices(db))['hearth-ios-1']!.appExpiresAt).toBe(new Date(EXPIRES * 1000).toISOString())
})

it('appExpiry counts calendar days left and warns on the 2 days before', () => {
  const exp = fromLocal('2026-11-30T14:45').toISOString()
  expect(appExpiry(exp, fromLocal('2026-11-24T15:00'))).toEqual({ expiresAt: exp, daysLeft: 6, warn: false })
  expect(appExpiry(exp, fromLocal('2026-11-27T23:59'))).toMatchObject({ daysLeft: 3, warn: false })
  expect(appExpiry(exp, fromLocal('2026-11-28T00:01'))).toMatchObject({ daysLeft: 2, warn: true })
  expect(appExpiry(exp, fromLocal('2026-11-29T20:00'))).toMatchObject({ daysLeft: 1, warn: true })
  expect(appExpiry(exp, fromLocal('2026-11-30T09:00'))).toMatchObject({ daysLeft: 0, warn: true })
  expect(appExpiry(exp, fromLocal('2026-12-02T09:00'))).toMatchObject({ daysLeft: 0, warn: true })
  expect(appExpiry(undefined, new Date())).toBeNull()
})

it('re-sending the same iOS chunk changes nothing', async () => {
  const chunk = upload(iphone, [['10:00', 25], ['10:01', 40]], {
    samples: [{ id: 'B7A1-UUID', metric: 'weight_kg', start: s('07:00'), value: 71.4 }],
    workouts: [{ id: 'W1-UUID', start: s('18:00'), end: s('18:30'), type: 'running', sourcePackage: 'com.apple.health', kcal: 250 }],
  })
  await ingestHealth(db, chunk, NOW)
  const count = async () => (await queryRows<{ b: number; e: number }>(db, sql`select (select count(*) from health_bucket)::int as b, (select count(*) from event)::int as e`))[0]
  const before = await count()
  await ingestHealth(db, chunk, NOW)
  expect(await count()).toEqual(before)
  expect(before).toEqual({ b: 2, e: 2 })
  expect((await dailySteps(db, D, D))[0]!.steps).toBe(65)
})

it('Settings lists the phone apps with the iPhone\'s expiry', async () => {
  await ingestHealth(db, upload(android, [['10:00', 25]]), NOW)
  await ingestHealth(db, upload(iphone, [['10:00', 25]]), NOW)
  const status = await callRoute<{ apps: { id: string; name: string; platform: string; lastHealthAt: string | null; expiry: { daysLeft: number } | null }[] }>(
    '../../server/api/settings/status.get.ts', { params: {} })
  expect(status.apps.map(a => [a.id, a.platform, a.expiry === null])).toEqual([['hearth-ios-1', 'ios', false], ['android-1', 'android', true]])
})

it('an upload carrying the same bucket twice (two days\' queries meeting at midnight) stores it once', async () => {
  // Apple Health's statistics for a day also return the bucket that starts at the day's end.
  await ingestHealth(db, upload(iphone, [['00:00', 12], ['00:00', 12], ['00:01', 4]]), NOW)
  const [day] = await dailySteps(db, D, D)
  expect(day!.steps).toBe(16)
})
