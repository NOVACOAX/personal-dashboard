// Day handling for pages. All days are Nairobi calendar days (same zone as server/lib/dates.ts HOME_TZ),
// whatever zone the browser is in. Nairobi has no daylight saving, so its offset is a fixed +03:00.
const HOME_TZ = 'Africa/Nairobi'
const DAY_MS = 86_400_000

const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: HOME_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const longFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
const monthFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' })
const dayMonthFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' })
const shortFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })

/** The Nairobi calendar date (YYYY-MM-DD) of an instant. */
export const localDateOf = (iso: string | Date): string => ymd.format(typeof iso === 'string' ? new Date(iso) : iso)

/** Today's Nairobi date. */
export const todayLocal = (now: Date = new Date()): string => ymd.format(now)

/** A real calendar date written YYYY-MM-DD (not 2026-02-30). */
export function isDateString(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

/** Add whole days to a YYYY-MM-DD date. */
export function shiftDate(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
}

/** The day's start and the next day's start, as ISO instants (for `from` / `to` query parameters). */
export function dayBounds(date: string): { from: string; to: string } {
  return {
    from: new Date(`${date}T00:00:00+03:00`).toISOString(),
    to: new Date(`${shiftDate(date, 1)}T00:00:00+03:00`).toISOString(),
  }
}

/** 'Wednesday, 18 November' */
export const fmtLongDate = (date: string): string => longFmt.format(new Date(`${date}T00:00:00Z`)).replace(/^(\w+) /, '$1, ')

/** 'Wed 18 Nov' */
export const fmtShortDate = (date: string): string => shortFmt.format(new Date(`${date}T00:00:00Z`)).replace(/,/g, '')

/** 'November 2026' */
export const fmtMonthYear = (date: string): string => monthFmt.format(new Date(`${date}T00:00:00Z`))

/** '9 November' */
export const fmtDayMonth = (date: string): string => dayMonthFmt.format(new Date(`${date}T00:00:00Z`))
