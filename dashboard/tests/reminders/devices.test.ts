import { eq } from 'drizzle-orm'
import type { Db } from '../../server/db/client'
import { deviceToken, reminderDevice, setting } from '../../server/db/schema'
import { ensureTopic, listReminderDevices, setDeviceKind } from '../../server/reminders/devices'
import { getSetting, setSetting } from '../../server/settings/store'
import { createTestDb, createTestDbUpTo } from '../helpers/db'
import { statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))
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

test('lists only non-revoked tokens, with their topics and kinds', async () => {
  const topic = await ensureTopic(db, iphone)
  const list = await listReminderDevices(db)
  expect(list.map(d => d.deviceTokenId).sort()).toEqual([iphone, android].sort())
  expect(list.find(d => d.deviceTokenId === iphone)).toEqual({ deviceTokenId: iphone, name: 'iPhone', topic, kind: null, lastUsedAt: '2026-11-30T10:00:00.000Z', subscribed: false })
  expect(list.find(d => d.deviceTokenId === android)).toMatchObject({ name: 'android', topic: null, kind: null, lastUsedAt: null })
})

test('ensureTopic makes pd-<name>-<6 hex> and keeps it', async () => {
  const t = await ensureTopic(db, iphone)
  expect(t).toMatch(/^pd-iphone-[0-9a-f]{6}$/)
  expect(await ensureTopic(db, iphone)).toBe(t)
  expect(await db.select({ id: reminderDevice.deviceTokenId, topic: reminderDevice.topic }).from(reminderDevice)).toEqual([{ id: iphone, topic: t }])
})

test('ensureTopic twice in parallel keeps both devices', async () => {
  const [a, b] = await Promise.all([ensureTopic(db, iphone), ensureTopic(db, android)])
  const list = await listReminderDevices(db)
  expect(list.find(d => d.deviceTokenId === iphone)!.topic).toBe(a)
  expect(list.find(d => d.deviceTokenId === android)!.topic).toBe(b)
})

test('ensureTopic for one device in parallel gives one topic', async () => {
  const [a, b] = await Promise.all([ensureTopic(db, iphone), ensureTopic(db, iphone)])
  expect(a).toBe(b)
  expect(await db.select().from(reminderDevice)).toHaveLength(1)
})

test('ensureTopic slugs any name and falls back to "device"', async () => {
  const [a, b] = await db.insert(deviceToken).values([{ name: 'Sam’s Mac  Book!', tokenHash: 'h4' }, { name: '✨', tokenHash: 'h5' }]).returning()
  expect(await ensureTopic(db, a!.id)).toMatch(/^pd-sam-s-mac-book-[0-9a-f]{6}$/)
  expect(await ensureTopic(db, b!.id)).toMatch(/^pd-device-[0-9a-f]{6}$/)
})

test('ensureTopic throws 404 for a revoked or missing token', async () => {
  expect(await statusOf(ensureTopic(db, old))).toBe(404)
  expect(await statusOf(ensureTopic(db, 9999))).toBe(404)
  expect(await db.select().from(reminderDevice)).toHaveLength(0)
})

test('a revoked token keeps no topic in the list', async () => {
  await ensureTopic(db, android)
  await db.update(deviceToken).set({ revokedAt: new Date() })
  expect(await listReminderDevices(db)).toEqual([])
})

test('setDeviceKind sets and clears the kind, making the topic if missing', async () => {
  await setDeviceKind(db, android, 'android')
  const d = (await listReminderDevices(db)).find(x => x.deviceTokenId === android)!
  expect(d.kind).toBe('android')
  expect(d.topic).toMatch(/^pd-android-[0-9a-f]{6}$/)
  await setDeviceKind(db, android, null)
  expect((await listReminderDevices(db)).find(x => x.deviceTokenId === android)!.kind).toBeNull()
})

test('setDeviceKind on a revoked token → 404', async () => {
  expect(await statusOf(setDeviceKind(db, old, 'iphone'))).toBe(404)
  expect(await db.select().from(reminderDevice)).toHaveLength(0)
})

