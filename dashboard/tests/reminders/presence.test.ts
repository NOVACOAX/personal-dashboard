import type { Db } from '../../server/db/client'
import { deviceToken, presence } from '../../server/db/schema'
import { setDeviceKind } from '../../server/reminders/devices'
import { presenceSpans } from '../../server/reminders/presence'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

const NOW = new Date('2026-12-01T14:00:00+03:00')
const ingest = (body: unknown, device?: { id: number, name: string }) =>
  callRoute<{ ok: true }>('../../server/api/ingest/presence.post.ts', { params: {}, body, context: device ? { device } : {} })

let mac: number, phone: number
beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  db = await createTestDb()
  const rows = await db.insert(deviceToken).values([{ name: 'MacBook', tokenHash: 'h1' }, { name: 'Phone', tokenHash: 'h2' }]).returning()
  ;[mac, phone] = rows.map(r => r.id) as [number, number]
})
afterEach(() => vi.useRealTimers())

test('ingest stores a ping for the token', async () => {
  expect(await ingest({ at: '2026-12-01T13:59:30+03:00', idleSec: 12, video: true }, { id: mac, name: 'MacBook' })).toEqual({ ok: true })
  const rows = await db.select().from(presence)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ deviceTokenId: mac, at: new Date('2026-12-01T10:59:30Z'), idleSec: 12, video: true })
})

test('rejects a session (401)', async () => {
  expect(await statusOf(ingest({ at: NOW.toISOString(), idleSec: 0, video: false }))).toBe(401)
})

test('rejects at 10 min in the future', async () => {
  expect(await statusOf(ingest({ at: '2026-12-01T14:10:00+03:00', idleSec: 0, video: false }, { id: phone, name: 'Phone' }))).toBe(400)
  expect(await statusOf(ingest({ at: '2026-12-01T14:04:00+03:00', idleSec: 0, video: false }, { id: phone, name: 'Phone' }))).toBe(200)
})

test('rejects a bad body (400): no offset, idle out of range, missing video', async () => {
  const d = { id: phone, name: 'Phone' }
  expect(await statusOf(ingest({ at: '2026-12-01T13:59:00', idleSec: 0, video: false }, d))).toBe(400)
  expect(await statusOf(ingest({ at: NOW.toISOString(), idleSec: 90000, video: false }, d))).toBe(400)
  expect(await statusOf(ingest({ at: NOW.toISOString(), idleSec: 0 }, d))).toBe(400)
})

test('kind comes from reminder_device, body kind ignored', async () => {
  await setDeviceKind(db, phone, 'android')
  await ingest({ at: '2026-12-01T13:59:00+03:00', idleSec: 0, video: false, kind: 'mac' }, { id: phone, name: 'Phone' })
  // A device without a kind is stored, but gives no span.
  await ingest({ at: '2026-12-01T13:59:00+03:00', idleSec: 0, video: false }, { id: mac, name: 'MacBook' })
  expect(await db.select().from(presence)).toHaveLength(2)
  const spans = await presenceSpans(db, new Date('2026-12-01T13:00:00+03:00'), NOW)
  expect(spans).toEqual([{ kind: 'android', start: new Date('2026-12-01T10:58:00Z'), end: new Date('2026-12-01T10:59:00Z') }])
})

test('an idle ping (idleSec ≥ 120) is no use', async () => {
  await setDeviceKind(db, mac, 'mac')
  await ingest({ at: '2026-12-01T13:59:00+03:00', idleSec: 300, video: false }, { id: mac, name: 'MacBook' })
  expect(await presenceSpans(db, new Date('2026-12-01T13:00:00+03:00'), NOW)).toEqual([])
})

test('macVideoNow: the newest Mac ping under 2 min old decides', async () => {
  const { macVideoNow } = await import('../../server/reminders/presence')
  await setDeviceKind(db, mac, 'mac')
  const d = { id: mac, name: 'MacBook' }
  await ingest({ at: '2026-12-01T13:58:30+03:00', idleSec: 0, video: true }, d)
  await ingest({ at: '2026-12-01T13:59:30+03:00', idleSec: 0, video: false }, d)
  expect(await macVideoNow(db, NOW)).toBe(false)
  await ingest({ at: '2026-12-01T13:59:50+03:00', idleSec: 0, video: true }, d)
  expect(await macVideoNow(db, NOW)).toBe(true)
  expect(await macVideoNow(db, new Date('2026-12-01T14:05:00+03:00'))).toBe(false)
})

test('stores listening when sent, null when left out', async () => {
  await ingest({ at: '2026-12-01T13:59:00+03:00', idleSec: 0, video: false, listening: true }, { id: mac, name: 'MacBook' })
  await ingest({ at: '2026-12-01T13:59:30+03:00', idleSec: 0, video: false }, { id: phone, name: 'Phone' })
  const rows = await db.select().from(presence).orderBy(presence.at)
  expect(rows.map(r => r.listening)).toEqual([true, null])
  expect(await statusOf(ingest({ at: NOW.toISOString(), idleSec: 0, video: false, listening: 'yes' }, { id: mac, name: 'MacBook' }))).toBe(400)
})

test('macListeningNow is true only when the newest Mac ping under 2 min old says listening: true', async () => {
  const { macListeningNow } = await import('../../server/reminders/presence')
  await setDeviceKind(db, mac, 'mac')
  await setDeviceKind(db, phone, 'android')
  const ping = (id: number, secAgo: number, listening: boolean | null) =>
    db.insert(presence).values({ deviceTokenId: id, at: new Date(NOW.getTime() - secAgo * 1000), idleSec: 0, video: false, listening })

  expect(await macListeningNow(db, NOW)).toBe(false)
  await ping(mac, 30, true)
  expect(await macListeningNow(db, NOW)).toBe(true)

  // The newest says false, an older one said true.
  await ping(mac, 10, false)
  expect(await macListeningNow(db, NOW)).toBe(false)

  await db.delete(presence)
  await ping(mac, 180, true)
  expect(await macListeningNow(db, NOW)).toBe(false)

  await db.delete(presence)
  await ping(phone, 10, true)
  expect(await macListeningNow(db, NOW)).toBe(false)

  // An older client that leaves the field out reads as not listening.
  await db.delete(presence)
  await ping(mac, 10, null)
  expect(await macListeningNow(db, NOW)).toBe(false)
})
