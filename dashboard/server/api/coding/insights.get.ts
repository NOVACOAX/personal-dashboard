import { getDb } from '../../db/client'
import { localDate } from '../../lib/dates'
import { CodingInsightsQuery, buildCodingInsights, insightsSpan } from '../../insights/coding/insights'

/** The Coding Insights page for `?range=30d|180d|365d|all` (default 365d; `year` is an old name for it) or `?from&to`. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, CodingInsightsQuery.parse)
  const r = insightsSpan(q, localDate(new Date()))
  return buildCodingInsights(getDb(), r.from, r.to)
})
