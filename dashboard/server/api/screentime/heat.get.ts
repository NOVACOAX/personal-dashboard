import { getDb } from '../../db/client'
import { buildHeat } from '../../insights/screentime'
import { RangeQuery } from '../../places/range'

/** Average minutes per weekday and hour over `?from&to`, with the doom share. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, RangeQuery.parse)
  return buildHeat(getDb(), q.from, q.to)
})
