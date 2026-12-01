import { eq } from 'drizzle-orm'
import type { Db } from '../../server/db/client'
import { deviceToken, reminder } from '../../server/db/schema'
import { verifyAction } from '../../server/reminders/actions'
import { ensureTopic } from '../../server/reminders/devices'
import type { NtfyMessage } from '../../server/reminders/ntfy'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

const sent: NtfyMessage[] = []
let fail: Error | null = null
vi.mock('../../server/reminders/ntfy', async (orig) => {
  const real = await orig<typeof import('../../server/reminders/ntfy')>()
  return {
    ...real,
    publish: async (_cfg: unknown, msg: NtfyMessage) => {
      if (fail) throw fail
      sent.push(msg)
      return { id: `ntfy-${sent.length}` }
    },
  }
})

const KEY = Buffer.alloc(32, 3)
const send = (deviceTokenId: number) => callRoute<{ id: number, sentAt: string }>('../../server/api/reminders/test.post.ts', { params: {}, body: { deviceTokenId } })

let phone: number
beforeEach(async () => {
  sent.length = 0
  fail = null
  vi.stubEnv('NTFY_URL', 'http://ntfy:80')
  vi.stubEnv('NTFY_TOKEN', 'tk_x')
  vi.stubEnv('REMINDER_KEY', KEY.toString('base64'))
  vi.stubEnv('APP_URLS', 'https://dash.example:10000,http://192.168.1.10:8790')
  db = await createTestDb()
  const [t] = await db.insert(deviceToken).values({ name: 'iPhone', tokenHash: 'h1' }).returning()
  phone = t!.id
})
afterEach(() => vi.unstubAllEnvs())

test('test send: publishes to the device topic with a signed It works button', async () => {
  const topic = await ensureTopic(db, phone)
  const res = await send(phone)
  expect(sent).toHaveLength(1)
  const msg = sent[0]!
  expect(msg).toMatchObject({ topic, title: 'Test reminder', priority: 3 })
  expect(msg.message).toMatch(/^Sent at \d\d:\d\d\. Tap "It works" to check the button reaches the dashboard\.$/)
  const [works, open] = msg.actions!
  expect(works).toMatchObject({ action: 'http', label: 'It works', method: 'POST', clear: true })
  const url = new URL(works!.url)
  expect(url.origin + url.pathname).toBe('https://dash.example:10000/api/reminders/act')
  expect(url.searchParams.get('r')).toBe(String(res.id))
  expect(verifyAction(KEY, res.id, url.searchParams.get('a')!, url.searchParams.get('s')!)).toBe(true)
  expect(open).toEqual({ action: 'view', label: 'Open dashboard', url: 'https://dash.example:10000' })
  const [row] = await db.select().from(reminder).where(eq(reminder.id, res.id))
  expect(row).toMatchObject({ kind: 'test', deviceTokenId: phone, topic, title: 'Test reminder', ntfyId: 'ntfy-1', outcome: null })
  expect(res.sentAt).toBe(row!.sentAt.toISOString())
})

test('test send: ntfy down is 502 with the reason, and the row is failed', async () => {
  await ensureTopic(db, phone)
  const { NtfyError } = await import('../../server/reminders/ntfy')
  fail = new NtfyError('ntfy unreachable')
  await expect(send(phone)).rejects.toMatchObject({ statusCode: 502, statusMessage: 'ntfy unreachable' })
  const rows = await db.select().from(reminder)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ outcome: 'failed', ntfyId: null })
  expect(rows[0]!.outcomeAt).toBeInstanceOf(Date)
  const { reminders } = await callRoute<{ reminders: Array<{ error: string | null }> }>('../../server/api/reminders/recent.get.ts', { params: {} })
  expect(reminders[0]!.error).toBe('ntfy unreachable')
})

test('test send: revoked device is 404', async () => {
  await ensureTopic(db, phone)
  await db.update(deviceToken).set({ revokedAt: new Date() })
  expect(await statusOf(send(phone))).toBe(404)
  expect(sent).toHaveLength(0)
  expect(await db.select().from(reminder)).toHaveLength(0)
})

test('test send: a device without a topic is 404', async () => {
  expect(await statusOf(send(phone))).toBe(404)
  expect(sent).toHaveLength(0)
})

