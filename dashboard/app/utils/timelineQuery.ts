import type { LaneKey } from '../../shared/types/insights'
import { isDateString, shiftDate } from './dates'

// What /timeline shows, read from the address: ?date=2026-11-14 (a day), ?week=2026-11-12 (the Monday-to-Sunday week
// holding that day), ?month=2026-11 (the whole month). All of it is string date math on calendar days, so the
// browser's time zone cannot move a day.
export type Zoom = 'day' | 'week' | 'month'
export type TimelineRange = { zoom: Zoom; from: string; to: string; date: string }

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/

const pad = (n: number) => String(n).padStart(2, '0')
/** Days in a month (1-12), leap years included. */
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()
/** Monday = 0 … Sunday = 6. */
const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7
/** The Monday of the week holding `date`. */
export const mondayOf = (date: string): string => shiftDate(date, -weekday(date))

/**
 * `date` is the anchor the zoom switcher carries between zooms: the given day, or for a bare month today when
 * today is in it, else the 1st. Nothing, or anything unreadable, is today's day.
 */
export function parseTimelineQuery(q: Record<string, string | undefined>, today: string): TimelineRange {
  const dayRange = (date: string): TimelineRange => ({ zoom: 'day', from: date, to: date, date })
  if (isDateString(q.date)) return dayRange(q.date)

  if (isDateString(q.week)) {
    const from = mondayOf(q.week)
    return { zoom: 'week', from, to: shiftDate(from, 6), date: q.week }
  }

  const raw = q.month
  const full = isDateString(raw)
  const m = full ? MONTH.exec(raw.slice(0, 7)) : typeof raw === 'string' ? MONTH.exec(raw) : null
  if (m) {
    const [year, month] = [Number(m[1]), Number(m[2])]
    const first = `${m[1]}-${m[2]}-01`
    const to = `${m[1]}-${m[2]}-${pad(daysIn(year, month))}`
    const date = full ? raw : today >= first && today <= to ? today : first
    return { zoom: 'month', from: first, to, date }
  }
  return dayRange(today)
}

/** The anchor one day, week or month on (dir = 1) or back (dir = -1). A month step keeps the day of the month, clamped. */
export function stepAnchor(zoom: Zoom, date: string, dir: 1 | -1): string {
  if (zoom === 'day') return shiftDate(date, dir)
  if (zoom === 'week') return shiftDate(date, 7 * dir)
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number]
  const index = y * 12 + (mo - 1) + dir
  const year = Math.floor(index / 12)
  const month = (index % 12) + 1
  return `${year}-${pad(month)}-${pad(Math.min(d, daysIn(year, month)))}`
}

/** The address query for a zoom and anchor. A day that is today is the bare page. */
export function anchorQuery(zoom: Zoom, date: string, today: string): Record<string, string> {
  if (zoom === 'week') return { week: mondayOf(date) }
  if (zoom === 'month') return { month: date }
  return date === today ? {} : { date }
}

// ---- source chips (day zoom): ?src=coding,music, a comma list of lane keys ----

/** Every lane that gets a chip, in the order the rows are drawn. */
export const SOURCE_KEYS: LaneKey[] = ['calendar', 'coding', 'music', 'watching', 'reading', 'workout', 'mac', 'iphone', 'android', 'web', 'photos', 'journal', 'weighin']

/** The lanes that are on. No `src` means all of them, an empty one means none, and unknown keys are ignored. */
export function parseSources(raw: string | undefined): LaneKey[] {
  if (raw === undefined) return SOURCE_KEYS
  if (raw === '') return []
  const asked = new Set(raw.split(','))
  const on = SOURCE_KEYS.filter(k => asked.has(k))
  return on.length ? on : SOURCE_KEYS
}

/** The `src` value for these lanes, or undefined (leave the parameter out) when every lane is on. */
export function sourcesQuery(on: LaneKey[]): string | undefined {
  return SOURCE_KEYS.every(k => on.includes(k)) ? undefined : SOURCE_KEYS.filter(k => on.includes(k)).join(',')
}
