import { eq } from 'drizzle-orm'
import type { Db } from '../../server/db/client'
import { reminder } from '../../server/db/schema'
import { signAction } from '../../server/reminders/actions'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

const KEY = Buffer.alloc(32, 5)
const ROUTE = '../../server/api/reminders/act.post.ts'
const tap = (q: Record<string, string>) => callRoute<{ ok: boolean, already?: boolean }>(ROUTE, { params: {}, query: q })
const row = async (id: number) => (await db.select().from(reminder).where(eq(reminder.id, id)))[0]!

let id: number
beforeEach(async () => {
  vi.stubEnv('NTFY_URL', 'http://ntfy:80')
  vi.stubEnv('NTFY_TOKEN', 'tk_x')
  vi.stubEnv('REMINDER_KEY', KEY.toString('base64'))
  db = await createTestDb()
  const [r] = await db.insert(reminder).values({ kind: 'test', topic: 'pd-iphone-abc123', title: 'Test reminder', message: 'm' }).returning()
  id = r!.id
})
afterEach(() => vi.unstubAllEnvs())

test('act route: first tap records acted', async () => {
  expect(await tap({ r: String(id), a: 'test', s: signAction(KEY, id, 'test') })).toEqual({ ok: true })
  const r = await row(id)
  expect(r.outcome).toBe('acted')
  expect(r.outcomeAt).toBeInstanceOf(Date)
})

test('act route: a second tap changes nothing', async () => {
  const q = { r: String(id), a: 'test', s: signAction(KEY, id, 'test') }
  await tap(q)
  const first = (await row(id)).outcomeAt
  expect(await tap(q)).toEqual({ ok: true, already: true })
  expect((await row(id)).outcomeAt).toEqual(first)
  expect((await row(id)).outcome).toBe('acted')
})

test('act route: two taps at the same moment record one outcome', async () => {
  const q = { r: String(id), a: 'test', s: signAction(KEY, id, 'test') }
  const results = await Promise.all([tap(q), tap(q)])
  expect(results.filter(r => !r.already)).toHaveLength(1)
  expect((await row(id)).outcome).toBe('acted')
})

test('act route: forged signature is 403 and the row is unchanged', async () => {
  const other = Buffer.alloc(32, 6)
  expect(await statusOf(tap({ r: String(id), a: 'test', s: signAction(other, id, 'test') }))).toBe(403)
  expect(await statusOf(tap({ r: String(id), a: 'test', s: '' }))).toBe(403)
  expect(await statusOf(tap({ r: String(id), a: 'test' }))).toBe(403)
  expect((await row(id)).outcome).toBeNull()
})

test("act route: another reminder's signature or another action is 403", async () => {
  const [r2] = await db.insert(reminder).values({ kind: 'test', topic: 't', title: 't', message: 'm' }).returning()
  expect(await statusOf(tap({ r: String(r2!.id), a: 'test', s: signAction(KEY, id, 'test') }))).toBe(403)
  expect(await statusOf(tap({ r: String(id), a: 'glass', s: signAction(KEY, id, 'test') }))).toBe(403)
  expect((await row(id)).outcome).toBeNull()
  expect((await row(r2!.id)).outcome).toBeNull()
})

test('act route: a signed id with no reminder is 403', async () => {
  expect(await statusOf(tap({ r: '9999', a: 'test', s: signAction(KEY, 9999, 'test') }))).toBe(403)
})

test('act route: a malformed id is 403', async () => {
  for (const r of ['', 'abc', '1.5', '-1', '1e3']) expect(await statusOf(tap({ r, a: 'test', s: signAction(KEY, 1, 'test') }))).toBe(403)
})

test('act route: 503 without REMINDER_KEY', async () => {
  vi.stubEnv('REMINDER_KEY', '')
  const p = tap({ r: String(id), a: 'test', s: signAction(KEY, id, 'test') })
  await expect(p).rejects.toMatchObject({ statusCode: 503, statusMessage: "Reminders aren't set up on the server" })
  expect((await row(id)).outcome).toBeNull()
})

test('act route: a tap on a reminder marked failed (ntfy answered late) records acted', async () => {
  await db.update(reminder).set({ outcome: 'failed', outcomeAt: new Date('2026-11-30T10:00:00Z'), data: { error: "ntfy didn't answer in 10 s" } }).where(eq(reminder.id, id))
  expect(await tap({ r: String(id), a: 'test', s: signAction(KEY, id, 'test') })).toEqual({ ok: true })
  expect((await row(id)).outcome).toBe('acted')
})
