import { eq } from 'drizzle-orm'
import type { Db } from '../../server/db/client'
import { deviceToken, reminderDevice } from '../../server/db/schema'
import type { ReminderConfig } from '../../server/reminders/config'
import { ensureTopic } from '../../server/reminders/devices'
import { ensureDeviceAccess } from '../../server/reminders/ntfyAdmin'
import { NtfyError } from '../../server/reminders/ntfy'
import { createTestDb } from '../helpers/db'

let db: Db
let dev: number
let topic: string
const cfg: ReminderConfig = { ntfyUrl: 'http://ntfy:80', ntfyToken: 'tk_pub', key: Buffer.alloc(32, 1), ntfyAdminToken: 'tk_admin', publicUrl: 'https://ntfy.example:10001' }

type Call = { method: string, url: string, body: Record<string, unknown>, auth: string | null }
let calls: Call[] = []
let status = 200
const fakeFetch = (async (url: string, init: RequestInit) => {
  calls.push({ method: init.method!, url, body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get('authorization') })
  if (status !== 200) return new Response('{}', { status })
  const isToken = url.endsWith('/v1/users/tokens')
  return new Response(JSON.stringify(isToken ? { token: 'tk_device', username: 'dev-x' } : { success: true }), { status: 200 })
}) as unknown as typeof fetch

beforeEach(async () => {
  calls = []
  status = 200
  db = await createTestDb()
  const [t] = await db.insert(deviceToken).values({ name: 'MacBook', tokenHash: 'h1' }).returning()
  dev = t!.id
  topic = await ensureTopic(db, dev)
})

test('ensureDeviceAccess makes user, ACL and token once', async () => {
  const a = await ensureDeviceAccess(db, cfg, dev, fakeFetch)
  expect(a).toEqual({ user: `dev-${dev}`, token: 'tk_device' })
  expect(calls.map(c => `${c.method} ${c.url}`)).toEqual([
    'PUT http://ntfy:80/v1/users', 'PUT http://ntfy:80/v1/users/access', 'POST http://ntfy:80/v1/users/tokens',
  ])
  expect(calls.every(c => c.auth === 'Bearer tk_admin')).toBe(true)
  expect(calls[0]!.body).toMatchObject({ username: `dev-${dev}` })
  expect(String(calls[0]!.body.password)).toMatch(/^[0-9a-f]{32,}$/)
  expect(calls[2]!.body).toMatchObject({ username: `dev-${dev}`, expires: 0 })
  const [row] = await db.select().from(reminderDevice).where(eq(reminderDevice.deviceTokenId, dev))
  expect(row).toMatchObject({ ntfyUser: `dev-${dev}`, ntfyToken: 'tk_device' })

  calls = []
  expect(await ensureDeviceAccess(db, cfg, dev, fakeFetch)).toEqual(a)
  expect(calls).toHaveLength(0)
})

test('grants read-only on exactly the device topic', async () => {
  await ensureDeviceAccess(db, cfg, dev, fakeFetch)
  const acl = calls.find(c => c.url.endsWith('/v1/users/access'))!
  expect(acl.body).toEqual({ username: `dev-${dev}`, topic, permission: 'read-only' })
  expect(JSON.stringify(calls.map(c => c.body))).not.toContain('pd-*')
})

test('ntfy refusing is an NtfyError and nothing is stored', async () => {
  status = 403
  await expect(ensureDeviceAccess(db, cfg, dev, fakeFetch)).rejects.toBeInstanceOf(NtfyError)
  const [row] = await db.select().from(reminderDevice).where(eq(reminderDevice.deviceTokenId, dev))
  expect(row).toMatchObject({ ntfyUser: null, ntfyToken: null })
})

test('no admin token is an NtfyError without a request', async () => {
  await expect(ensureDeviceAccess(db, { ...cfg, ntfyAdminToken: null }, dev, fakeFetch)).rejects.toBeInstanceOf(NtfyError)
  expect(calls).toHaveLength(0)
})
