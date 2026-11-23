import { getDb } from '../../../db/client'
import { TimerStop } from '../../../books/params'
import { actionTime, timerFor, stopTimer, stopWithoutPage } from '../../../books/timer'
import { answer } from '../../../habits/http'
import { once } from '../../../habits/store'

/**
 * Stop at `endPage`: saves the session and moves the book on. Without a page the clock stops and the timer waits
 * for the page (`needsPage`). Replays (same client id) answer like the first time.
 */
export default defineEventHandler(async (event) => {
  const { clientId, at, endPage, bookId } = await readValidatedBody(event, TimerStop.parse)
  const db = getDb()
  return answer(() => once(db, clientId, 'timer:stop', async () => {
    const now = actionTime(at, new Date(), (await timerFor(db, bookId))?.startedAt)
    return endPage === undefined ? stopWithoutPage(db, now) : stopTimer(db, { endPage }, now)
  }))
})
