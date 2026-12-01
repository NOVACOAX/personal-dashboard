import type { Db } from '../db/client'
import { listEvents } from '../events/store'
import { readPlanDetail } from '../habits/opengymPlan'
import { addDays, localDate, startOfLocalDay } from '../lib/dates'
import { OPENGYM_DIR } from '../sources/opengym/read'
import type { UpcomingDay, UpcomingEvent, UpcomingView } from '../../shared/types/upcoming'
import { laneOf } from './lanes'

const DAYS = 7
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
/** 1 = Mon … 7 = Sun for a YYYY-MM-DD day. */
const isoWeekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7

/**
 * The seven local days after `date`: calendar events and the openGym plan's workouts. A timed event belongs to the day
 * it starts (one crossing midnight is not repeated); an all-day event shows on every day it covers.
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
    if (!allDay) {
      byDay.get(localDate(e.startAt))?.push(ev)
      continue
    }
    const end = e.endAt ?? new Date(e.startAt.getTime() + 86_400_000)
    for (const day of dates) {
      const t = startOfLocalDay(day)
      if (t >= e.startAt && t < end) byDay.get(day)!.push(ev)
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
