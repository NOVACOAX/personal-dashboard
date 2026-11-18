import { getDb } from '../../db/client'
import { buildDay } from '../../insights/day'
import { DateQuery } from '../../insights/window'

/** One local day for the timeline: lanes of blocks and pins, stays, and a merged feed. */
export default defineEventHandler(async (event) => {
  const { date } = await getValidatedQuery(event, DateQuery.parse)
  return buildDay(getDb(), date)
})
