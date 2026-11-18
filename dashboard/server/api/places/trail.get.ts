import { z } from 'zod'
import { getDb } from '../../db/client'
import { trailBetween } from '../../sources/owntracks/jobs'

const MAX_RANGE = 31 * 86_400_000
const Query = z.object({ from: z.coerce.date(), to: z.coerce.date() })
  .refine(q => q.to > q.from && q.to.getTime() - q.from.getTime() <= MAX_RANGE, 'Range must be positive and at most 31 days')

/** The merged location trail (both phones, one point per minute), for the map in stage 1d. */
export default defineEventHandler(async (event) => {
  const { from, to } = await getValidatedQuery(event, Query.parse)
  return trailBetween(getDb(), from, to)
})
