import type { Db } from '../../server/db/client'
import { deviceToken, reminderDevice } from '../../server/db/schema'
import { setDeviceKind } from '../../server/reminders/devices'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))
vi.mock('../../server/reminders/ntfyAdmin', () => ({
  ensureDeviceAccess: async (_db: Db, _cfg: unknown, id: number) => ({ user: `dev-${id}`, token: `tk_dev${id}` }),
}))

const KEY = Buffer.alloc(32, 3)
const me = (device?: { id: number, name: string }) =>
  callRoute<{ ntfyUrl: string, topic: string, token: string }>('../../server/api/reminders/me.get.ts', { params: {}, context: device ? { device } : {} })

let a: number, b: number
beforeEach(async () => {
  vi.stubEnv('NTFY_URL', 'http://ntfy:80')
  vi.stubEnv('NTFY_TOKEN', 'tk_x')
  vi.stubEnv('NTFY_ADMIN_TOKEN', 'tk_admin')
  vi.stubEnv('NTFY_PUBLIC_URL', 'https://ntfy.example:10001')
  vi.stubEnv('REMINDER_KEY', KEY.toString('base64'))
  db = await createTestDb()
  const rows = await db.insert(deviceToken).values([{ name: 'MacBook', tokenHash: 'h1' }, { name: 'Android', tokenHash: 'h2' }]).returning()
  ;[a, b] = rows.map(r => r.id) as [number, number]
})
afterEach(() => vi.unstubAllEnvs())

test('me answers 401 to a session', async () => {
  expect(await statusOf(me())).toBe(401)
})

test('me answers 409 without a kind', async () => {
  await expect(me({ id: a, name: 'MacBook' })).rejects.toMatchObject({ statusCode: 409, statusMessage: "Set this device's kind in Settings › Reminders" })
})

test('me returns topic and token for a device token', async () => {
  await setDeviceKind(db, a, 'mac')
  const res = await me({ id: a, name: 'MacBook' })
  const [row] = await db.select().from(reminderDevice)
  expect(res).toEqual({ ntfyUrl: 'https://ntfy.example:10001', topic: row!.topic, token: `tk_dev${a}` })
})

test('me never returns another device\'s token', async () => {
  await setDeviceKind(db, a, 'mac')
  await setDeviceKind(db, b, 'android')
  const res = await me({ id: b, name: 'Android' })
  expect(res.token).toBe(`tk_dev${b}`)
  expect(res.topic).toMatch(/^pd-android-/)
})

test('me answers 503 without the admin token or public URL', async () => {
  await setDeviceKind(db, a, 'mac')
  vi.stubEnv('NTFY_ADMIN_TOKEN', '')
  expect(await statusOf(me({ id: a, name: 'MacBook' }))).toBe(503)
  vi.stubEnv('NTFY_ADMIN_TOKEN', 'tk_admin')
  vi.stubEnv('NTFY_PUBLIC_URL', '')
  expect(await statusOf(me({ id: a, name: 'MacBook' }))).toBe(503)
})
