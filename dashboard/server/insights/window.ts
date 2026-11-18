import { z } from 'zod'
import { addDays, startOfLocalDay } from '../lib/dates'

/** Local midnight to the next local midnight, for a YYYY-MM-DD day. */
export function dayWindow(date: string): { from: Date; to: Date } {
  return { from: startOfLocalDay(date), to: startOfLocalDay(addDays(date, 1)) }
}

/** `?date=YYYY-MM-DD`: the right shape, then a real calendar day (2026-13-45 has the shape but is not a date). */
export const DateQuery = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD')
    .refine(d => new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), 'not a real date'),
})
