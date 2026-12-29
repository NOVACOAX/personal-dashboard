import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import type { EventRow } from '../events/store'
import { dailySteps } from '../health/steps'
import { HOME_TZ, addDays, startOfLocalDay } from '../lib/dates'
import { queryRows } from '../lib/sql'
import { datesBetween } from '../insights/coding/range'
import { doomLabel, getDoomSettings } from '../insights/doom'
import { laneOf } from '../insights/lanes'
import { readingMinutesByDay } from '../insights/reading'
import type { HabitSchedule } from '../../shared/types/habits'
import { type DayValue, dueOn } from './engine'
import { type WorkoutPlan, readPlan } from './opengymPlan'
import { getSourceConfig } from '../lib/sourceConfig'
import { type HabitRow, JOURNAL, WORKOUTS, addBuiltin } from './store'

export interface ValueContext { plan?: WorkoutPlan | null }

const round1 = (n: number) => Math.round(n * 10) / 10

/** The Workouts habit's schedule follows the openGym plan. */
export function planSchedule(plan: WorkoutPlan | null): HabitSchedule {
  if (!plan) return { type: 'weekdays', days: [] }
  return 'weekdays' in plan ? { type: 'weekdays', days: plan.weekdays } : { type: 'perWeek', n: plan.perWeek }
}

/** The Workouts habit appears by itself the first time openGym has a plan (spec §5). */
export async function ensureWorkouts(db: Db, plan: WorkoutPlan | null): Promise<void> {
  if (plan) await addBuiltin(db, WORKOUTS, WORKOUTS.target)
}

/** Whether Chirp Journal is connected: the Journaling habit appears, and shows, only then. */
export const chirpConnected = async (db: Db) => Boolean(await getSourceConfig(db, 'chirp'))

/** The Journaling habit appears by itself the first time Chirp Journal is connected. */
export async function ensureJournal(db: Db, connected: boolean): Promise<void> {
  if (connected) await addBuiltin(db, JOURNAL, JOURNAL.target)
}

/**
 * Chirp entries the user wrote, by their local day: entries the dashboard sent from a book (`fromDashboard`) don't
 * count. Clip and vault entries never reach the event table.
 */
export const JOURNAL_ENTRIES = sql`source = 'chirp' and kind = 'entry' and coalesce((data->>'fromDashboard')::boolean, false) = false`

/** A habit's schedule as it applies now (Workouts: the openGym plan). */
export const scheduleOf = (h: HabitRow, plan: WorkoutPlan | null) => (h.key === 'workouts' ? planSchedule(plan) : h.schedule)

/**
 * Each day's value from `from` to `to` (local days, every day present): water ml and own-habit ticks from the logs
 * (by the local day of the tap, not of its arrival), steps as Today counts them, reading minutes as the Reading page
 * counts them, doom-scrolling minutes as Today's doom tile counts them, openGym workouts, Chirp entries written. `due` follows the schedule;
 * `hasData` is false only for a doom day with no screen time at all.
 */
export async function dayValues(db: Db, h: HabitRow, from: string, to: string, ctx: ValueContext = {}): Promise<Map<string, DayValue>> {
  const plan = h.key === 'workouts' ? (ctx.plan !== undefined ? ctx.plan : await readPlan()) : null
  const schedule = scheduleOf(h, plan)
  const out = new Map<string, DayValue>(datesBetween(from, to).map(d => [d, { value: 0, due: dueOn(schedule, d), hasData: true }]))
  const set = (d: string, value: number) => {
    const v = out.get(d)
    if (v) v.value = value
  }
  const fromAt = startOfLocalDay(from).toISOString()
  const toAt = startOfLocalDay(addDays(to, 1)).toISOString()
  switch (h.kind) {
    case 'water':
    case 'plants':
    case 'custom': {
      const rows = await queryRows<{ d: string; amount: number; n: number }>(db, sql`
        select to_char(at at time zone ${HOME_TZ}, 'YYYY-MM-DD') as d, sum(amount)::float8 as amount, count(*)::int as n
        from habit_log where habit_id = ${h.id} and undone_at is null and at >= ${fromAt}::timestamptz and at < ${toAt}::timestamptz
        group by 1`)
      for (const r of rows) set(r.d, h.kind === 'water' ? Number(r.amount) : Number(r.n))
      break
    }
    case 'steps':
      for (const s of await dailySteps(db, from, to)) set(s.date, s.steps)
      break
    case 'reading':
      for (const [d, m] of await readingMinutesByDay(db, from, to)) set(d, m)
      break
    case 'doom':
      for (const [d, v] of await doomByDay(db, from, to)) out.set(d, v)
      break
    case 'workouts': {
      const rows = await queryRows<{ d: string; n: number }>(db, sql`
        select to_char(start_at at time zone ${HOME_TZ}, 'YYYY-MM-DD') as d, count(*)::int as n
        from event where source = 'opengym' and kind = 'workout' and start_at >= ${fromAt}::timestamptz and start_at < ${toAt}::timestamptz
        group by 1`)
      for (const r of rows) set(r.d, Number(r.n))
      break
    }
    case 'journal': {
      const rows = await queryRows<{ d: string; n: number }>(db, sql`
        select to_char(start_at at time zone ${HOME_TZ}, 'YYYY-MM-DD') as d, count(*)::int as n
        from event where ${JOURNAL_ENTRIES} and start_at >= ${fromAt}::timestamptz and start_at < ${toAt}::timestamptz
        group by 1`)
      for (const r of rows) set(r.d, Number(r.n))
      break
    }
  }
  return out
}

