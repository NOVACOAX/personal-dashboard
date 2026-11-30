import type { Db } from '../../server/db/client'
import { deviceToken } from '../../server/db/schema'
import { ensureTopic, listReminderDevices } from '../../server/reminders/devices'
import { getSetting } from '../../server/settings/store'
import { createTestDb } from '../helpers/db'
import { statusOf } from '../helpers/route'

let db: Db
let iphone: number, android: number, old: number
beforeEach(async () => {
  db = await createTestDb()
  const rows = await db.insert(deviceToken).values([
    { name: 'iPhone', tokenHash: 'h1', lastUsedAt: new Date('2026-11-30T10:00:00Z') },
    { name: 'android', tokenHash: 'h2' },
    { name: 'old phone', tokenHash: 'h3', revokedAt: new Date('2026-11-01T00:00:00Z') },
  ]).returning()
  ;[iphone, android, old] = rows.map(r => r.id) as [number, number, number]
})

test('lists only non-revoked tokens, with their topics', async () => {
  const topic = await ensureTopic(db, iphone)
  const list = await listReminderDevices(db)
  expect(list.map(d => d.deviceTokenId).sort()).toEqual([iphone, android].sort())
  expect(list.find(d => d.deviceTokenId === iphone)).toEqual({ deviceTokenId: iphone, name: 'iPhone', topic, lastUsedAt: '2026-11-30T10:00:00.000Z' })
  expect(list.find(d => d.deviceTokenId === android)).toMatchObject({ name: 'android', topic: null, lastUsedAt: null })
})

test('ensureTopic makes pd-<name>-<6 hex> and keeps it', async () => {
  const t = await ensureTopic(db, iphone)
  expect(t).toMatch(/^pd-iphone-[0-9a-f]{6}$/)
  expect(await ensureTopic(db, iphone)).toBe(t)
  expect(await getSetting(db, 'reminders.devices')).toEqual([{ deviceTokenId: iphone, topic: t }])
})

test('ensureTopic slugs any name and falls back to "device"', async () => {
  const [a, b] = await db.insert(deviceToken).values([{ name: 'Hugh’s Mac  Book!', tokenHash: 'h4' }, { name: '✨', tokenHash: 'h5' }]).returning()
  expect(await ensureTopic(db, a!.id)).toMatch(/^pd-hugh-s-mac-book-[0-9a-f]{6}$/)
  expect(await ensureTopic(db, b!.id)).toMatch(/^pd-device-[0-9a-f]{6}$/)
})

test('ensureTopic throws 404 for a revoked or missing token', async () => {
  expect(await statusOf(ensureTopic(db, old))).toBe(404)
  expect(await statusOf(ensureTopic(db, 9999))).toBe(404)
  expect(await getSetting(db, 'reminders.devices')).toBeNull()
})

test('a revoked token keeps no topic in the list', async () => {
  await ensureTopic(db, android)
  await db.update(deviceToken).set({ revokedAt: new Date() })
  expect(await listReminderDevices(db)).toEqual([])
})
