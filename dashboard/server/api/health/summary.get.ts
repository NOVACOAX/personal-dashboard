import { getDb } from '../../db/client'
import { healthSummary } from '../../health/summary'
import { localDate } from '../../lib/dates'
import { RangeQuery } from '../../places/range'

/** The web's health page for `?from&to` (at most 400 days): steps, distance, energy, heart and weight per day. */
export default defineEventHandler(async (event) => {
  const q = RangeQuery.safeParse(getQuery(event))
  if (!q.success) throw createError({ statusCode: 400, statusMessage: q.error.issues[0]?.message ?? 'Bad range' })
  return healthSummary(getDb(), q.data.from, q.data.to, localDate(new Date()))
})