/**
 * Doom-scrolling minutes per local day, exactly as Today's doom tile counts them: phone apps (iPhone, Android) and
 * Chrome sites on the doom list, each event clipped to the day. Summed in SQL per day and app so a year stays cheap
 * (about 60 ms for a year on the server).
 */
async function doomByDay(db: Db, from: string, to: string): Promise<Map<string, DayValue>> {
  return (await doomDays(db, from, to)).values
}

/** Doom-scrolling minutes per day and per doom-list app (Instagram, X, …), for a calendar's day. */
export async function doomAppsByDay(db: Db, from: string, to: string): Promise<Map<string, Map<string, number>>> {
  return (await doomDays(db, from, to)).apps
}

async function doomDays(db: Db, from: string, to: string): Promise<{ values: Map<string, DayValue>; apps: Map<string, Map<string, number>> }> {
  const { list } = await getDoomSettings(db)
  // Each event is split at the local midnights it crosses (a lateral series per event), which stays fast over a
  // year; joining every day to every event took about a second on the server.
  const fromAt = startOfLocalDay(from).toISOString()
  const toAt = startOfLocalDay(addDays(to, 1)).toISOString()
  const rows = await queryRows<{ day: string; source: string; kind: string; platform: string | null; bundle_id: string | null; domain: string | null; minutes: number }>(db, sql`
    select to_char(d.day, 'YYYY-MM-DD') as day, e.source, e.kind, e.data->>'platform' as platform, e.data->>'bundleId' as bundle_id, e.data->>'domain' as domain,
           (sum(greatest(0, extract(epoch from (
             least(coalesce(e.end_at, e.start_at), (d.day + interval '1 day') at time zone ${HOME_TZ}) - greatest(e.start_at, d.day at time zone ${HOME_TZ})
           )))) / 60)::float8 as minutes
    from event e
    cross join lateral generate_series(
      date_trunc('day', e.start_at at time zone ${HOME_TZ}),
      date_trunc('day', coalesce(e.end_at, e.start_at) at time zone ${HOME_TZ}),
      interval '1 day') d(day)
    where ((e.source = 'screentime' and e.kind = 'app') or (e.source = 'web' and e.kind = 'visit'))
      and e.start_at >= ${fromAt}::timestamptz - interval '2 days' and e.start_at < ${toAt}::timestamptz
      and d.day >= ${from}::date and d.day <= ${to}::date
      -- An event ending exactly at midnight belongs to the day before only (as listEvents has it).
      and (e.start_at >= d.day at time zone ${HOME_TZ} or e.end_at > d.day at time zone ${HOME_TZ})
    group by 1, 2, 3, 4, 5, 6`)
  const acc = new Map<string, { app: number; web: number }>()
  const apps = new Map<string, Map<string, number>>()
  for (const r of rows) {
    const a = acc.get(r.day) ?? { app: 0, web: 0 }
    acc.set(r.day, a)
    const e = { source: r.source, kind: r.kind, data: { platform: r.platform, bundleId: r.bundle_id, domain: r.domain } } as unknown as EventRow
    const lane = laneOf(e)
    const label = doomLabel(e, list)
    if (!label) continue
    if (lane === 'iphone' || lane === 'android') a.app += Number(r.minutes)
    else if (lane === 'web') a.web += Number(r.minutes)
    else continue
    const day = apps.get(r.day) ?? new Map<string, number>()
    day.set(label, (day.get(label) ?? 0) + Number(r.minutes))
    apps.set(r.day, day)
  }
  const values = new Map(datesBetween(from, to).map((d) => {
    const a = acc.get(d)
    return [d, { value: a ? round1(round1(a.app) + round1(a.web)) : 0, due: true, hasData: !!a }] as [string, DayValue]
  }))
  return { values, apps }
}
