import { getDb } from '../../db/client'
import { buildDayHeat, buildHeat } from '../../insights/screentime'
import { RangeQuery } from '../../places/range'

/** Average minutes per weekday and hour over `?from&to`, with the doom share; `?by=day`: minutes per date. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, RangeQuery.parse)
  return getQuery(event).by === 'day' ? buildDayHeat(getDb(), q.from, q.to) : buildHeat(getDb(), q.from, q.to)
})
