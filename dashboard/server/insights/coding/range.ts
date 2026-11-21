import { z } from 'zod'
import { addDays } from '../../lib/dates'
import { MAX_RANGE_DAYS, previousRange } from '../../places/range'
import { FIRST_SAVED_DAY } from '../../sources/wakatime/extras'
import { YmdDay } from '../window'
import type { CodingRangeKey } from '../../../shared/types/coding'

const span = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1

/**
 * `?range=<preset>` or `?from=YYYY-MM-DD&to=YYYY-MM-DD` (at most 400 days; it wins when both are given).
 * Gives `{ range }` or `{ from, to }`.
 */
export function spanQuery<T extends string>(presets: z.ZodType<T>, fallback: T) {
  return z.object({ range: presets.optional(), from: YmdDay.optional(), to: YmdDay.optional() })
    .refine(q => !(q.from && q.to) || q.from <= q.to, 'to must not be before from')
    .refine(q => !(q.from && q.to) || span(q.from, q.to) <= MAX_RANGE_DAYS, `range must be at most ${MAX_RANGE_DAYS} days`)
    .transform((q): { range: T } | { from: string; to: string } => (q.from && q.to ? { from: q.from, to: q.to } : { range: q.range ?? fallback }))
}

export const CodingSpanQuery = spanQuery(z.enum(['today', '7d', '30d', 'year', 'all']), '7d')

/** The range's days (both ends included), the equal-length period just before it, and whether it is "All". */
export function codingSpan(q: z.infer<typeof CodingSpanQuery>, today: string): { from: string; to: string; prevFrom: string; prevTo: string; all: boolean } {
  if (!('range' in q)) {
    const prev = previousRange(q)
    return { from: q.from, to: q.to, prevFrom: prev.from, prevTo: prev.to, all: false }
  }
  const range: CodingRangeKey = q.range
  const from = range === 'today' ? today
    : range === '7d' ? addDays(today, -6)
      : range === '30d' ? addDays(today, -29)
        : range === 'year' ? `${today.slice(0, 4)}-01-01`
          : FIRST_SAVED_DAY
  const prevTo = addDays(from, -1)
  return { from, to: today, prevFrom: addDays(prevTo, -(span(from, today) - 1)), prevTo, all: range === 'all' }
}

/** Every date from `from` to `to`, both included. */
export function datesBetween(from: string, to: string): string[] {
  const n = Math.max(0, span(from, to))
  return Array.from({ length: n }, (_, i) => addDays(from, i))
}
