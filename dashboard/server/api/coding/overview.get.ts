import { getDb } from '../../db/client'
import { localDate } from '../../lib/dates'
import { buildCodingOverview } from '../../insights/coding/overview'
import { CodingSpanQuery, codingSpan } from '../../insights/coding/range'

/** The Coding overview for `?range=today|7d|30d|year|all` (default 7d) or `?from&to`, compared with the equal span before. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, CodingSpanQuery.parse)
  const today = localDate(new Date())
  const r = codingSpan(q, today)
  return buildCodingOverview(getDb(), r.from, r.to, r.prevFrom, r.prevTo, today)
})
