/**
 * The habit score, pure: per-day statuses and streaks from per-day values and goal history (spec §5). The dashboard
 * is the only place this runs; the phone shows the answers.
 */
import { addDays } from '../lib/dates'
import { datesBetween } from '../insights/coding/range'
import type { DayStatus, HabitKind, HabitSchedule, Streak } from '../../shared/types/habits'
import { type Goal, goalOn } from './store'

export interface DayInput { value: number; goal: number; due: boolean; isToday: boolean; hasData: boolean }
export interface DayValue { value: number; due: boolean; hasData: boolean }
export interface JudgedDay { date: string; value: number; goal: number; status: DayStatus }

/** 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay()
  return d === 0 ? 7 : d
}

/** The Monday of a date's week. */
export const weekStart = (date: string) => addDays(date, 1 - isoWeekday(date))

/** Whether a schedule asks for the habit on a day. N-a-week habits are never due on a single day. */
export function dueOn(schedule: HabitSchedule, date: string): boolean {
  if (schedule.type === 'daily') return true
  if (schedule.type === 'weekdays') return schedule.days.includes(isoWeekday(date))
  return false
}

/**
 * At-least goals are met at the goal, still `open` today, `missed` once past. Doom-scrolling is a stay-under goal:
 * met at or under the limit (today stays `open` until the day ends), missed as soon as it goes over, and a past day
 * with no screen-time data at all is `notDue`. A day the schedule doesn't ask for is `notDue` unless it was met.
 */
export function dayStatus(kind: HabitKind, d: DayInput): DayStatus {
  if (kind === 'doom') {
    if (!d.isToday && !d.hasData) return 'notDue'
    if (d.value > d.goal) return 'missed'
    return d.isToday ? 'open' : 'met'
  }
  if (d.value >= d.goal) return 'met'
  if (!d.due) return 'notDue'
  return d.isToday ? 'open' : 'missed'
}

/** Each day from `from` to `to` judged on the goal it had then. Days after `today` are left out. */
export function judge(kind: HabitKind, schedule: HabitSchedule, goals: Goal[], values: Map<string, DayValue>, from: string, to: string, today: string): JudgedDay[] {
  return datesBetween(from, to < today ? to : today).map((date) => {
    const v = values.get(date)
    const goal = goalOn(goals, date)
    const value = v?.value ?? 0
    const due = v?.due ?? dueOn(schedule, date)
    return { date, value, goal, status: dayStatus(kind, { value, goal, due, isToday: date === today, hasData: v?.hasData ?? false }) }
  })
}

/**
 * Met days in a row (oldest first in, current = the run that reaches the last day). `notDue` neither counts nor
 * breaks, `missed` breaks, today's `open` doesn't break: the streak so far stands. Plants count every day with
 * nothing overdue (`countNotDue`).
 */
export function streak(days: { status: DayStatus }[], opts: { countNotDue?: boolean } = {}): Streak {
  let run = 0
  let best = 0
  for (const d of days) {
    if (d.status === 'met' || (opts.countNotDue && d.status === 'notDue')) run++
    else if (d.status === 'missed') run = 0
    best = Math.max(best, run)
  }
  return { current: run, best, unit: 'days' }
}

/** N-a-week habits: weeks (Mon–Sun) with at least N in a row. The current week counts once met and never breaks. */
export function weekStreak(weeks: { weekStart: string; count: number; n: number; current: boolean }[]): Streak {
  let run = 0
  let best = 0
  for (const w of weeks) {
    if (w.count >= w.n) run++
    else if (!w.current) run = 0
    best = Math.max(best, run)
  }
  return { current: run, best, unit: 'weeks' }
}

export interface PlantInput { id: number; everyDays: number; addedOn: string }
export interface PlantLog { plantId: number; date: string }

/** When a plant next needs water, as of the start of `date`: its last watering before then + N days, or the day it was added. */
export function plantDueDate(p: PlantInput, logs: PlantLog[], date: string): string | null {
  if (p.addedOn > date) return null
  let last: string | null = null
  for (const l of logs) if (l.plantId === p.id && l.date < date && (!last || l.date > last)) last = l.date
  return last ? addDays(last, p.everyDays) : p.addedOn
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

/**
 * The plants on a day. A plant is due once its due date has come and it hasn't been watered that day. A past day is
 * `missed` if any plant was still due at its end; today is `open` while any is due; otherwise `met` if any plant was
 * watered that day, else `notDue`.
 */
export function plantsDay(plants: PlantInput[], logs: PlantLog[], date: string, today: string): { status: DayStatus; due: { plantId: number; daysLate: number }[] } {
  const due: { plantId: number; daysLate: number }[] = []
  let watered = false
  for (const p of plants) {
    const dueDate = plantDueDate(p, logs, date)
    if (!dueDate) continue
    const wateredToday = logs.some(l => l.plantId === p.id && l.date === date)
    if (wateredToday) watered = true
    else if (dueDate <= date) due.push({ plantId: p.id, daysLate: daysBetween(dueDate, date) })
  }
  const status: DayStatus = due.length ? (date === today ? 'open' : 'missed') : watered ? 'met' : 'notDue'
  return { status, due }
}
