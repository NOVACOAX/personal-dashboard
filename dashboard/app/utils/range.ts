import type { PickedRange, RangePage, RangePreset } from '~~/shared/ranges'
import { daysBetween, isRangeFor, RANGE_MAX_DAYS, RANGE_PAGES, RANGE_PRESETS } from '~~/shared/ranges'
import { isDateString, shiftDate, todayLocal } from './dates'

// A page's range in the address: ?range=7d for a preset, ?from=YYYY-MM-DD&to=YYYY-MM-DD for picked days. Ranges end
// by today and span at most 400 days (the server's cap), so an address typed by hand is clamped rather than refused.
export type { PickedRange, RangePage, RangePreset } from '~~/shared/ranges'
export { RANGE_MAX_DAYS } from '~~/shared/ranges'

const offers = (page: RangePage, v: unknown): v is RangePreset => (RANGE_PAGES[page].presets as string[]).includes(v as string)

/** Two days in either order, ending by today, at most 400 days (the end is kept, the start moves). */
export function clampRange(a: string, b: string, today: string = todayLocal()): { from: string; to: string } {
  let from = a <= b ? a : b
  let to = a <= b ? b : a
  if (to > today) to = today
  if (from > to) from = to
  if (daysBetween(from, to) + 1 > RANGE_MAX_DAYS) from = shiftDate(to, -(RANGE_MAX_DAYS - 1))
  return { from, to }
}

/** The range in the address: ?from&to wins over ?range; null when there is none the page can show. */
export function rangeFromQuery(q: Record<string, unknown>, page: RangePage, today: string = todayLocal()): PickedRange | null {
  if (isDateString(q.from) && isDateString(q.to)) return clampRange(q.from, q.to, today)
  // Insights' "This year" was the last 365 days; it is "12 months" now, and old links keep working.
  if (page === 'codingInsights' && q.range === 'year') return { preset: '365d' }
  if (offers(page, q.range)) return { preset: q.range }
  return null
}

/** The page's address for a range: its other keys kept, range/from/to replaced, its default preset left out. */
export function withRange(q: Record<string, unknown>, r: PickedRange, page: RangePage): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(q)) if (k !== 'range' && k !== 'from' && k !== 'to' && typeof v === 'string') out[k] = v
  if (!('preset' in r)) return { ...out, from: r.from, to: r.to }
  return r.preset === RANGE_PAGES[page].default ? out : { ...out, range: r.preset }
}

/** The page's address with one other choice changed (Music's source, Reading's sort, …); the range stays. */
export function withKey(q: Record<string, unknown>, key: string, value: string, dflt: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(q)) if (k !== key && typeof v === 'string') out[k] = v
  return value === dflt ? out : { ...out, [key]: value }
}

