import { getDb } from '../../db/client'
import { buildSites } from '../../insights/screentime'
import { RangeQuery } from '../../places/range'

/** Websites by time for `?from&to`, with favicons and the doom tag. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, RangeQuery.parse)
  return buildSites(getDb(), q.from, q.to)
})
