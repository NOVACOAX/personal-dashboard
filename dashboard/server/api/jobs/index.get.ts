import { and, asc, desc, eq, gt, isNotNull } from 'drizzle-orm'
import { getDb } from '../../db/client'
import { jobRun } from '../../db/schema'
import { jobs } from '../../jobs/registry'
import { sourceOfJob } from '../../../shared/sources'

/**
 * Every job with its latest run, its latest successful run (so a failing source can say when it last synced),
 * the source it feeds, and since when it has been failing: the first failed run after the newest good one.
 */
export default defineEventHandler(async () => {
  const db = getDb()
  return Promise.all(jobs.map(async (job) => {
    const [[last], [lastOk]] = await Promise.all([
      db.select().from(jobRun).where(eq(jobRun.job, job.name)).orderBy(desc(jobRun.startedAt)).limit(1),
      db.select({ startedAt: jobRun.startedAt, finishedAt: jobRun.finishedAt }).from(jobRun).where(and(eq(jobRun.job, job.name), eq(jobRun.ok, true))).orderBy(desc(jobRun.startedAt)).limit(1),
    ])
    // While a run is in progress, the latest finished one says how the job has been doing.
    const [lastFinished] = last && last.ok === null
      ? await db.select().from(jobRun).where(and(eq(jobRun.job, job.name), isNotNull(jobRun.finishedAt))).orderBy(desc(jobRun.startedAt)).limit(1)
      : []
    let failingSince: Date | null = null
    if (last && last.ok !== true) {
      const [first] = await db.select({ startedAt: jobRun.startedAt }).from(jobRun)
        .where(and(eq(jobRun.job, job.name), eq(jobRun.ok, false), lastOk ? gt(jobRun.startedAt, lastOk.startedAt) : undefined))
        .orderBy(asc(jobRun.startedAt)).limit(1)
      failingSince = first?.startedAt ?? null
    }
    return {
      name: job.name,
      cron: job.cron,
      source: sourceOfJob(job.name),
      ...(job.manual ? { manual: true } : {}),
      lastRun: last ? { startedAt: last.startedAt, finishedAt: last.finishedAt, ok: last.ok, error: last.error, stats: last.stats } : null,
      lastOk: lastOk ? { finishedAt: lastOk.finishedAt } : null,
      failingSince,
      ...(lastFinished ? { lastFinished: { startedAt: lastFinished.startedAt, finishedAt: lastFinished.finishedAt, ok: lastFinished.ok, error: lastFinished.error, stats: lastFinished.stats } } : {}),
    }
  }))
})
