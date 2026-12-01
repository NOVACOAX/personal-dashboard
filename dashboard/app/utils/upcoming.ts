import type { UpcomingDay } from '~~/shared/types/upcoming'
import { fmtClock, fmtMinutes } from './format'

/** Events a day shows in Coming up before "+N more". */
export const UPCOMING_LIMIT = 3

export type UpcomingLine =
  | { kind: 'event'; when: string; title: string; sub: string }
  | { kind: 'workout'; when: ''; title: string; sub: '' }

/** A day's lines in Coming up: the planned workout first (never cut), then its events, cut to the limit unless expanded. */
export function upcomingRows(day: UpcomingDay, expanded: boolean): { lines: UpcomingLine[]; hidden: number } {
  const shown = expanded ? day.events : day.events.slice(0, UPCOMING_LIMIT)
  const lines: UpcomingLine[] = shown.map(e => ({
    kind: 'event',
    when: e.allDay ? 'All day' : fmtClock(e.start),
    title: e.title,
    sub: e.location ?? (!e.allDay && e.end ? fmtMinutes((Date.parse(e.end) - Date.parse(e.start)) / 60_000) : ''),
  }))
  if (day.workout) lines.unshift({ kind: 'workout', when: '', title: day.workout.names.join(' + ') || 'Workout', sub: '' })
  return { lines, hidden: day.events.length - shown.length }
}

const weekdayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' })

/** 'Thu', 3 for 2026-12-03. */
export function upcomingDayLabel(date: string): { weekday: string; day: number } {
  return { weekday: weekdayFmt.format(new Date(`${date}T00:00:00Z`)), day: Number(date.slice(8)) }
}
