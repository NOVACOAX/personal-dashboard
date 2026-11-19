import { getDb } from '../../db/client'
import { buildApps } from '../../insights/screentime'
import { parseScreenQuery } from '../../insights/screentimeQuery'

/** Apps by time for `?from&to&device`, with icons and the period before. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, parseScreenQuery)
  return buildApps(getDb(), q.from, q.to, q.device)
})
