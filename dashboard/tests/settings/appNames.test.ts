import { createTestDb } from '../helpers/db'
import { upsertEvents } from '../../server/events/store'
import { setSetting } from '../../server/settings/store'
import { AppNameBody, listAppNames, loadAppNames, saveAppName } from '../../server/settings/appNames'

const NOW = new Date('2026-11-21T12:00:00Z')
const use = (bundleId: string, platform: string, daysAgo: number, min: number) => ({
  source: 'screentime', kind: 'app', externalId: `${bundleId}:${daysAgo}`,
  startAt: new Date(NOW.getTime() - daysAgo * 86_400_000), endAt: new Date(NOW.getTime() - daysAgo * 86_400_000 + min * 60_000),
  data: { bundleId, platform, deviceId: platform },
})

test('the list shows apps seen in the last 30 days, unnamed first, with their minutes', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [use('com.named', 'ios', 1, 30), use('com.unnamed', 'ios', 2, 5), use('com.handset', 'macos', 3, 10), use('com.old', 'ios', 40, 99)])
  await setSetting(db, 'screentime.appNames', { 'com.named': 'Named', 'com.unnamed': null })
  await saveAppName(db, 'com.handset', 'Mine')
  expect((await listAppNames(db, NOW)).apps).toEqual([
    { id: 'com.unnamed', platform: 'ios', name: null, manual: null, minutes30d: 5 },
    { id: 'com.named', platform: 'ios', name: 'Named', manual: null, minutes30d: 30 },
    { id: 'com.handset', platform: 'macos', name: null, manual: 'Mine', minutes30d: 10 },
  ])
})

test('null clears a hand-set name; the merged names put the hand-set one first', async () => {
  const db = await createTestDb()
  await setSetting(db, 'screentime.appNames', { 'com.x': 'Store X' })
  await saveAppName(db, 'com.x', 'Mine')
  expect((await loadAppNames(db))['com.x']).toBe('Mine')
  await saveAppName(db, 'com.x', null)
  expect((await loadAppNames(db))['com.x']).toBe('Store X')
})

test('a name is 1–80 characters, trimmed; the id is a bundle id', () => {
  expect(AppNameBody.parse({ id: 'com.x', name: '  M-PESA  ' })).toEqual({ id: 'com.x', name: 'M-PESA' })
  expect(AppNameBody.parse({ id: 'com.x', name: null })).toEqual({ id: 'com.x', name: null })
  expect(() => AppNameBody.parse({ id: 'com.x', name: 'x'.repeat(81) })).toThrow()
  expect(() => AppNameBody.parse({ id: 'com.x', name: '   ' })).toThrow()
  expect(() => AppNameBody.parse({ id: 'has space', name: 'X' })).toThrow()
  expect(() => AppNameBody.parse({ id: '__proto__', name: 'X' })).toThrow()
})

test('an app seen on two devices is listed once, under the one it was used on most', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [use('com.both', 'macos', 1, 5), use('com.both', 'ios', 2, 20)])
  expect((await listAppNames(db, NOW)).apps).toEqual([{ id: 'com.both', platform: 'ios', name: null, manual: null, minutes30d: 25 }])
})
