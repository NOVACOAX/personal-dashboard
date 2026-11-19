import { z } from 'zod'
import { addDays } from '../../lib/dates'
import { FIRST_SAVED_DAY } from '../../sources/wakatime/extras'
import type { CodingRangeKey } from '../../../shared/types/coding'

export const CodingRangeQuery = z.object({ range: z.enum(['today', '7d', '30d', 'year', 'all']).default('7d') })

const span = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1

/** The range's days (both ends included) and the equal-length period just before it. */
export function codingRange(range: CodingRangeKey, today: string): { from: string; to: string; prevFrom: string; prevTo: string } {
  const from = range === 'today' ? today
    : range === '7d' ? addDays(today, -6)
      : range === '30d' ? addDays(today, -29)
        : range === 'year' ? `${today.slice(0, 4)}-01-01`
          : FIRST_SAVED_DAY
  const prevTo = addDays(from, -1)
  return { from, to: today, prevFrom: addDays(prevTo, -(span(from, today) - 1)), prevTo }
}

/** Every date from `from` to `to`, both included. */
export function datesBetween(from: string, to: string): string[] {
  const n = Math.max(0, span(from, to))
  return Array.from({ length: n }, (_, i) => addDays(from, i))
}
