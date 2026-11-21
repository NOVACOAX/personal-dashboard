import { createTestDb } from '../helpers/db'
import { jobRun } from '../../server/db/schema'
import { defineJob } from '../../server/jobs/runner'
import { freshen } from '../../server/jobs/freshen'

const counting = (name: string, body: () => Promise<void> = async () => {}) => {
  const job = defineJob({ name, cron: '* * * * *', async run() { job.calls++; await body(); return {} } }) as ReturnType<typeof defineJob> & { calls: number }
  job.calls = 0
  return job
}
const ranAgo = (db: Awaited<ReturnType<typeof createTestDb>>, job: string, sec: number) =>
  db.insert(jobRun).values({ job, startedAt: new Date(Date.now() - sec * 1000), finishedAt: new Date(), ok: true })
const tick = () => new Promise(r => setTimeout(r, 50))

test('a job that ran 30 s ago is left alone; 90 s ago it runs once; never run → runs', async () => {
  const db = await createTestDb()
  const recent = counting('t-recent'), stale = counting('t-stale'), never = counting('t-never')
  await ranAgo(db, 't-recent', 30)
  await ranAgo(db, 't-stale', 90)
  await freshen(db, ['t-recent', 't-stale', 't-never'], { jobs: [recent, stale, never], wait: ['t-recent', 't-stale', 't-never'] })
  expect([recent.calls, stale.calls, never.calls]).toEqual([0, 1, 1])
})

test('a job that throws does not reject freshen', async () => {
  const db = await createTestDb()
  const bad = counting('t-bad', async () => { throw new Error('boom') })
  await expect(freshen(db, ['t-bad'], { jobs: [bad], wait: ['t-bad'] })).resolves.toBeUndefined()
  await expect(freshen(db, ['t-bad', 'unknown-job'], { jobs: [bad], maxAgeMs: 0 })).resolves.toBeUndefined()
  await tick()
})

test('a waited job slower than waitMs lets freshen return after waitMs; unwaited jobs are not awaited', async () => {
  const db = await createTestDb()
  let release!: () => void
  const slow = counting('t-slow', () => new Promise<void>(r => { release = r }))
  const bg = counting('t-bg', () => new Promise<void>(() => {}))
  const t0 = Date.now()
  await freshen(db, ['t-slow', 't-bg'], { jobs: [slow, bg], wait: ['t-slow'], waitMs: 150 })
  const took = Date.now() - t0
  expect(took).toBeGreaterThanOrEqual(140)
  expect(took).toBeLessThan(2000)
  expect([slow.calls, bg.calls]).toEqual([1, 1])
  release()
})

test('with the scheduler disabled (JOBS_DISABLED=1, as in dev), a page load runs nothing', async () => {
  const db = await createTestDb()
  const job = counting('t-off')
  vi.stubEnv('JOBS_DISABLED', '1')
  try {
    await freshen(db, ['t-off'], { jobs: [job], wait: ['t-off'] })
  } finally {
    vi.unstubAllEnvs()
  }
  expect(job.calls).toBe(0)
})
