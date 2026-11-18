import { getDb } from '../../db/client'
import { TimelineRangeQuery, buildRange } from '../../insights/range'

/** Up to 42 local days for the week and month views: minutes, strips, places and photos per day. */
export default defineEventHandler(async (event) => {
  const { from, to } = await getValidatedQuery(event, TimelineRangeQuery.parse)
  return buildRange(getDb(), from, to)
})
