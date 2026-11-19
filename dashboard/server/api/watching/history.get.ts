import { z } from 'zod'
import { getDb } from '../../db/client'
import { buildHistory } from '../../insights/watching'
import { RangeQuery } from '../../places/range'

const Page = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1) })

/** Every watch in `?from&to`, newest first, 25 per `page`. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, (raw: unknown) => ({ ...RangeQuery.parse(raw), ...Page.parse(raw) }))
  return buildHistory(getDb(), q.from, q.to, q.page)
})
