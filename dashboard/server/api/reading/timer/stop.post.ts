import { getDb } from '../../../db/client'
import { TimerStop } from '../../../books/params'
import { ReadingError, stopTimer } from '../../../books/timer'

/** Stop the timer at `endPage`: saves the session and moves the book on. */
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, TimerStop.parse)
  try {
    return await stopTimer(getDb(), body, new Date())
  } catch (err) {
    if (err instanceof ReadingError) throw createError({ statusCode: err.status, statusMessage: err.message })
    throw err
  }
})
