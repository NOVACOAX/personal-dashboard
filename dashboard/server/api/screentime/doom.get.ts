import { getDb } from '../../db/client'
import { buildDoom } from '../../insights/screentime'
import { RangeQuery } from '../../places/range'

/** Doom-scrolling per label for `?from&to`: phone app and Mac website added up. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, RangeQuery.parse)
  return buildDoom(getDb(), q.from, q.to)
})
