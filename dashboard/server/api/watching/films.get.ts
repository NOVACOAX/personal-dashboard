import { getDb } from '../../db/client'
import { buildFilms } from '../../insights/watching'
import { RangeQuery } from '../../places/range'

/** Films watched from `?from` to `?to` (at most 400 days), one row per calendar month, newest first. */
export default defineEventHandler(async (event) => {
  const { from, to } = await getValidatedQuery(event, RangeQuery.parse)
  return buildFilms(getDb(), from, to)
})
