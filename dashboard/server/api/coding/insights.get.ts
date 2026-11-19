import { getDb } from '../../db/client'
import { localDate } from '../../lib/dates'
import { CodingInsightsQuery, buildCodingInsights, insightsRange } from '../../insights/coding/insights'

/** The Coding Insights page for `?range=30d|180d|year|all` (default year: the last 365 days). */
export default defineEventHandler(async (event) => {
  const { range } = await getValidatedQuery(event, CodingInsightsQuery.parse)
  const r = insightsRange(range, localDate(new Date()))
  return buildCodingInsights(getDb(), r.from, r.to)
})
