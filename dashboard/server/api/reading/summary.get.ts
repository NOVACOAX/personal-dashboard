import { getDb } from '../../db/client'
import { buildReadingSummary } from '../../insights/reading'
import { RangeQuery } from '../../places/range'

/** Reading tiles, by date, the year's heat, genres, authors and the Kavita/physical split for `?from&to`. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, RangeQuery.parse)
  return buildReadingSummary(getDb(), q.from, q.to)
})
