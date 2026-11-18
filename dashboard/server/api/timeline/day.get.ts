import { z } from 'zod'
import { getDb } from '../../db/client'
import { buildDay } from '../../insights/day'

// Shape first, then a real calendar day (2026-13-45 has the right shape but is not a date).
const Query = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD')
    .refine(d => new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), 'not a real date'),
})

/** One local day for the timeline: lanes of blocks and pins, stays, and a merged feed. */
export default defineEventHandler(async (event) => {
  const { date } = await getValidatedQuery(event, Query.parse)
  return buildDay(getDb(), date)
})
