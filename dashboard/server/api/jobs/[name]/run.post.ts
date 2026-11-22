import { getDb } from '../../../db/client'
import { jobs } from '../../../jobs/registry'
import { isRunning, runJob } from '../../../jobs/runner'

/** "Try again now" and the Jobs table's Run: runs the job and returns its result; 409 when it is already running. */
export default defineEventHandler(async (event) => {
  const job = jobs.find(j => j.name === getRouterParam(event, 'name'))
  if (!job) throw createError({ statusCode: 404, statusMessage: 'No such job' })
  if (isRunning(job.name)) {
    setResponseStatus(event, 409)
    return { ok: false, running: true }
  }
  return runJob(getDb(), job)
})
