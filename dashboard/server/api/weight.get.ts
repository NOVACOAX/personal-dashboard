import { getDb } from '../db/client'
import { weightSeries } from '../insights/workouts'
import { RangeQuery } from '../places/range'

/** Weigh-ins in `?from&to` (kg) and the 7-day average. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, RangeQuery.parse)
  return weightSeries(getDb(), q.from, q.to)
})
