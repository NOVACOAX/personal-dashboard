import { z } from 'zod'
import { getDb } from '../db/client'
import { listEvents } from '../events/store'

const MAX_RANGE = 31 * 86_400_000
const Query = z.object({
  from: z.coerce.date(),
  to: z.coerce.date(),
  sources: z.string().optional().transform(s => s ? s.split(',').filter(Boolean) : undefined),
}).refine(q => q.to > q.from && q.to.getTime() - q.from.getTime() <= MAX_RANGE, 'Range must be positive and at most 31 days')

export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, Query.parse)
  return listEvents(getDb(), q)
})
