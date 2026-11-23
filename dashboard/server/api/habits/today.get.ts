import { getDb } from '../../db/client'
import { answer, todayOr } from '../../habits/http'
import { TodayQuery } from '../../habits/params'
import { buildHabitsToday } from '../../habits/view'

/** Today's habits, plants, glass size and the book timer: what the phone's Today screen and widgets show. */
export default defineEventHandler(async (event) => {
  const { date } = await getValidatedQuery(event, TodayQuery.parse)
  return answer(() => buildHabitsToday(getDb(), todayOr(date)))
})
