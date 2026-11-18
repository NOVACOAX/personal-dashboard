import { and, desc, eq } from 'drizzle-orm'
import { getDb } from '../../db/client'
import { jobRun } from '../../db/schema'
import { jobs } from '../../jobs/registry'

/** Every job with its latest run, and its latest successful run (so a failing source can say when it last synced). */
export default defineEventHandler(async () => {
  const db = getDb()
  return Promise.all(jobs.map(async (job) => {
    const [[last], [lastOk]] = await Promise.all([
      db.select().from(jobRun).where(eq(jobRun.job, job.name)).orderBy(desc(jobRun.startedAt)).limit(1),
      db.select({ finishedAt: jobRun.finishedAt }).from(jobRun).where(and(eq(jobRun.job, job.name), eq(jobRun.ok, true))).orderBy(desc(jobRun.startedAt)).limit(1),
    ])
    return {
      name: job.name,
      cron: job.cron,
      lastRun: last ? { startedAt: last.startedAt, finishedAt: last.finishedAt, ok: last.ok, error: last.error, stats: last.stats } : null,
      lastOk: lastOk ? { finishedAt: lastOk.finishedAt } : null,
    }
  }))
})
