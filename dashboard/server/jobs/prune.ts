import { and, eq, inArray, lt, notInArray } from 'drizzle-orm'
import { jobRun } from '../db/schema'
import { defineJob } from './runner'

const DAY = 86_400_000
const EVERY_MINUTE = '* * * * *'

/**
 * Job history: successful runs of the minute jobs are kept a day (six of them add ~8,600 runs a day),
 * other successful runs a week, failures three months.
 */
export const jobRunPrune = defineJob({
  name: 'job-history-prune',
  cron: '50 3 * * *',
  async run({ db, now }) {
    // Imported here, not at the top: the registry lists this job, so a top-level import would be circular.
    const { jobs } = await import('./registry')
    const minute = jobs.filter(j => j.cron === EVERY_MINUTE).map(j => j.name)
    const t = now().getTime()
    const okBefore = (days: number) => and(eq(jobRun.ok, true), lt(jobRun.startedAt, new Date(t - days * DAY)))
    const removed = [
      ...await db.delete(jobRun).where(and(okBefore(1), inArray(jobRun.job, minute))).returning({ id: jobRun.id }),
      ...await db.delete(jobRun).where(and(okBefore(7), notInArray(jobRun.job, minute))).returning({ id: jobRun.id }),
      ...await db.delete(jobRun).where(and(eq(jobRun.ok, false), lt(jobRun.startedAt, new Date(t - 90 * DAY)))).returning({ id: jobRun.id }),
    ]
    return { removed: removed.length }
  },
})
