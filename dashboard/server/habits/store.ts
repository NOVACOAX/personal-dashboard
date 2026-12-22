import { asc, eq, inArray, isNull } from 'drizzle-orm'
import type { Db } from '../db/client'
import { clientAction, habit, habitGoal } from '../db/schema'
import { getDoomSettings } from '../insights/doom'
import { getSetting } from '../settings/store'
import type { BuiltinKey, HabitKind, HabitSchedule } from '../../shared/types/habits'

export interface Goal { fromDate: string; target: number }
export interface HabitRow {
  id: number
  key: BuiltinKey | null
  kind: HabitKind
  name: string
  icon: string
  schedule: HabitSchedule
  position: number
  archivedAt: Date | null
  createdAt: Date
  goals: Goal[]
}

/** Goals start long before any data, so every past day has one. */
export const FIRST_GOAL_DATE = '2000-01-01'
export const GLASS_ML_KEY = 'habits.water.glassMl'
export const DEFAULT_GLASS_ML = 250

const BUILTINS: { key: BuiltinKey; name: string; icon: string; target: number; position: number }[] = [
  { key: 'water', name: 'Water', icon: 'water_drop', target: 2000, position: 0 },
  { key: 'plants', name: 'Plants', icon: 'potted_plant', target: 1, position: 1 },
  { key: 'steps', name: 'Steps', icon: 'directions_walk', target: 8000, position: 2 },
  { key: 'reading', name: 'Reading', icon: 'menu_book', target: 20, position: 3 },
  { key: 'doom', name: 'Doom-scrolling', icon: 'swipe_vertical', target: 60, position: 4 },
]
export const WORKOUTS = { key: 'workouts' as const, name: 'Workouts', icon: 'fitness_center', target: 1, position: 5 }
export const JOURNAL = { key: 'journal' as const, name: 'Journaling', icon: 'edit_note', target: 1, position: 6 }

/**
 * Creates the built-in habits (spec §5) that don't exist yet, each with its default goal from the first goal date.
 * Doom-scrolling's first goal is the web's doom-scroll limit. Idempotent and cheap: habits routes call it first.
 */
export async function ensureBuiltins(db: Db): Promise<void> {
  const have = new Set((await db.select({ key: habit.key }).from(habit)).map(r => r.key))
  const missing = BUILTINS.filter(b => !have.has(b.key))
  if (!missing.length) return
  const doomLimit = (await getDoomSettings(db)).limitMin
  for (const b of missing) await addBuiltin(db, b, b.key === 'doom' ? doomLimit : b.target)
}

/** Adds one built-in habit (also used for Workouts, the first time openGym has a plan). */
export async function addBuiltin(db: Db, b: { key: BuiltinKey; name: string; icon: string; position: number }, target: number): Promise<void> {
  const [row] = await db.insert(habit).values({ key: b.key, kind: b.key, name: b.name, icon: b.icon, schedule: { type: 'daily' }, position: b.position })
    .onConflictDoNothing({ target: habit.key }).returning({ id: habit.id })
  if (row) await db.insert(habitGoal).values({ habitId: row.id, fromDate: FIRST_GOAL_DATE, target }).onConflictDoNothing()
}

/** The goal on a day: the one with the latest `fromDate` on or before it (the earliest one before all of them). */
export function goalOn(goals: Goal[], date: string): number {
  let best: Goal | undefined
  let first: Goal | undefined
  for (const g of goals) {
    if (!first || g.fromDate < first.fromDate) first = g
    if (g.fromDate <= date && (!best || g.fromDate > best.fromDate)) best = g
  }
  return (best ?? first)?.target ?? 0
}

/** Sets a habit's goal from a day on; a second change on the same day replaces the first. */
export async function setGoal(db: Db, habitId: number, target: number, fromDate: string): Promise<void> {
  await db.insert(habitGoal).values({ habitId, fromDate, target })
    .onConflictDoUpdate({ target: [habitGoal.habitId, habitGoal.fromDate], set: { target } })
}

/** Habits in their order, each with its goal history. Archived ones only when asked. */
export async function listHabits(db: Db, opts: { includeArchived?: boolean } = {}): Promise<HabitRow[]> {
  const rows = await db.select().from(habit)
    .where(opts.includeArchived ? undefined : isNull(habit.archivedAt))
    .orderBy(asc(habit.position), asc(habit.id))
  if (!rows.length) return []
  const goals = await db.select().from(habitGoal).where(inArray(habitGoal.habitId, rows.map(r => r.id)))
  return rows.map(r => ({
    id: r.id,
    key: r.key as BuiltinKey | null,
    kind: r.kind as HabitKind,
    name: r.name,
    icon: r.icon,
    schedule: r.schedule,
    position: r.position,
    archivedAt: r.archivedAt,
    createdAt: r.createdAt,
    goals: goals.filter(g => g.habitId === r.id).map(g => ({ fromDate: g.fromDate, target: g.target })),
  }))
}

export async function getHabit(db: Db, id: number): Promise<HabitRow | null> {
  return (await listHabits(db, { includeArchived: true })).find(h => h.id === id) ?? null
}

export async function glassMl(db: Db): Promise<number> {
  const v = await getSetting<unknown>(db, GLASS_ML_KEY)
  return typeof v === 'number' && v >= 50 && v <= 2000 ? v : DEFAULT_GLASS_ML
}

/**
 * Runs `fn` once per `clientId` and stores its answer; a replay returns the stored answer without running `fn`.
 * A failed `fn` stores nothing, so a retry runs again. No `clientId` → just runs (the web's own buttons).
 */
export async function once<T>(db: Db, clientId: string | undefined, kind: string, fn: () => Promise<T>): Promise<T> {
  if (!clientId) return fn()
  const [done] = await db.select().from(clientAction).where(eq(clientAction.clientId, clientId))
  if (done) return done.result as T
  const result = await fn()
  const [row] = await db.insert(clientAction).values({ clientId, kind, result: (result ?? null) as unknown })
    .onConflictDoNothing().returning({ clientId: clientAction.clientId })
  if (row) return result
  // Two copies raced: the first one stored wins.
  const [stored] = await db.select().from(clientAction).where(eq(clientAction.clientId, clientId))
  return (stored?.result ?? result) as T
}
