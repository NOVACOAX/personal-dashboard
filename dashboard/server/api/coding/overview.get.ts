import { getDb } from '../../db/client'
import { localDate } from '../../lib/dates'
import { buildCodingOverview } from '../../insights/coding/overview'
import { CodingRangeQuery, codingRange } from '../../insights/coding/range'

/** The Coding overview for `?range=today|7d|30d|year|all` (default 7d), compared with the equal span before. */
export default defineEventHandler(async (event) => {
  const { range } = await getValidatedQuery(event, CodingRangeQuery.parse)
  const today = localDate(new Date())
  const r = codingRange(range, today)
  return buildCodingOverview(getDb(), r.from, r.to, r.prevFrom, r.prevTo, today)
})
