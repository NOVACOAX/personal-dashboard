import { Cron } from 'croner'
import { getDb } from '../db/client'
import { jobs } from '../jobs/registry'
import { markInterruptedRuns, runJob, scheduledJobs } from '../jobs/runner'

export default defineNitroPlugin((nitro) => {
  if (process.env.JOBS_DISABLED === '1' || !process.env.DATABASE_URL) {
    console.info('[jobs] scheduler disabled')
    return
  }
  const timers = scheduledJobs(jobs).map(job => new Cron(job.cron, { timezone: 'Africa/Nairobi', protect: true }, async () => {
    const res = await runJob(getDb(), job)
    if (!res.ok) console.warn(`[jobs] ${job.name} failed: ${res.error}`)
  }))
  // Let migrations (00.migrate) finish before touching tables.
  setTimeout(async () => {
    const n = await markInterruptedRuns(getDb()).catch(() => 0)
    if (n) console.info(`[jobs] marked ${n} run(s) cut off by the last restart as interrupted`)
    for (const job of scheduledJobs(jobs).filter(j => j.runOnBoot)) void runJob(getDb(), job)
  }, 5000)
  nitro.hooks.hook('close', () => timers.forEach(t => t.stop()))
  console.info(`[jobs] scheduled ${jobs.length} jobs`)
})
