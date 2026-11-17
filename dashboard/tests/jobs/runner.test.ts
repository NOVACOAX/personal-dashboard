import { createTestDb } from '../helpers/db'
import { defineJob, runJob } from '../../server/jobs/runner'
import { jobRun } from '../../server/db/schema'

test('failed job is recorded, not thrown', async () => {
  const db = await createTestDb()
  const job = defineJob({ name: 'boom', cron: '* * * * *', run: async () => { throw new Error('nope') } })
  expect(await runJob(db, job)).toEqual({ ok: false, error: 'nope' })
  const [r] = await db.select().from(jobRun)
  expect(r).toMatchObject({ job: 'boom', ok: false, error: 'nope' })
  expect(r.finishedAt).not.toBeNull()
})

test('successful job records its stats', async () => {
  const db = await createTestDb()
  const job = defineJob({ name: 'fine', cron: '* * * * *', run: async ({ now }) => ({ at: now().toISOString() }) })
  const res = await runJob(db, job, { now: () => new Date('2026-11-17T10:00:00Z') })
  expect(res).toEqual({ ok: true, stats: { at: '2026-11-17T10:00:00.000Z' } })
  const [r] = await db.select().from(jobRun)
  expect(r).toMatchObject({ ok: true, stats: { at: '2026-11-17T10:00:00.000Z' } })
})

test('overlapping run of same job is skipped', async () => {
  const db = await createTestDb()
  let release!: () => void
  const job = defineJob({ name: 'slow', cron: '* * * * *', run: () => new Promise(r => { release = () => r({}) }) })
  const first = runJob(db, job)
  await new Promise(r => setTimeout(r, 50))
  expect(await runJob(db, job)).toEqual({ ok: true, skipped: true })
  release()
  expect((await first).ok).toBe(true)
  expect(await db.select().from(jobRun)).toHaveLength(1)
})
