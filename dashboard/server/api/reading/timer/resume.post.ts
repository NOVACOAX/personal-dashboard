import { getDb } from '../../../db/client'
import { TimerResume } from '../../../books/params'
import { actionTime, timerFor, resumeTimer } from '../../../books/timer'
import { answer } from '../../../habits/http'
import { once } from '../../../habits/store'

/** Resume the paused timer; after more than 10 minutes `endPage` is required and a new session starts. */
export default defineEventHandler(async (event) => {
  const { clientId, at, bookId, ...body } = await readValidatedBody(event, TimerResume.parse)
  const db = getDb()
  return answer(() => once(db, clientId, 'timer:resume', async () => resumeTimer(db, body, actionTime(at, new Date(), (await timerFor(db, bookId))?.startedAt))))
})
