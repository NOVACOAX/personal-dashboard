import { getDb } from '../db/client'
import { buildUpcoming } from '../insights/upcoming'
import { DateQuery } from '../insights/window'

/** Coming up on Today: the seven days after `date`, with calendar events and planned workouts. */
export default defineEventHandler(async (event) => {
  const { date } = await getValidatedQuery(event, DateQuery.parse)
  return buildUpcoming(getDb(), date)
})
