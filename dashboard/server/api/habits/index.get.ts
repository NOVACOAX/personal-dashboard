import { getDb } from '../../db/client'
import { answer, todayOr } from '../../habits/http'
import { TodayQuery } from '../../habits/params'
import { buildHabitCards } from '../../habits/view'

/** Every habit with its streak and this week. */
export default defineEventHandler(async (event) => {
  const { date } = await getValidatedQuery(event, TodayQuery.parse)
  return answer(() => buildHabitCards(getDb(), todayOr(date)))
})
