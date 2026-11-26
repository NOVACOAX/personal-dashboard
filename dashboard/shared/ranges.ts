// One range model for every data page, shared by the pages and the server (which checks saved ranges with it).
// A range is a preset ("30 days" moves with today) or two days picked on the calendar.

export type RangePreset = 'today' | '7d' | '30d' | 'year' | '180d' | '365d' | 'all'
export type PickedRange = { preset: RangePreset } | { from: string; to: string }
export type RangePage = 'music' | 'watching' | 'reading' | 'screentime' | 'workouts' | 'coding' | 'codingInsights' | 'places' | 'habits'

export const RANGE_PRESETS = {
  'today': { label: 'Today', phrase: 'today' },
  '7d': { label: '7 days', phrase: 'the last 7 days' },
  '30d': { label: '30 days', phrase: 'the last 30 days' },
  'year': { label: 'This year', phrase: 'this year' },
  '180d': { label: '6 months', phrase: 'the last 6 months' },
  '365d': { label: '12 months', phrase: 'the last 12 months' },
  'all': { label: 'All', phrase: 'all time' },
} satisfies Record<RangePreset, { label: string; phrase: string }>

const SOURCE_PAGE = { presets: ['today', '7d', '30d', 'year'] as RangePreset[], default: '30d' as RangePreset }

/** Which presets each page offers, and the one it opens on. */
export const RANGE_PAGES = {
  music: SOURCE_PAGE,
  watching: SOURCE_PAGE,
  reading: SOURCE_PAGE,
  screentime: SOURCE_PAGE,
  workouts: SOURCE_PAGE,
  coding: { presets: ['today', '7d', '30d', 'year', 'all'], default: '7d' },
  codingInsights: { presets: ['30d', '180d', '365d', 'all'], default: '365d' },
  places: { presets: ['today', '7d', '30d', 'year', 'all'], default: '7d' },
  // Habit calendars and health charts; "today" alone is in the cards already.
  habits: { presets: ['7d', '30d', '180d', '365d'], default: '30d' },
} satisfies Record<RangePage, { presets: RangePreset[]; default: RangePreset }>

/** The first day WakaTime's history is saved for (Coding's "All"). */
export const CODING_FIRST_DAY = '2026-01-28'

/** The server answers at most 400 days per call. */
export const RANGE_MAX_DAYS = 400

export const isRangePage = (v: unknown): v is RangePage => typeof v === 'string' && Object.hasOwn(RANGE_PAGES, v)

/** A real calendar date written YYYY-MM-DD (not 2026-02-30). */
export function isYmd(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

/** Days from a to b (b − a), both YYYY-MM-DD. */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

/**
 * A range this page can show: a preset it offers, or two real days in order spanning at most 400 days.
 * (Not "ends by today": the server can't know the client's today, so the page clamps that.)
 */
export function isRangeFor(page: RangePage, v: unknown): v is PickedRange {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  if ('preset' in o) return (RANGE_PAGES[page].presets as string[]).includes(o.preset as string)
  return isYmd(o.from) && isYmd(o.to) && o.from <= o.to && daysBetween(o.from, o.to) + 1 <= RANGE_MAX_DAYS
}
