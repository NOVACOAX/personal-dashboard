import { getDb } from '../../../db/client'
import { jobs } from '../../../jobs/registry'
import { runJob } from '../../../jobs/runner'

export default defineEventHandler(async (event) => {
  const job = jobs.find(j => j.name === getRouterParam(event, 'name'))
  if (!job) throw createError({ statusCode: 404, statusMessage: 'No such job' })
  return runJob(getDb(), job)
})
