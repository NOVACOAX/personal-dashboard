import type { Db } from '../db/client'
import { listEvents } from '../events/store'
import { readPlanDetail } from '../habits/opengymPlan'
import { addDays, localDate, startOfLocalDay } from '../lib/dates'
import { OPENGYM_DIR } from '../sources/opengym/read'
import type { UpcomingDay, UpcomingEvent, UpcomingView } from '../../shared/types/upcoming'
import { laneOf } from './lanes'

const DAYS = 7
const DAY_MS = 86_400_000
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
/** 1 = Mon … 7 = Sun for a YYYY-MM-DD day. */
const isoWeekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7

/**
 * The seven local days after `date`: calendar events and the openGym plan's workouts. A timed event belongs to the day
 * it starts (one crossing midnight is not repeated); an all-day event, or a timed one of a day or more, shows as
 * all-day on every day it covers.
 */
export async function buildUpcoming(db: Db, date: string, planDir = OPENGYM_DIR()): Promise<UpcomingView> {
  const dates = Array.from({ length: DAYS }, (_, i) => addDays(date, i + 1))
  const [rows, { plan, names }] = await Promise.all([
    listEvents(db, { from: startOfLocalDay(dates[0]!), to: startOfLocalDay(addDays(date, DAYS + 1)) }),
    readPlanDetail(planDir),
  ])
  const byDay = new Map<string, UpcomingEvent[]>(dates.map(d => [d, []]))

  for (const e of rows) {
    if (laneOf(e) !== 'calendar') continue
    const d = e.data as Record<string, unknown>
    const allDay = d.allDay === true
    const ev: UpcomingEvent = {
      start: e.startAt.toISOString(),
      end: allDay || !e.endAt ? null : e.endAt.toISOString(),
      allDay,
      title: str(d.title) ?? '(no title)',
      location: str(d.location),
    }
    const until = e.endAt ?? new Date(e.startAt.getTime() + DAY_MS)
    // A timed event of a day or more (a trip, a conference) reads as all-day on each day it covers.
    if (!allDay && (!e.endAt || until.getTime() - e.startAt.getTime() < DAY_MS)) {
      byDay.get(localDate(e.startAt))?.push(ev)
      continue
    }
    const spanning: UpcomingEvent = { ...ev, allDay: true, end: null }
    for (const day of dates) {
      if (startOfLocalDay(day) < until && startOfLocalDay(addDays(day, 1)) > e.startAt) byDay.get(day)!.push(spanning)
    }
  }

  const weekdays = plan && 'weekdays' in plan ? new Set(plan.weekdays) : null
  const days: UpcomingDay[] = dates.map(day => ({
    date: day,
    // listEvents is ordered by start; a stable sort puts all-day events first and keeps that order.
    events: byDay.get(day)!.sort((a, b) => Number(b.allDay) - Number(a.allDay)),
    workout: weekdays?.has(isoWeekday(day)) ? { names: names[isoWeekday(day)] ?? [] } : null,
  }))
  return { from: dates[0]!, to: dates[DAYS - 1]!, days, perWeek: plan && 'perWeek' in plan ? plan.perWeek : null }
}
