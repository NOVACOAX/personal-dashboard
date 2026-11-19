import { getDb } from '../../db/client'
import { buildWorkouts } from '../../insights/workouts'
import { RangeQuery } from '../../places/range'

/** Workout tiles, training days, recent workouts, muscle groups and best sets for `?from&to`. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, RangeQuery.parse)
  return buildWorkouts(getDb(), q.from, q.to)
})
