import { getDb } from '../../db/client'
import { buildScreenSummary } from '../../insights/screentime'
import { parseScreenQuery } from '../../insights/screentimeQuery'

/** Screen time tiles, doom per day against the limit and the devices for `?from&to&device`. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, parseScreenQuery)
  return buildScreenSummary(getDb(), q.from, q.to, q.device)
})
