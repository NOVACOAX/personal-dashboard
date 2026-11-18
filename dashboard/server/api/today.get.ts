import { getDb } from '../db/client'
import { buildToday } from '../insights/today'
import { DateQuery } from '../insights/window'

/** The Today page: six tiles with 30-day averages, plus the details behind them. */
export default defineEventHandler(async (event) => {
  const { date } = await getValidatedQuery(event, DateQuery.parse)
  return buildToday(getDb(), date)
})
