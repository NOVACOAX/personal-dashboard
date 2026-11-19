import { getDb } from '../../db/client'
import { buildWatchingSummary } from '../../insights/watching'
import { RangeQuery } from '../../places/range'

/** Tiles, watch time per week, genres, series and hours for `?from&to`, compared with the period before. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, RangeQuery.parse)
  return buildWatchingSummary(getDb(), q.from, q.to)
})
