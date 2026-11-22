import { eq, isNull } from 'drizzle-orm'
import type { Db } from '../db/client'
import { jobRun } from '../db/schema'

export type JobContext = { db: Db; fetch: typeof fetch; now: () => Date }

export type JobDef = {
  name: string
  cron: string
  runOnBoot?: boolean
  /** Run by hand only: never scheduled, never on boot (its `cron` is unused). */
  manual?: boolean
  run: (ctx: JobContext) => Promise<Record<string, unknown>>
}

export type JobResult = { ok: boolean; skipped?: true; error?: string; stats?: Record<string, unknown> }

export const defineJob = (def: JobDef): JobDef => def

/** The jobs the scheduler starts: all but the manual ones. */
export const scheduledJobs = (all: JobDef[]): JobDef[] => all.filter(j => !j.manual)

const running = new Set<string>()

/** Whether a run of this job is in progress in this process. */
export const isRunning = (name: string): boolean => running.has(name)
const MAX_ERROR = 500

/**
 * A short, readable reason for the Jobs table. Drizzle wraps database errors as
 * "Failed query: <the whole SQL and every parameter>", with the actual reason in `cause`.
 */
export function describeError(err: unknown): string {
  let msg = err instanceof Error ? err.message : String(err)
  if (err instanceof Error && msg.startsWith('Failed query:') && err.cause instanceof Error) {
    msg = `database: ${err.cause.message}`
  }
  return msg.length > MAX_ERROR ? `${msg.slice(0, MAX_ERROR - 1)}…` : msg
}

/** Call once at boot: any run still open was cut off by the previous process exiting. */
export async function markInterruptedRuns(db: Db): Promise<number> {
  const rows = await db.update(jobRun)
    .set({ finishedAt: new Date(), ok: false, error: 'interrupted: server restarted' })
    .where(isNull(jobRun.finishedAt))
    .returning({ id: jobRun.id })
  return rows.length
}

export async function runJob(
  db: Db,
  job: JobDef,
  deps: { fetch?: typeof fetch; now?: () => Date } = {},
): Promise<JobResult> {
  if (running.has(job.name)) return { ok: true, skipped: true }
  running.add(job.name)
  try {
    const [row] = await db.insert(jobRun).values({ job: job.name }).returning({ id: jobRun.id })
    try {
      const stats = await job.run({ db, fetch: deps.fetch ?? fetch, now: deps.now ?? (() => new Date()) })
      await db.update(jobRun).set({ finishedAt: new Date(), ok: true, stats }).where(eq(jobRun.id, row.id))
      return { ok: true, stats }
    } catch (err) {
      const error = describeError(err)
      await db.update(jobRun).set({ finishedAt: new Date(), ok: false, error }).where(eq(jobRun.id, row.id))
      return { ok: false, error }
    }
  } catch (err) {
    // The DB itself failed (e.g. down); never throw out of a scheduled job.
    return { ok: false, error: describeError(err) }
  } finally {
    running.delete(job.name)
  }
}
