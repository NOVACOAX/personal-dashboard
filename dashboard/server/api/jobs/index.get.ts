import { desc, eq } from 'drizzle-orm'
import { getDb } from '../../db/client'
import { jobRun } from '../../db/schema'
import { jobs } from '../../jobs/registry'

export default defineEventHandler(async () => {
  const db = getDb()
  return Promise.all(jobs.map(async (job) => {
    const [last] = await db.select().from(jobRun).where(eq(jobRun.job, job.name)).orderBy(desc(jobRun.startedAt)).limit(1)
    return {
      name: job.name,
      cron: job.cron,
      lastRun: last ? { startedAt: last.startedAt, finishedAt: last.finishedAt, ok: last.ok, error: last.error, stats: last.stats } : null,
    }
  }))
})
