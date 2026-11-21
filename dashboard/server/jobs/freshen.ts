import { inArray, max } from 'drizzle-orm'
import type { Db } from '../db/client'
import { jobRun } from '../db/schema'
import { jobs as registry } from './registry'
import { type JobDef, runJob } from './runner'

/** The minute jobs a page load may ask to run early when their last run is over a minute old. */
export const LIVE_JOBS = ['spotify-live', 'jellyfin-now', 'jellyfin-plays', 'kavita-reading', 'immich-photos', 'opengym-sync', 'tv-youtube']

const sleep = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms).unref?.() })

/**
 * Runs each named job whose latest run started more than `maxAgeMs` ago (or never ran).
 * Jobs in `wait` are awaited up to `waitMs`; the rest run in the background. Never throws.
 * `runJob` already skips a job that is running, so the scheduler and several pages never double up.
 */
export async function freshen(
  db: Db,
  names: string[],
  opts: { maxAgeMs?: number; wait?: string[]; waitMs?: number; jobs?: JobDef[] } = {},
): Promise<void> {
  const { maxAgeMs = 60_000, wait = [], waitMs = 4_000, jobs = registry } = opts
  if (process.env.JOBS_DISABLED === '1') return // same switch as the scheduler (dev, tests of other parts)
  try {
    const rows = await db.select({ job: jobRun.job, last: max(jobRun.startedAt) }).from(jobRun)
      .where(inArray(jobRun.job, names)).groupBy(jobRun.job)
    const last = new Map(rows.map(r => [r.job, r.last ? new Date(r.last).getTime() : 0]))
    const cutoff = Date.now() - maxAgeMs
    const stale = jobs.filter(j => names.includes(j.name) && (last.get(j.name) ?? 0) <= cutoff)
    const waited: Promise<unknown>[] = []
    for (const job of stale) {
      const run = runJob(db, job).catch(() => undefined)
      if (wait.includes(job.name)) waited.push(run)
    }
    if (waited.length) await Promise.race([Promise.all(waited), sleep(waitMs)])
  } catch {
    // A page must never fail because a freshen did; the scheduler runs these each minute anyway.
  }
}