test('test send: 503 when not ready', async () => {
  await ensureTopic(db, phone)
  vi.stubEnv('NTFY_TOKEN', '')
  await expect(send(phone)).rejects.toMatchObject({ statusCode: 503, statusMessage: "Reminders aren't set up on the server" })
  expect(sent).toHaveLength(0)
})

test('devices route: lists devices, the ntfy address and whether it is ready', async () => {
  vi.stubEnv('NTFY_PUBLIC_URL', 'https://ntfy.example:10001')
  const res = await callRoute<{ devices: unknown[], ntfyAddress: string, ready: boolean }>('../../server/api/reminders/devices/index.get.ts', { params: {} })
  expect(res).toMatchObject({ ntfyAddress: 'https://ntfy.example:10001', ready: true })
  expect(res.devices).toHaveLength(1)
  vi.stubEnv('REMINDER_KEY', '')
  expect((await callRoute<{ ready: boolean }>('../../server/api/reminders/devices/index.get.ts', { params: {} })).ready).toBe(false)
})

test('topic route: makes and returns the topic; 404 for a revoked device', async () => {
  const route = '../../server/api/reminders/devices/[id]/topic.post.ts'
  const { topic } = await callRoute<{ topic: string }>(route, { params: { id: String(phone) } })
  expect(topic).toMatch(/^pd-iphone-[0-9a-f]{6}$/)
  const [other] = await db.insert(deviceToken).values({ name: 'x', tokenHash: 'h9' }).returning()
  await db.update(deviceToken).set({ revokedAt: new Date() }).where(eq(deviceToken.id, other!.id))
  expect(await statusOf(callRoute(route, { params: { id: String(other!.id) } }))).toBe(404)
  expect(await statusOf(callRoute(route, { params: { id: String(phone) } }))).toBe(200)
})

test('recent route: the last 20 reminders, newest first', async () => {
  await ensureTopic(db, phone)
  for (let i = 0; i < 22; i++) await send(phone)
  const { reminders } = await callRoute<{ reminders: Array<{ id: number, kind: string, deviceTokenId: number, outcome: null }> }>('../../server/api/reminders/recent.get.ts', { params: {} })
  expect(reminders).toHaveLength(20)
  expect(reminders[0]!.id).toBeGreaterThan(reminders[19]!.id)
  expect(Object.keys(reminders[0]!).sort()).toEqual(['deviceTokenId', 'error', 'id', 'kind', 'outcome', 'outcomeAt', 'sentAt', 'title'])
})

test('recent route: overnight checks never push a test out of the list', async () => {
  await ensureTopic(db, phone)
  const { id } = await send(phone)
  await db.insert(reminder).values(Array.from({ length: 25 }, () => ({ kind: 'overnight', deviceTokenId: phone, topic: 't', title: 'Overnight check', message: 'm' })))
  const { reminders } = await callRoute<{ reminders: Array<{ id: number, kind: string }> }>('../../server/api/reminders/recent.get.ts', { params: {} })
  expect(reminders.map(r => r.id)).toContain(id)
  expect(reminders.every(r => r.kind === 'test')).toBe(true)
})

test('kind route: sets the kind; 400 for an unknown kind; 404 for a revoked device', async () => {
  const route = '../../server/api/reminders/devices/[id]/kind.put.ts'
  expect(await callRoute(route, { params: { id: String(phone) }, body: { kind: 'iphone' } })).toEqual({ ok: true })
  const { listReminderDevices } = await import('../../server/reminders/devices')
  expect((await listReminderDevices(db))[0]).toMatchObject({ kind: 'iphone' })
  expect(await callRoute(route, { params: { id: String(phone) }, body: { kind: null } })).toEqual({ ok: true })
  expect((await listReminderDevices(db))[0]!.kind).toBeNull()
  expect(await statusOf(callRoute(route, { params: { id: String(phone) }, body: { kind: 'tv' } }))).not.toBe(200)
  await db.update(deviceToken).set({ revokedAt: new Date() })
  expect(await statusOf(callRoute(route, { params: { id: String(phone) }, body: { kind: 'mac' } }))).toBe(404)
})
