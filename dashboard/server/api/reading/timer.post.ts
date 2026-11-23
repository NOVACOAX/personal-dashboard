import { getDb } from '../../db/client'
import { TimerStart } from '../../books/params'
import { actionTime, startTimer } from '../../books/timer'
import { answer } from '../../habits/http'
import { once } from '../../habits/store'

/**
 * Start the reading timer for a physical book (409 while another is running). The phone sends its own time and a
 * client id: a replay answers like the first time, and a queued start that clashes says the other was already running.
 */
export default defineEventHandler(async (event) => {
  const { clientId, at, ...body } = await readValidatedBody(event, TimerStart.parse)
  const db = getDb()
  return answer(() => once(db, clientId, 'timer:start', () => startTimer(db, body, actionTime(at, new Date()), { queued: clientId !== undefined })))
})
