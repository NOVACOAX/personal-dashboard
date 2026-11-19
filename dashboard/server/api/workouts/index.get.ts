import { getDb } from '../../db/client'
import { buildWorkouts } from '../../insights/workouts'
import { RangeQuery } from '../../places/range'

/** The workouts in `?from&to`, newest first (at most 10). */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, RangeQuery.parse)
  return (await buildWorkouts(getDb(), q.from, q.to)).recent
})
