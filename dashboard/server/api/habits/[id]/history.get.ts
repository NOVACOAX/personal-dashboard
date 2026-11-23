import { getDb } from '../../../db/client'
import { answer, todayOr } from '../../../habits/http'
import { habitOr404 } from '../../../habits/manage'
import { HistoryQuery, IdParam } from '../../../habits/params'
import { buildHistory } from '../../../habits/view'
import { addDays } from '../../../lib/dates'

/** A habit's days (value, that day's goal, status) and streak; the last 12 weeks by default. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  const q = await getValidatedQuery(event, HistoryQuery.parse)
  const today = todayOr(q.date)
  const to = q.to ?? today
  const from = q.from ?? addDays(to, -83)
  const db = getDb()
  return answer(async () => buildHistory(db, await habitOr404(db, id), from, to, today))
})
