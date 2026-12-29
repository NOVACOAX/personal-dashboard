import type { DayStatus, HabitCard, HabitSchedule, PlantRow, Streak } from '~~/shared/types/habits'

// How a habit looks on the web, matching Hearth (apps/flutter/lib/habits/look.dart): its colour, icon and ring.

const COLORS = {
  water: 'var(--c-water)', plants: 'var(--c-plant)', steps: 'var(--c-steps)', reading: 'var(--c-read)',
  doom: 'var(--c-doom)', workouts: 'var(--c-workout)', journal: 'var(--c-journal)', custom: 'var(--brand)',
} satisfies Record<HabitCard['kind'], string>
export const habitColor = (card: Pick<HabitCard, 'kind'>): string => COLORS[card.kind]

/** The icons Hearth offers for your own habits (Material Symbols names, as the dashboard stores them). */
export const OWN_HABIT_ICONS = ['self_improvement', 'edit_note', 'language', 'bedtime', 'medication', 'piano', 'sports_tennis', 'cleaning_services', 'call', 'spa', 'brush', 'star'] as const

/** The lucide icon (component name) drawn for a stored Material Symbols name. */
const ICONS = {
  water_drop: 'Droplet', potted_plant: 'Sprout', directions_walk: 'Footprints', menu_book: 'BookOpen', swipe_vertical: 'Smartphone',
  fitness_center: 'Dumbbell', self_improvement: 'PersonStanding', edit_note: 'NotebookPen', language: 'Languages', bedtime: 'Moon',
  medication: 'Pill', piano: 'Piano', sports_tennis: 'Trophy', cleaning_services: 'SprayCan', call: 'Phone', spa: 'Flower2', brush: 'Brush', star: 'Star',
} satisfies Record<string, string>
export const habitIconName = (name: string): string => (ICONS as Record<string, string>)[name] ?? 'CircleCheck'

/** How full today's ring is, 0–1 (doom: how much of the limit is used; plants: the share not due). */
export function ringFill(card: HabitCard, plants: PlantRow[]): number {
  if (card.kind === 'plants') return plants.length ? plants.filter(p => p.dueInDays > 0).length / plants.length : 0
  if (card.status === 'met') return 1
  const goal = card.goal.target
  return goal > 0 ? Math.min(1, Math.max(0, card.value / goal)) : 0
}

export const streakWords = (s: Streak): string => `${s.current} ${s.unit === 'weeks' ? (s.current === 1 ? 'week' : 'weeks') : (s.current === 1 ? 'day' : 'days')}`

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export function scheduleWords(s: HabitSchedule): string {
  if (s.type === 'perWeek') return `${s.n} ${s.n === 1 ? 'time' : 'times'} a week`
  if (s.type === 'weekdays') return s.days.length === 7 ? 'Every day' : s.days.map(d => DAY_NAMES[d - 1]).join(', ')
  return 'Every day'
}

/** Days met, and days that were due (met or missed), from the dashboard's own statuses. */
export function metOfDue(days: { status: DayStatus | 'none' }[]): { met: number; due: number } {
  const met = days.filter(d => d.status === 'met').length
  return { met, due: met + days.filter(d => d.status === 'missed').length }
}

const SHORT = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' })
const DAY_MONTH = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const apart = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

/** "watered Thu" within the week, else "watered 12 Nov"; "Not watered yet". */
export function wateredWords(last: string | null, today: string): string {
  if (!last) return 'Not watered yet'
  const ago = apart(last, today)
  if (ago === 0) return 'watered today'
  if (ago === 1) return 'watered yesterday'
  const d = new Date(`${last}T00:00:00Z`)
  return ago < 7 ? `watered ${SHORT.format(d)}` : `watered ${DAY_MONTH.format(d)}`
}

export function dueWords(dueInDays: number): string {
  if (dueInDays === 0) return 'Due today'
  if (dueInDays === 1) return 'Tomorrow'
  if (dueInDays < 0) return `${-dueInDays} ${dueInDays === -1 ? 'day' : 'days'} late`
  return `In ${dueInDays} days`
}
