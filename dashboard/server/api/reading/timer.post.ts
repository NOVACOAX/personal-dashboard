import { getDb } from '../../db/client'
import { TimerStart } from '../../books/params'
import { ReadingError, startTimer } from '../../books/timer'

/** Start the reading timer for a physical book (409 while another is running). */
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, TimerStart.parse)
  try {
    return await startTimer(getDb(), body, new Date())
  } catch (err) {
    if (err instanceof ReadingError) throw createError({ statusCode: err.status, statusMessage: err.message })
    throw err
  }
})
