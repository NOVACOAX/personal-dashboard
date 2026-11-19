import { getDb } from '../../db/client'
import { buildCodingDay } from '../../insights/coding/day'
import { DateQuery } from '../../insights/window'

/** One day's coding by project and by language, for the "today" rows. */
export default defineEventHandler(async (event) => {
  const { date } = await getValidatedQuery(event, DateQuery.parse)
  return buildCodingDay(getDb(), date)
})
