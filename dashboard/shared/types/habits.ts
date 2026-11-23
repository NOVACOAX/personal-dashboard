/** Habits (stage 2 build 2): shared by the dashboard API and its tests. The phone parses the same JSON. */

export type BuiltinKey = 'water' | 'plants' | 'steps' | 'reading' | 'doom' | 'workouts'
export type HabitKind = BuiltinKey | 'custom'

/** Weekdays are 1 = Monday … 7 = Sunday. `perWeek` weeks run Monday to Sunday. */
export type HabitSchedule =
  | { type: 'daily' }
  | { type: 'weekdays'; days: number[] }
  | { type: 'perWeek'; n: number }

/** `open`: today, not met yet and still possible. */
export type DayStatus = 'met' | 'missed' | 'notDue' | 'open'

export type GoalUnit = 'ml' | 'steps' | 'min' | 'times'

export interface Streak { current: number; best: number; unit: 'days' | 'weeks' }

export interface HabitCard {
  id: number
  key: BuiltinKey | null
  kind: HabitKind
  name: string
  icon: string
  schedule: HabitSchedule
  goal: { target: number; unit: GoalUnit }
  value: number
  status: DayStatus
  progressText: string
  streak: Streak
  /** Monday to Sunday of this week; days after today are `notDue`. */
  week: DayStatus[]
  /** Client ids of today's not-undone logs, oldest first (water and own habits). */
  todayLogIds: string[]
}

export interface PlantRow {
  id: number
  name: string
  everyDays: number
  lastWatered: string | null
  /** Days until due; 0 = due today, negative = that many days late. */
  dueInDays: number
}

/** The one paper-book timer. Elapsed = (pausedAt ?? now) − startedAt: a short pause moves `startedAt` later. */
export interface TimerView {
  bookId: number
  title: string
  startedAt: string
  startPage: number
  /** The book's page count, when known: the page reached can't be past it. */
  pages: number | null
  /** `/api/images/…` path of the book's cover, or null. */
  cover: string | null
  pausedAt: string | null
  /** Stopped without a page: waiting for the page reached (the clock stopped at `pausedAt`). */
  needsPage: boolean
}

export interface HabitsToday {
  date: string
  habits: HabitCard[]
  plants: PlantRow[]
  glassMl: number
  timer: TimerView | null
}

export interface HabitDay { date: string; value: number; goal: number; status: DayStatus }

export interface HabitHistory {
  habit: HabitCard
  days: HabitDay[]
  streak: Streak
  /** What happened on each day, as lines for the calendar's day dialog ("09:12 · 250 ml", "Basil"). */
  details: Record<string, string[]>
}
