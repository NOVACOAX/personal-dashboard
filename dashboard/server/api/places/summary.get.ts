import { getDb } from '../../db/client'
import { RangeQuery, previousRange, rangeWindow } from '../../places/range'
import { placesSummary } from '../../places/summary'

/** Where time went over a range of days, and the same for the equal-length range before it. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, RangeQuery.parse)
  const db = getDb()
  const now = new Date()
  const cur = rangeWindow(q)
  const prev = rangeWindow(previousRange(q))
  const [current, previous] = await Promise.all([
    placesSummary(db, cur.from, cur.to, now),
    placesSummary(db, prev.from, prev.to, now),
  ])
  return { ...current, previous }
})
