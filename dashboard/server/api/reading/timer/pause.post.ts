import { getDb } from '../../../db/client'
import { TimerPause } from '../../../books/params'
import { actionTime, timerFor, pauseTimer } from '../../../books/timer'
import { answer } from '../../../habits/http'
import { once } from '../../../habits/store'

/** Pause the reading timer: the clock stops; the session goes on if it's resumed within 10 minutes. */
export default defineEventHandler(async (event) => {
  const { clientId, at, bookId } = await readValidatedBody(event, v => TimerPause.parse(v ?? {}))
  const db = getDb()
  return answer(() => once(db, clientId, 'timer:pause', async () => pauseTimer(db, actionTime(at, new Date(), (await timerFor(db, bookId))?.startedAt))))
})
