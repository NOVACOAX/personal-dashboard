import { getDb } from '../../../db/client'
import { TimerResume } from '../../../books/params'
import { ReadingError, resumeTimer } from '../../../books/timer'

/** Resume the paused timer; after more than 10 minutes `endPage` is required and a new session starts. */
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, TimerResume.parse)
  try {
    return await resumeTimer(getDb(), body, new Date())
  } catch (err) {
    if (err instanceof ReadingError) throw createError({ statusCode: err.status, statusMessage: err.message })
    throw err
  }
})