/** The first and last day (both included) and the number of days. "All" starts at `allFrom` (at most 400 days). */
export function rangeDates(r: PickedRange, today: string = todayLocal(), allFrom: string | null = null): { from: string; to: string; days: number } {
  if (!('preset' in r)) return { from: r.from, to: r.to, days: daysBetween(r.from, r.to) + 1 }
  const back: Record<Exclude<RangePreset, 'year' | 'all'>, number> = { 'today': 1, '7d': 7, '30d': 30, '180d': 180, '365d': 365 }
  const from = r.preset === 'year'
    ? `${today.slice(0, 4)}-01-01`
    : r.preset === 'all'
      ? clampRange(allFrom ?? '0000-01-01', today, today).from
      : shiftDate(today, -(back[r.preset] - 1))
  return { from, to: today, days: daysBetween(from, today) + 1 }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const parts = (d: string) => ({ y: d.slice(0, 4), m: MONTHS[Number(d.slice(5, 7)) - 1]!, d: String(Number(d.slice(8, 10))) })
const dayText = (d: string) => { const p = parts(d); return `${p.d} ${p.m} ${p.y}` }

/** "30 days", or the dates: "3 – 19 Nov 2026", "28 Oct – 3 Nov 2026", "28 Dec 2025 – 3 Jan 2026", "19 Nov 2026". */
export function rangeLabel(r: PickedRange): string {
  if ('preset' in r) return RANGE_PRESETS[r.preset].label
  const a = parts(r.from)
  const b = parts(r.to)
  if (r.from === r.to) return dayText(r.to)
  if (a.y !== b.y) return `${a.d} ${a.m} ${a.y} – ${b.d} ${b.m} ${b.y}`
  if (a.m !== b.m) return `${a.d} ${a.m} – ${b.d} ${b.m} ${b.y}`
  return `${a.d} – ${b.d} ${b.m} ${b.y}`
}

/** The range in a sentence: "the last 30 days", "since 28 Jan 2026", "on 19 Nov 2026", "from 3 to 19 Nov 2026". */
export function rangePhrase(r: PickedRange, allFrom: string | null = null): string {
  if ('preset' in r) return r.preset === 'all' && allFrom ? `since ${dayText(allFrom)}` : RANGE_PRESETS[r.preset].phrase
  const a = parts(r.from)
  const b = parts(r.to)
  if (r.from === r.to) return `on ${dayText(r.to)}`
  if (a.y !== b.y) return `from ${a.d} ${a.m} ${a.y} to ${b.d} ${b.m} ${b.y}`
  if (a.m !== b.m) return `from ${a.d} ${a.m} to ${b.d} ${b.m} ${b.y}`
  return `from ${a.d} to ${b.d} ${b.m} ${b.y}`
}

/** A cache key that differs for every distinct range; a preset's key changes at midnight. */
export function rangeKey(r: PickedRange, today: string = todayLocal()): string {
  return 'preset' in r ? `${r.preset}@${today}` : `${r.from}..${r.to}`
}

export type SavedRanges = Partial<Record<RangePage, PickedRange>>

/**
 * The range a page opens on: the address's, else the saved one (if the page can still show it; a custom one is
 * clamped to end by today), else the page's default. `from` says which, so only a saved one is put in the address.
 */
export function initialRange(q: Record<string, unknown>, saved: SavedRanges, page: RangePage, today: string = todayLocal()): { range: PickedRange; from: 'address' | 'saved' | 'default' } {
  const inAddress = rangeFromQuery(q, page, today)
  if (inAddress) return { range: inAddress, from: 'address' }
  const s = saved[page]
  if (isRangeFor(page, s)) return { range: 'preset' in s ? { preset: s.preset } : clampRange(s.from, s.to, today), from: 'saved' }
  return { range: { preset: RANGE_PAGES[page].default }, from: 'default' }
}

/** The saved ranges, or nothing saved when the call fails, answers junk or takes longer than `timeoutMs`. */
export async function loadSavedRanges(fetcher: () => Promise<unknown>, timeoutMs = 2000): Promise<SavedRanges> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs) })
  try {
    const v = await Promise.race([fetcher(), late])
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? v as SavedRanges : {}
  }
  catch {
    return {}
  }
  finally {
    clearTimeout(timer)
  }
}

/** The page's presets as switch options. */
export const presetOptions = (page: RangePage) => RANGE_PAGES[page].presets.map(id => ({ id, label: RANGE_PRESETS[id].label }))

/** The preset in the address, else the page's default (until the page moves to usePageRange). */
export function presetOf(q: Record<string, unknown>, page: RangePage): RangePreset {
  const r = rangeFromQuery(q, page)
  return r && 'preset' in r ? r.preset : RANGE_PAGES[page].default
}

/** Same range? (A preset never equals a custom one, even on the same days.) */
export function sameRange(a: PickedRange, b: PickedRange): boolean {
  if ('preset' in a || 'preset' in b) return 'preset' in a && 'preset' in b && a.preset === b.preset
  return a.from === b.from && a.to === b.to
}
