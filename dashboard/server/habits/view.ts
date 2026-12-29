import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { queryRows } from '../lib/sql'
import { getTimer } from '../books/timer'
import { HOME_TZ, addDays, localDate, startOfLocalDay } from '../lib/dates'
import { readingBooksByDay } from '../insights/reading'
import type { DayStatus, GoalUnit, HabitCard, HabitDay, HabitHistory, HabitSchedule, HabitsToday, Streak, TimerView } from '../../shared/types/habits'
import { type JudgedDay, judge, plantsDay, streak, weekStart, weekStreak } from './engine'
import { activePlants, logIdsOn, plantLogs, plantRows } from './logs'
import { type WorkoutPlan, readPlan } from './opengymPlan'
import { type HabitRow, ensureBuiltins, glassMl, goalOn, listHabits } from './store'
import { JOURNAL_ENTRIES, chirpConnected, dayValues, doomAppsByDay, ensureJournal, ensureWorkouts, scheduleOf } from './values'

/** Streaks look back at most this many days. */
const WINDOW_DAYS = 400
const UNITS: Record<string, GoalUnit> = { water: 'ml', steps: 'steps', reading: 'min', doom: 'min' }
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
/** '42m', '1h', '1h 5m'. */
export function fmtMin(min: number): string {
  const total = Math.max(0, Math.round(min))
  const h = Math.floor(total / 60)
  const m = total % 60
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`
}
const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US')

export function scheduleText(s: HabitSchedule): string {
  if (s.type === 'daily') return 'Every day'
  if (s.type === 'perWeek') return `${plural(s.n, 'time')} a week`
  return s.days.length === 7 ? 'Every day' : s.days.map(d => DAY_NAMES[d - 1]).join(', ')
}

interface Context { today: string; plan: WorkoutPlan | null; journal: boolean; glassMl: number; plants: Awaited<ReturnType<typeof activePlants>>; plantLogs: Awaited<ReturnType<typeof plantLogs>> }

interface Scored { card: HabitCard; days: JudgedDay[] }

/**
 * The first day a habit is judged: log-kept habits from the day they were added, steps from the first step data,
 * Journaling from the first entry, the other data-kept ones up to a window back.
 */
async function firstDay(db: Db, h: HabitRow, ctx: Context): Promise<string | null> {
  const windowStart = addDays(ctx.today, -(WINDOW_DAYS - 1))
  let from = windowStart
  if (h.kind === 'water' || h.kind === 'custom') {
    // From the day it was added, or its first tap if that's earlier (a tap queued on the phone before the habit existed here).
    const [first] = await queryRows<{ at: Date | string | null }>(db, sql`select min(at) as at from habit_log where habit_id = ${h.id}`)
    const added = localDate(h.createdAt)
    const tapped = first?.at ? localDate(new Date(first.at)) : added
    from = tapped < added ? tapped : added
  }
  if (h.kind === 'steps') {
    // From the first day a phone sent steps: days before the app existed have no data and are never "missed".
    const [first] = await queryRows<{ at: Date | string | null }>(db, sql`select min(start_at) as at from health_bucket where metric = 'steps'`)
    from = first?.at ? localDate(new Date(first.at)) : ctx.today
  }
  if (h.kind === 'journal') {
    // From the first entry written in Chirp: days before it are never "missed".
    const [first] = await queryRows<{ at: Date | string | null }>(db, sql`select min(start_at) as at from event where ${JOURNAL_ENTRIES}`)
    from = first?.at ? localDate(new Date(first.at)) : ctx.today
  }
  if (h.kind === 'plants') {
    if (!ctx.plants.length) return null
    from = ctx.plants.reduce((a, p) => (p.addedOn < a ? p.addedOn : a), ctx.today)
  }
  return from < windowStart ? windowStart : from > ctx.today ? ctx.today : from
}

async function score(db: Db, h: HabitRow, ctx: Context): Promise<Scored> {
  const { today } = ctx
  const schedule = scheduleOf(h, ctx.plan)
  const from = await firstDay(db, h, ctx)
  const perWeek = schedule.type === 'perWeek'
  let days: JudgedDay[] = []
  let st: Streak = { current: 0, best: 0, unit: perWeek ? 'weeks' : 'days' }
  let weekCount = 0
  let n = 0

  if (from) {
    if (h.kind === 'plants') {
      const values = await dayValues(db, h, from, today)
      for (let d = from; d <= today; d = addDays(d, 1)) {
        days.push({ date: d, value: values.get(d)?.value ?? 0, goal: 1, status: plantsDay(ctx.plants, ctx.plantLogs, d, today).status })
      }
      st = streak(days, { countNotDue: true })
    } else {
      const values = await dayValues(db, h, from, today, { plan: ctx.plan })
      const goals = perWeek ? [{ fromDate: '2000-01-01', target: 1 }] : h.goals
      days = judge(h.kind, schedule, goals, values, from, today, today)
      if (perWeek) {
        // A day of an N-a-week habit is met when done; today stays open until then.
        days = days.map(d => (d.date === today && d.status !== 'met' ? { ...d, status: 'open' as DayStatus } : d))
        const weeks = new Map<string, number>()
        for (const d of days) weeks.set(weekStart(d.date), (weeks.get(weekStart(d.date)) ?? 0) + d.value)
        const thisWeek = weekStart(today)
        const nOf = (ws: string) => (h.key === 'workouts' ? schedule.n : goalOn(h.goals, addDays(ws, 6) < today ? addDays(ws, 6) : today))
        st = weekStreak([...weeks.entries()].map(([ws, count]) => ({ weekStart: ws, count, n: nOf(ws), current: ws === thisWeek })))
        weekCount = weeks.get(thisWeek) ?? 0
        n = nOf(thisWeek)
      } else {
        st = streak(days)
      }
    }
  }

  const todayDay = days.find(d => d.date === today)
  const value = todayDay?.value ?? 0
  let status: DayStatus = todayDay?.status ?? 'notDue'
  if (perWeek && status !== 'met' && weekCount >= n && n > 0) status = 'met'
  const goal = perWeek ? n : h.kind === 'plants' || h.key === 'workouts' || h.key === 'journal' ? 1 : goalOn(h.goals, today)

  const byDate = new Map(days.map(d => [d.date, d.status]))
  const monday = weekStart(today)
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map(d => (d > today ? 'notDue' : byDate.get(d) ?? 'notDue'))

  const card: HabitCard = {
    id: h.id,
    key: h.key,
    kind: h.kind,
    name: h.name,
    icon: h.icon,
    schedule,
    goal: { target: goal, unit: UNITS[h.kind] ?? 'times' },
    value,
    status,
    progressText: progressText(h, schedule, { value, goal, status, weekCount, n }, ctx),
    streak: st,
    week,
    todayLogIds: h.kind === 'water' || h.kind === 'custom' ? await logIdsOn(db, h.id, today) : [],
  }
  return { card, days }
}

function progressText(h: HabitRow, schedule: HabitSchedule, d: { value: number; goal: number; status: DayStatus; weekCount: number; n: number }, ctx: Context): string {
  switch (h.kind) {
    case 'water': return `${Math.round(d.value / ctx.glassMl)} of ${plural(Math.round(d.goal / ctx.glassMl), 'glass', 'glasses')}`
    case 'steps': return `${fmtInt(d.value)} of ${fmtInt(d.goal)}`
    case 'reading': return `${Math.round(d.value)} of ${Math.round(d.goal)} min`
    case 'doom': return `${fmtMin(d.value)} of ${fmtMin(d.goal)}`
    case 'plants': {
      if (!ctx.plants.length) return 'No plants yet'
      const due = plantsDay(ctx.plants, ctx.plantLogs, ctx.today, ctx.today).due.length
      return due ? `${plural(due, 'plant')} due` : 'All watered'
    }
    default:
      if (schedule.type === 'perWeek') return `${d.weekCount} of ${d.n} this week`
      if (d.status === 'met') return 'Done'
      if (h.kind === 'workouts') return d.status === 'notDue' ? 'Rest day' : 'Planned today'
      if (h.kind === 'journal') return 'Not yet today'
      return scheduleText(schedule)
  }
}

async function context(db: Db, today: string): Promise<Context> {
  await ensureBuiltins(db)
  const plan = await readPlan()
  await ensureWorkouts(db, plan)
  const journal = await chirpConnected(db)
  await ensureJournal(db, journal)
  const [glass, plants, logs] = await Promise.all([glassMl(db), activePlants(db), plantLogs(db)])
  return { today, plan, journal, glassMl: glass, plants, plantLogs: logs }
}

/** Habits shown now: not archived, Workouts only while openGym has a plan, Journaling only while Chirp is connected. */
const shown = (hs: HabitRow[], ctx: Context) => hs.filter(h => (h.key !== 'workouts' || ctx.plan !== null) && (h.key !== 'journal' || ctx.journal))

export async function buildHabitCards(db: Db, today: string): Promise<HabitCard[]> {
  const ctx = await context(db, today)
  return Promise.all(shown(await listHabits(db), ctx).map(h => score(db, h, ctx).then(s => s.card)))
}

export async function buildHabitCard(db: Db, h: HabitRow, today: string): Promise<HabitCard> {
  return (await score(db, h, await context(db, today))).card
}

export function timerView(t: Awaited<ReturnType<typeof getTimer>>): TimerView | null {
  if (!t) return null
  return { bookId: t.bookId, title: t.title, startedAt: t.startedAt, startPage: t.startPage, pages: t.pages, cover: t.cover, pausedAt: t.pausedAt, needsPage: t.needsPage }
}

/** Everything the phone's Today screen and widgets show (`GET /api/habits/today`). */
export async function buildHabitsToday(db: Db, today: string): Promise<HabitsToday> {
  const ctx = await context(db, today)
  const habits = await Promise.all(shown(await listHabits(db), ctx).map(h => score(db, h, ctx).then(s => s.card)))
  return { date: today, habits, plants: plantRows(ctx.plants, ctx.plantLogs, today), glassMl: ctx.glassMl, timer: timerView(await getTimer(db)) }
}

/** One habit's days in [from, to] (judged on each day's own goal), its streak, and what happened on each day. */
export async function buildHistory(db: Db, h: HabitRow, from: string, to: string, today: string): Promise<HabitHistory> {
  const ctx = await context(db, today)
  const { card, days } = await score(db, h, ctx)
  const out: HabitDay[] = days.filter(d => d.date >= from && d.date <= to)
  return { habit: card, days: out, streak: card.streak, details: await dayDetails(db, h, from, to) }
}

/**
 * Lines for a calendar day's dialog: each glass with its time and size, the own habit's ticks, the plants watered,
 * the books read, the doom-list apps, the workouts, the journal entries' first lines. Days with nothing to say are left out.
 */
export async function dayDetails(db: Db, h: HabitRow, from: string, to: string): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {}
  const add = (d: string, line: string) => (out[d] ??= []).push(line)
  const fromAt = startOfLocalDay(from).toISOString()
  const toAt = startOfLocalDay(addDays(to, 1)).toISOString()
  if (h.kind === 'water' || h.kind === 'custom') {
    const rows = await queryRows<{ d: string; t: string; amount: number }>(db, sql`
      select to_char(at at time zone ${HOME_TZ}, 'YYYY-MM-DD') as d, to_char(at at time zone ${HOME_TZ}, 'HH24:MI') as t, amount::float8 as amount
      from habit_log where habit_id = ${h.id} and undone_at is null and at >= ${fromAt}::timestamptz and at < ${toAt}::timestamptz
      order by at, id`)
    for (const r of rows) add(r.d, h.kind === 'water' ? `${r.t} · ${Math.round(Number(r.amount))} ml` : `Ticked ${r.t}`)
  } else if (h.kind === 'plants') {
    const rows = await queryRows<{ d: string; name: string }>(db, sql`
      select to_char(l.at at time zone ${HOME_TZ}, 'YYYY-MM-DD') as d, p.name, min(l.at) as first
      from habit_log l join plant p on p.id = l.plant_id
      where l.undone_at is null and l.at >= ${fromAt}::timestamptz and l.at < ${toAt}::timestamptz
      group by 1, 2 order by 1, 3`)
    for (const r of rows) add(r.d, r.name)
  } else if (h.kind === 'reading') {
    for (const [d, books] of await readingBooksByDay(db, from, to)) for (const b of books) add(d, `${b.title} · ${Math.round(b.minutes)} min`)
  } else if (h.kind === 'doom') {
    for (const [d, apps] of await doomAppsByDay(db, from, to)) {
      for (const [label, m] of [...apps].sort((a, b) => b[1] - a[1])) if (Math.round(m) > 0) add(d, `${label} · ${fmtMin(m)}`)
    }
  } else if (h.kind === 'workouts') {
    const rows = await queryRows<{ d: string; name: string | null }>(db, sql`
      select to_char(start_at at time zone ${HOME_TZ}, 'YYYY-MM-DD') as d, data->>'name' as name
      from event where source = 'opengym' and kind = 'workout' and start_at >= ${fromAt}::timestamptz and start_at < ${toAt}::timestamptz
      order by start_at`)
    for (const r of rows) add(r.d, r.name || 'Workout')
  } else if (h.kind === 'journal') {
    const rows = await queryRows<{ d: string; t: string; line: string | null }>(db, sql`
      select to_char(start_at at time zone ${HOME_TZ}, 'YYYY-MM-DD') as d, to_char(start_at at time zone ${HOME_TZ}, 'HH24:MI') as t, data->>'firstLine' as line
      from event where ${JOURNAL_ENTRIES} and start_at >= ${fromAt}::timestamptz and start_at < ${toAt}::timestamptz
      order by start_at, id`)
    for (const r of rows) add(r.d, r.line ? `${r.t} · ${r.line}` : r.t)
  }
  return out
}
