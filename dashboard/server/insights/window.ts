import { z } from 'zod'
import { addDays, startOfLocalDay } from '../lib/dates'

/** Local midnight to the next local midnight, for a YYYY-MM-DD day. */
export function dayWindow(date: string): { from: Date; to: Date } {
  return { from: startOfLocalDay(date), to: startOfLocalDay(addDays(date, 1)) }
}

/** A real calendar day as YYYY-MM-DD (2026-13-45 has the shape but is not a date). */
export const YmdDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD')
  .refine((d) => {
    const t = new Date(`${d}T00:00:00Z`)
    return !Number.isNaN(t.getTime()) && t.toISOString().startsWith(d)
  }, 'not a real date')

/** `?date=YYYY-MM-DD`. */
export const DateQuery = z.object({ date: YmdDay })
