import { and, eq, inArray, lt, max, notInArray } from 'drizzle-orm'
import { jobRun } from '../db/schema'
import { defineJob } from './runner'

const DAY = 86_400_000
const EVERY_MINUTE = '* * * * *'

/**
 * Job history: successful runs of the minute jobs are kept a day (six of them add ~8,600 runs a day) and
 * their failures a week; other jobs keep successes a week and failures three months. Each job's newest
 * successful run is always kept, so a source failing for days still says when it last synced.
 */
export const jobRunPrune = defineJob({
  name: 'job-history-prune',
  cron: '50 3 * * *',
  async run({ db, now }) {
    // Imported here, not at the top: the registry lists this job, so a top-level import would be circular.
    const { jobs } = await import('./registry')
    const minute = jobs.filter(j => j.cron === EVERY_MINUTE).map(j => j.name)
    const t = now().getTime()
    const before = (days: number) => lt(jobRun.startedAt, new Date(t - days * DAY))
    const lastGood = db.select({ id: max(jobRun.id) }).from(jobRun).where(eq(jobRun.ok, true)).groupBy(jobRun.job)
    const ok = and(eq(jobRun.ok, true), notInArray(jobRun.id, lastGood))
    const failed = eq(jobRun.ok, false)
    const removed = [
      ...await db.delete(jobRun).where(and(ok, before(1), inArray(jobRun.job, minute))).returning({ id: jobRun.id }),
      ...await db.delete(jobRun).where(and(ok, before(7), notInArray(jobRun.job, minute))).returning({ id: jobRun.id }),
      ...await db.delete(jobRun).where(and(failed, before(7), inArray(jobRun.job, minute))).returning({ id: jobRun.id }),
      ...await db.delete(jobRun).where(and(failed, before(90), notInArray(jobRun.job, minute))).returning({ id: jobRun.id }),
    ]
    return { removed: removed.length }
  },
})
