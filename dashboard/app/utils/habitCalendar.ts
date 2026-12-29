import type { DayStatus, HabitDay, HabitKind } from '~~/shared/types/habits'

// A habit's calendar on the web, laid out from the dashboard's own day statuses (never worked out here).

/** A day in the range the history doesn't cover yet (before the habit or its data existed): never "missed". */
export type CalendarStatus = DayStatus | 'none'
export type CalendarCell = { date: string; status: CalendarStatus; value: number; goal: number }

const DAY_MS = 86_400_000
const shift = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
const daysApart = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS)
/** 0 = Monday … 6 = Sunday. */
const weekdayOf = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7

function cellsByDate(days: HabitDay[]): (date: string) => CalendarCell {
  const byDate = new Map(days.map(d => [d.date, d]))
  return (date) => {
    const d = byDate.get(date)
    return d ? { date, status: d.status, value: d.value, goal: d.goal } : { date, status: 'none', value: 0, goal: 0 }
  }
}

/** Over six months (183 days) the calendar shows a row per month instead of a row per week. */
export const calendarMode = (from: string, to: string): 'weeks' | 'months' => (daysApart(from, to) + 1 > 183 ? 'months' : 'weeks')

/** Rows of Monday to Sunday, oldest week first; cells outside `from`…`to` are null. */
export function calendarWeeks(days: HabitDay[], from: string, to: string): { weekStart: string; cells: (CalendarCell | null)[] }[] {
  const cell = cellsByDate(days)
  const weeks: { weekStart: string; cells: (CalendarCell | null)[] }[] = []
  for (let start = shift(from, -weekdayOf(from)); start <= to; start = shift(start, 7)) {
    weeks.push({ weekStart: start, cells: Array.from({ length: 7 }, (_, i) => {
      const date = shift(start, i)
      return date < from || date > to ? null : cell(date)
    }) })
  }
  return weeks
}

/** Rows of one month each (`YYYY-MM`), newest first, 31 cells; days outside the month or range are null. */
export function calendarMonths(days: HabitDay[], from: string, to: string): { month: string; cells: (CalendarCell | null)[] }[] {
  const cell = cellsByDate(days)
  const rows: { month: string; cells: (CalendarCell | null)[] }[] = []
  for (let m = to.slice(0, 7); m >= from.slice(0, 7);) {
    const [y, mo] = m.split('-').map(Number) as [number, number]
    // The month's length by arithmetic: never build "2026-02-30" (Safari can't parse it).
    const len = new Date(Date.UTC(y, mo, 0)).getUTCDate()
    rows.push({ month: m, cells: Array.from({ length: 31 }, (_, i) => {
      const date = `${m}-${String(i + 1).padStart(2, '0')}`
      return i >= len || date < from || date > to ? null : cell(date)
    }) })
    m = mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`
  }
  return rows
}

const grouped = (n: number) => Math.round(n).toLocaleString('en')
/** Minutes as Hearth writes them: '42m', '1h', '1h 15m'. */
export function hearthMinutes(m: number): string {
  const total = Math.max(0, Math.round(m))
  const h = Math.floor(total / 60)
  const r = total % 60
  return h === 0 ? `${r}m` : r === 0 ? `${h}h` : `${h}h ${r}m`
}

/** A day's value against that day's goal, worded as in Hearth's list view. */
export function dayValueText(kind: HabitKind, d: HabitDay): string {
  switch (kind) {
    case 'water': return `${grouped(d.value)} of ${grouped(d.goal)} ml`
    case 'steps': return `${grouped(d.value)} of ${grouped(d.goal)}`
    case 'reading': return `${Math.round(d.value)} of ${Math.round(d.goal)} min`
    case 'doom': return `${hearthMinutes(d.value)} of ${hearthMinutes(d.goal)}`
    case 'plants': return d.value > 0 ? `Watered ${d.value} ${d.value === 1 ? 'plant' : 'plants'}` : '—'
    case 'journal': return d.value > 0 ? `${d.value} ${d.value === 1 ? 'entry' : 'entries'}` : '—'
    default: return d.value > 0 ? 'Done' : '—'
  }
}

/** The list view: newest day first, with the day dialog's detail lines. */
export function calendarList(days: HabitDay[], details: Record<string, string[]>, kind: HabitKind): { date: string; status: DayStatus; text: string; lines: string[] }[] {
  return [...days].sort((a, b) => (a.date < b.date ? 1 : -1)).map(d => ({ date: d.date, status: d.status, text: dayValueText(kind, d), lines: details[d.date] ?? [] }))
}

/** Status words, as in Hearth. */
export const STATUS_WORDS = { met: 'Met', missed: 'Missed', notDue: 'Not due', open: 'Today', none: 'No data yet' } satisfies Record<CalendarStatus, string>

/**
 * A cell of the habit calendar card. A day keeps its own status; a week or month is `share` (days met of days due,
 * drawn as a fill), `notDue` when nothing was due, or `none` when the dashboard has no day in it.
 */
export type OverviewCell = { from: string; to: string; status: CalendarStatus | 'share'; met: number; due: number }

/** The card's cells over the range: per day up to 92 days, per Monday week up to 183, else per month. */
export function overviewCells(days: HabitDay[], from: string, to: string): { unit: 'day' | 'week' | 'month'; cells: OverviewCell[] } {
  const n = daysApart(from, to) + 1
  const all = calendarWeeks(days, from, to).flatMap(w => w.cells).filter((c): c is CalendarCell => c !== null)
  const tally = (s: CalendarStatus) => ({ met: s === 'met' ? 1 : 0, due: s === 'met' || s === 'missed' ? 1 : 0 })
  if (n <= 92) return { unit: 'day', cells: all.map(c => ({ from: c.date, to: c.date, status: c.status, ...tally(c.status) })) }
  const unit = n <= 183 ? 'week' : 'month'
  const keyOf = (date: string) => (unit === 'week' ? shift(date, -weekdayOf(date)) : date.slice(0, 7))
  const groups = new Map<string, CalendarCell[]>()
  for (const c of all) groups.set(keyOf(c.date), [...(groups.get(keyOf(c.date)) ?? []), c])
  return { unit, cells: [...groups.values()].map((g) => {
    const met = g.filter(c => c.status === 'met').length
    const due = met + g.filter(c => c.status === 'missed').length
    const status = g.every(c => c.status === 'none') ? 'none' : due ? 'share' : 'notDue'
    return { from: g[0]!.date, to: g.at(-1)!.date, status, met, due }
  }) }
}
