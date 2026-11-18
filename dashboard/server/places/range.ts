import { z } from 'zod'
import { YmdDay } from '../insights/window'
import { addDays, startOfLocalDay } from '../lib/dates'

export const MAX_RANGE_DAYS = 400

/** `?from=YYYY-MM-DD&to=YYYY-MM-DD`, both days included, at most 400 days. */
export const RangeQuery = z.object({ from: YmdDay, to: YmdDay })
  .refine(q => q.to >= q.from, 'to must not be before from')
  .refine(q => daysBetween(q.from, q.to) + 1 <= MAX_RANGE_DAYS, `range must be at most ${MAX_RANGE_DAYS} days`)

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

/** Local midnight at the start of `from` to local midnight after `to`. */
export function rangeWindow(q: { from: string; to: string }): { from: Date; to: Date } {
  return { from: startOfLocalDay(q.from), to: startOfLocalDay(addDays(q.to, 1)) }
}

/** The equal-length range that ends the day before `from`. */
export function previousRange(q: { from: string; to: string }): { from: string; to: string } {
  const days = daysBetween(q.from, q.to) + 1
  return { from: addDays(q.from, -days), to: addDays(q.from, -1) }
}
