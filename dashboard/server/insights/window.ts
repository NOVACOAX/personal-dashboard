import { addDays, startOfLocalDay } from '../lib/dates'

/** Local midnight to the next local midnight, for a YYYY-MM-DD day. */
export function dayWindow(date: string): { from: Date; to: Date } {
  return { from: startOfLocalDay(date), to: startOfLocalDay(addDays(date, 1)) }
}
