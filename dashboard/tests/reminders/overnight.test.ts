import type { Db } from '../../server/db/client'
import { deviceToken, reminder } from '../../server/db/schema'
import { jobs } from '../../server/jobs/registry'
import { runJob } from '../../server/jobs/runner'
import { ensureTopic } from '../../server/reminders/devices'
import type { NtfyMessage } from '../../server/reminders/ntfy'
import { remindersOvernightCheck } from '../../server/reminders/overnightJob'
import { setSetting } from '../../server/settings/store'
import { createTestDb } from '../helpers/db'
import '../helpers/route'

const sent: NtfyMessage[] = []
const failTopics = new Set<string>()
vi.mock('../../server/reminders/ntfy', async (orig) => {
  const real = await orig<typeof import('../../server/reminders/ntfy')>()
  return {
    ...real,
    publish: async (_cfg: unknown, msg: NtfyMessage) => {
      if (failTopics.has(msg.topic)) throw new real.NtfyError('ntfy answered 500')
      sent.push(msg)
      return { id: `n${sent.length}` }
    },
  }
})

// 02:00 in Nairobi on 1 December.
const NOW = new Date('2026-11-30T23:00:00Z')
let db: Db
let topics: string[]
beforeEach(async () => {
  sent.length = 0
  failTopics.clear()
  vi.stubEnv('NTFY_URL', 'http://ntfy:80')
  vi.stubEnv('NTFY_TOKEN', 'tk_x')
  vi.stubEnv('REMINDER_KEY', Buffer.alloc(32, 1).toString('base64'))
  db = await createTestDb()
  const rows = await db.insert(deviceToken).values([
    { name: 'iPhone', tokenHash: 'a' }, { name: 'android', tokenHash: 'b' }, { name: 'mac', tokenHash: 'c' }, { name: 'gone', tokenHash: 'd' },
  ]).returning()
  topics = [await ensureTopic(db, rows[0]!.id), await ensureTopic(db, rows[1]!.id)]
  await ensureTopic(db, rows[3]!.id)
  await db.update(deviceToken).set({ revokedAt: new Date() }).where((await import('drizzle-orm')).eq(deviceToken.id, rows[3]!.id))
})
afterEach(() => vi.unstubAllEnvs())

const run = () => runJob(db, remindersOvernightCheck, { now: () => NOW })

test('registered at 02:00 and 05:00', () => {
  expect(jobs.find(j => j.name === 'reminders-overnight-check')?.cron).toBe('0 2,5 * * *')
})

test('sends one silent message per device with a topic while the setting is today', async () => {
  await setSetting(db, 'reminders.overnightCheckUntil', '2026-12-01')
  const res = await run()
  expect(res).toMatchObject({ ok: true, stats: { sent: 2, failed: 0 } })
  expect(sent.map(m => m.topic).sort()).toEqual([...topics].sort())
  for (const m of sent) {
    expect(m).toMatchObject({ title: 'Overnight check', message: 'Sent at 02:00.', priority: 1 })
    expect(m.actions ?? []).toEqual([])
  }
  const rows = await db.select().from(reminder)
  expect(rows.map(r => r.kind)).toEqual(['overnight', 'overnight'])
  expect(rows.every(r => r.ntfyId && r.outcome === null)).toBe(true)
})

test('runs while the setting is a later day too', async () => {
  await setSetting(db, 'reminders.overnightCheckUntil', '2026-12-03')
  expect((await run()).stats).toMatchObject({ sent: 2 })
})

test('sends nothing when the setting is yesterday or missing', async () => {
  expect((await run()).stats).toMatchObject({ sent: 0 })
  await setSetting(db, 'reminders.overnightCheckUntil', '2026-11-30')
  expect((await run()).stats).toMatchObject({ sent: 0 })
  expect(sent).toHaveLength(0)
  expect(await db.select().from(reminder)).toHaveLength(0)
})

test("one device's ntfy failure doesn't stop the others", async () => {
  await setSetting(db, 'reminders.overnightCheckUntil', '2026-12-01')
  failTopics.add(topics[0]!)
  const res = await run()
  expect(res).toMatchObject({ ok: true, stats: { sent: 1, failed: 1 } })
  expect(sent.map(m => m.topic)).toEqual([topics[1]])
  const rows = await db.select().from(reminder)
  expect(rows.find(r => r.topic === topics[0])).toMatchObject({ outcome: 'failed', data: { error: 'ntfy answered 500' } })
})

test('sends nothing when reminders are not set up on the server', async () => {
  await setSetting(db, 'reminders.overnightCheckUntil', '2026-12-01')
  vi.stubEnv('REMINDER_KEY', '')
  expect((await run()).stats).toMatchObject({ sent: 0, notSetUp: true })
  expect(sent).toHaveLength(0)
})