describe('migration 0014', () => {
  test('copies topics from the setting and deletes it', async () => {
    const { db: odb, migrateRest } = await createTestDbUpTo(13)
    const [t] = await odb.insert(deviceToken).values({ name: 'Phone', tokenHash: 'x1' }).returning()
    await setSetting(odb, 'reminders.devices', [{ deviceTokenId: t!.id, topic: 'pd-x-abc123' }])
    await setSetting(odb, 'reminders.overnightCheckUntil', '2026-12-01')
    await migrateRest()
    expect(await odb.select({ id: reminderDevice.deviceTokenId, topic: reminderDevice.topic }).from(reminderDevice)).toEqual([{ id: t!.id, topic: 'pd-x-abc123' }])
    expect(await getSetting(odb, 'reminders.devices')).toBeNull()
    expect(await odb.select().from(setting).where(eq(setting.key, 'reminders.overnightCheckUntil'))).toHaveLength(0)
  })

  test('guesses the kind from the token name on copy', async () => {
    const { db: odb, migrateRest } = await createTestDbUpTo(13)
    const toks = await odb.insert(deviceToken).values(['Hearth Android', 'iPhone', 'MacBook', 'tv-box'].map((name, i) => ({ name, tokenHash: `k${i}` }))).returning()
    await setSetting(odb, 'reminders.devices', toks.map((t, i) => ({ deviceTokenId: t.id, topic: `pd-t-00000${i}` })))
    await migrateRest()
    const rows = await odb.select({ id: reminderDevice.deviceTokenId, kind: reminderDevice.kind }).from(reminderDevice).orderBy(reminderDevice.deviceTokenId)
    expect(rows.map(r => r.kind)).toEqual(['android', 'iphone', 'mac', null])
  })

  test('no setting → no rows, no error', async () => {
    const { db: odb, migrateRest } = await createTestDbUpTo(13)
    await migrateRest()
    expect(await odb.select().from(reminderDevice)).toHaveLength(0)
  })
})

describe('the devices list route (build 3)', () => {
  test('a Mac row gains its newest ping time and listening; other kinds get nulls', async () => {
    const { presence } = await import('../../server/db/schema')
    const { callRoute } = await import('../helpers/route')
    const [mac] = await db.insert(deviceToken).values({ name: 'MacBook', tokenHash: 'h4' }).returning()
    await setDeviceKind(db, mac!.id, 'mac')
    await setDeviceKind(db, iphone, 'iphone')
    await db.insert(presence).values([
      { deviceTokenId: mac!.id, at: new Date('2026-12-02T11:04:00Z'), idleSec: 0, video: false, listening: true },
      { deviceTokenId: mac!.id, at: new Date('2026-12-02T11:05:00Z'), idleSec: 0, video: false, listening: false },
      { deviceTokenId: iphone, at: new Date('2026-12-02T11:06:00Z'), idleSec: 0, video: false, listening: null },
    ])
    const res = await callRoute<{ devices: { deviceTokenId: number, lastPingAt: string | null, listening: boolean | null }[] }>(
      '../../server/api/reminders/devices/index.get.ts', { params: {} })
    const byId = Object.fromEntries(res.devices.map(d => [d.deviceTokenId, d]))
    expect(byId[mac!.id]).toMatchObject({ lastPingAt: '2026-12-02T11:05:00.000Z', listening: false })
    expect(byId[iphone]).toMatchObject({ lastPingAt: null, listening: null })
    expect(byId[android]).toMatchObject({ lastPingAt: null, listening: null })
  })

  test('a Mac that never pinged: nulls', async () => {
    const { callRoute } = await import('../helpers/route')
    const [mac] = await db.insert(deviceToken).values({ name: 'MacBook', tokenHash: 'h4' }).returning()
    await setDeviceKind(db, mac!.id, 'mac')
    const res = await callRoute<{ devices: { deviceTokenId: number, lastPingAt: string | null, listening: boolean | null }[] }>(
      '../../server/api/reminders/devices/index.get.ts', { params: {} })
    expect(res.devices.find(d => d.deviceTokenId === mac!.id)).toMatchObject({ lastPingAt: null, listening: null })
  })
})
