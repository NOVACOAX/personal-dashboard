import { getDb } from '../../../db/client'
import { pauseTimer, ReadingError } from '../../../books/timer'

/** Pause the reading timer: the clock stops; the session goes on if it's resumed within 10 minutes. */
export default defineEventHandler(async () => {
  try {
    return await pauseTimer(getDb(), new Date())
  } catch (err) {
    if (err instanceof ReadingError) throw createError({ statusCode: err.status, statusMessage: err.message })
    throw err
  }
})
