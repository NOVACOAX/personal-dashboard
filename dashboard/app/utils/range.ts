import type { PageRangeKey } from './pageRange'
import { isDateString, shiftDate, todayLocal } from './dates'
import { PAGE_RANGES, pageRangeDates } from './pageRange'

// One date range for a page: a preset ("30 days" moves with today) or two days picked on the calendar.
// In the address as ?range=7d, or ?from=YYYY-MM-DD&to=YYYY-MM-DD. Ranges end by today and span at most 400 days
// (the server's cap), so an address typed by hand is clamped rather than refused.
export type PickedRange = { preset: PageRangeKey } | { from: string; to: string }

/** The server answers at most 400 days per call. */
export const RANGE_MAX_DAYS = 400

const DEFAULT: PickedRange = { preset: '30d' }
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
const isPreset = (v: unknown): v is PageRangeKey => PAGE_RANGES.some(r => r.id === v)

/** Two days in either order, ending by today, at most 400 days (the end is kept, the start moves). */
export function clampRange(a: string, b: string, today: string = todayLocal()): { from: string; to: string } {
  let from = a <= b ? a : b
  let to = a <= b ? b : a
  if (to > today) to = today
  if (from > to) from = to
  if (daysBetween(from, to) + 1 > RANGE_MAX_DAYS) from = shiftDate(to, -(RANGE_MAX_DAYS - 1))
  return { from, to }
}

/** The page's range from its address: ?from&to wins over ?range; anything unreadable is `fallback`. */
export function rangeFromQuery(q: Record<string, unknown>, fallback: PickedRange, today: string = todayLocal()): PickedRange {
  if (isDateString(q.from) && isDateString(q.to)) return clampRange(q.from, q.to, today)
  if (isPreset(q.range)) return { preset: q.range }
  return fallback
}

/** The address for a range. The page's default preset (30 days unless given) is left out. */
export function rangeToQuery(r: PickedRange, fallback: PickedRange = DEFAULT): { range?: string; from?: string; to?: string } {
  if ('preset' in r) return 'preset' in fallback && fallback.preset === r.preset ? {} : { range: r.preset }
  return { from: r.from, to: r.to }
}

/** The first and last day (both included) and the number of days. */
export function rangeDates(r: PickedRange, today: string = todayLocal()): { from: string; to: string; days: number } {
  if ('preset' in r) return pageRangeDates(r.preset, today)
  return { from: r.from, to: r.to, days: daysBetween(r.from, r.to) + 1 }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const parts = (d: string) => ({ y: d.slice(0, 4), m: MONTHS[Number(d.slice(5, 7)) - 1]!, d: String(Number(d.slice(8, 10))) })

/** "30 days", or the dates: "3 – 19 Nov 2026", "28 Oct – 3 Nov 2026", "28 Dec 2025 – 3 Jan 2026", "19 Nov 2026". */
export function rangeLabel(r: PickedRange, _today: string = todayLocal()): string {
  if ('preset' in r) return PAGE_RANGES.find(p => p.id === r.preset)!.label
  const a = parts(r.from)
  const b = parts(r.to)
  if (r.from === r.to) return `${b.d} ${b.m} ${b.y}`
  if (a.y !== b.y) return `${a.d} ${a.m} ${a.y} – ${b.d} ${b.m} ${b.y}`
  if (a.m !== b.m) return `${a.d} ${a.m} – ${b.d} ${b.m} ${b.y}`
  return `${a.d} – ${b.d} ${b.m} ${b.y}`
}

/** Same range? (A preset never equals a custom one, even on the same days.) */
export function sameRange(a: PickedRange, b: PickedRange): boolean {
  if ('preset' in a || 'preset' in b) return 'preset' in a && 'preset' in b && a.preset === b.preset
  return a.from === b.from && a.to === b.to
}
