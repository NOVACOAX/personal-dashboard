import { getDb } from '../../db/client'
import { RangeQuery, rangeWindow } from '../../places/range'
import { listStays } from '../../places/store'

/** Stays over a range of days, named after the saved place they fall in. */
export default defineEventHandler(async (event) => {
  const { from, to } = rangeWindow(await getValidatedQuery(event, RangeQuery.parse))
  return listStays(getDb(), from, to)
})
