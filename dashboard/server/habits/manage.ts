import { and, eq, isNull, max } from 'drizzle-orm'
import type { Db } from '../db/client'
import { habit, habitGoal } from '../db/schema'
import { DoomLimitSchema } from '../insights/doom'
import { addDays } from '../lib/dates'
import { setSetting } from '../settings/store'
import type { HabitCard, HabitSchedule } from '../../shared/types/habits'
import { HabitError } from './logs'
import { FIRST_GOAL_DATE, GLASS_ML_KEY, getHabit, listHabits, once, setGoal } from './store'
import { buildHabitCard } from './view'

export async function habitOr404(db: Db, id: number) {
  const h = await getHabit(db, id)
  if (!h) throw new HabitError(404, 'No such habit')
  return h
}

/** Adds an own habit; a replay of the same `clientId` returns the first one. Its goal: N for N-a-week, else `target` (1). */
export async function createHabit(db: Db, b: { clientId: string; name: string; icon: string; schedule: HabitSchedule; target?: number }, today: string): Promise<HabitCard> {
  const [{ top } = { top: null }] = await db.select({ top: max(habit.position) }).from(habit)
  const [row] = await db.insert(habit).values({ kind: 'custom', name: b.name, icon: b.icon, schedule: b.schedule, position: (top ?? 0) + 1, clientId: b.clientId })
    .onConflictDoNothing({ target: habit.clientId }).returning({ id: habit.id })
  if (row) {
    const target = b.schedule.type === 'perWeek' ? b.schedule.n : b.target ?? 1
    await db.insert(habitGoal).values({ habitId: row.id, fromDate: FIRST_GOAL_DATE, target })
  }
  const id = row?.id ?? (await db.select({ id: habit.id }).from(habit).where(eq(habit.clientId, b.clientId)))[0]!.id
  return buildHabitCard(db, (await getHabit(db, id))!, today)
}

/** Renames, re-icons, re-orders an own habit or changes its schedule (an N-a-week change applies from today). */
export async function updateHabit(db: Db, id: number, b: { clientId?: string; name?: string; icon?: string; schedule?: HabitSchedule; position?: number }, today: string): Promise<HabitCard> {
  const h = await habitOr404(db, id)
  if (b.schedule && h.kind !== 'custom') throw new HabitError(400, `${h.name} follows its own schedule`)
  await once(db, b.clientId, 'habit:edit', async () => {
    const set: Partial<typeof habit.$inferInsert> = {}
    if (b.name !== undefined) set.name = b.name
    if (b.icon !== undefined) set.icon = b.icon
    if (b.schedule !== undefined) set.schedule = b.schedule
    if (b.position !== undefined) set.position = b.position
    if (Object.keys(set).length) await db.update(habit).set(set).where(eq(habit.id, id))
    if (b.schedule?.type === 'perWeek') await setGoal(db, id, b.schedule.n, today)
    // From N a week to every day or chosen days: one tick a day again.
    else if (b.schedule && h.schedule.type === 'perWeek') await setGoal(db, id, 1, today)
    return true
  })
  return buildHabitCard(db, (await getHabit(db, id))!, today)
}

/** Archives an own habit (its history stays). Built-ins can't be removed. */
export async function archiveHabit(db: Db, id: number, now: Date): Promise<{ ok: true }> {
  const h = await habitOr404(db, id)
  if (h.kind !== 'custom') throw new HabitError(400, 'Built-in habits can\'t be removed')
  await db.update(habit).set({ archivedAt: now }).where(and(eq(habit.id, id), isNull(habit.archivedAt)))
  return { ok: true }
}

const LIMITS: Record<string, [number, number, boolean]> = {
  water: [100, 20_000, true], steps: [100, 200_000, true], reading: [1, 1440, true], doom: [5, 600, true], custom: [1, 100, true],
}

/**
 * Changes a habit's goal from `fromDate` (today by default; the phone's own day within a day of the server's, else
 * today) on. Earlier days keep theirs. Doom-scrolling's goal is also the web's doom-scroll limit; the
 * water goal can carry the glass size.
 */
export async function changeGoal(db: Db, id: number, b: { clientId?: string; target: number; glassMl?: number; fromDate?: string }, today: string): Promise<HabitCard> {
  const h = await habitOr404(db, id)
  if (h.kind === 'plants') throw new HabitError(400, 'Plants follow each plant\'s days')
  if (h.kind === 'workouts') throw new HabitError(400, 'Workouts follow your openGym plan')
  if (h.kind === 'journal') throw new HabitError(400, 'Journaling counts the days you write')
  // The phone's own day, if it's within a day of the server's; a change that waited offline longer counts from today.
  let from = b.fromDate ?? today
  if (from > addDays(today, 1)) throw new HabitError(400, 'A new goal starts today')
  if (from < addDays(today, -1)) from = today
  const perWeek = h.schedule.type === 'perWeek'
  const [lo, hi, whole] = perWeek ? [1, 7, true] : LIMITS[h.kind]!
  if (b.target < lo || b.target > hi || (whole && !Number.isInteger(b.target))) throw new HabitError(400, `The goal must be a whole number from ${lo} to ${hi}`)
  if (h.kind === 'doom') DoomLimitSchema.parse(b.target)
  await once(db, b.clientId, 'habit:goal', async () => {
    await setGoal(db, id, b.target, from)
    if (h.kind === 'doom') await setSetting(db, 'screentime.doomLimitMin', b.target)
    if (h.kind === 'water' && b.glassMl !== undefined) await setSetting(db, GLASS_ML_KEY, b.glassMl)
    if (perWeek) await db.update(habit).set({ schedule: { type: 'perWeek', n: b.target } }).where(eq(habit.id, id))
    return true
  })
  return buildHabitCard(db, (await getHabit(db, id))!, today)
}

/** The web's doom-scroll limit changed: the doom habit's goal follows from today. */
export async function doomLimitChanged(db: Db, limitMin: number, today: string): Promise<void> {
  const doom = (await listHabits(db)).find(h => h.key === 'doom')
  if (doom) await setGoal(db, doom.id, limitMin, today)
}
