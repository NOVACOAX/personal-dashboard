import { and, eq, lt } from 'drizzle-orm'
import { jobRun } from '../db/schema'
import { defineJob } from './runner'

const DAY = 86_400_000

/** Job history: keep a week of successful runs and three months of failures (spotify-live alone adds ~1,440 runs a day). */
export const jobRunPrune = defineJob({
  name: 'job-history-prune',
  cron: '50 3 * * *',
  async run({ db, now }) {
    const t = now().getTime()
    const ok = await db.delete(jobRun).where(and(eq(jobRun.ok, true), lt(jobRun.startedAt, new Date(t - 7 * DAY)))).returning({ id: jobRun.id })
    const failed = await db.delete(jobRun).where(and(eq(jobRun.ok, false), lt(jobRun.startedAt, new Date(t - 90 * DAY)))).returning({ id: jobRun.id })
    return { removed: ok.length + failed.length }
  },
})
