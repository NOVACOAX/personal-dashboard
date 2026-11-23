import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { clientAction, habitLog, plant } from '../db/schema'
import { HOME_TZ, addDays, localDate } from '../lib/dates'
import { queryRows } from '../lib/sql'
import type { PlantRow } from '../../shared/types/habits'
import { type PlantInput, type PlantLog, plantDueDate } from './engine'
import { type HabitRow, glassMl, listHabits } from './store'

/** A refused habits request; `status` is the HTTP status the route answers with. */
export class HabitError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export interface LogInput { clientId: string; habitKey?: 'water' | 'plants'; habitId?: number; at: string; utcOffsetMin?: number; amount?: number; plantIds?: number[] }

export async function findHabit(db: Db, ref: { habitKey?: string; habitId?: number }): Promise<HabitRow> {
  const h = (await listHabits(db)).find(x => (ref.habitId !== undefined ? x.id === ref.habitId : x.key === ref.habitKey))
  if (!h) throw new HabitError(404, 'No such habit')
  return h
}

/**
 * One tap, stored once: a glass (the current glass size unless given), an own habit ticked, or plants watered.
 * Plants with no `plantIds` water every plant that's due on the tap's day, or all plants when none is due. A replay
 * of the same `clientId` adds nothing, even if other plants have come due since.
 */
export async function addLog(db: Db, b: LogInput): Promise<{ ok: true }> {
  const h = await findHabit(db, b)
  const at = new Date(b.at)
  // An undo that reached the dashboard before its tap left a note: the tap is stored already undone.
  const [undone] = await db.select({ at: clientAction.at }).from(clientAction).where(eq(clientAction.clientId, `undo:${b.clientId}`))
  const base = { clientId: b.clientId, habitId: h.id, at, utcOffsetMin: b.utcOffsetMin ?? null, undoneAt: undone?.at ?? null }
  if (h.kind === 'water') {
    await db.insert(habitLog).values({ ...base, amount: b.amount ?? await glassMl(db) }).onConflictDoNothing()
  } else if (h.kind === 'custom') {
    await db.insert(habitLog).values({ ...base, amount: 1 }).onConflictDoNothing()
  } else if (h.kind === 'plants') {
    const [seen] = await db.select({ id: habitLog.id }).from(habitLog).where(eq(habitLog.clientId, b.clientId)).limit(1)
    if (seen) return { ok: true }
    const plants = await activePlants(db)
    let ids: number[]
    if (b.plantIds?.length) {
      ids = plants.filter(p => b.plantIds!.includes(p.id)).map(p => p.id)
      if (!ids.length) throw new HabitError(404, 'No such plant')
    } else {
      const day = localDate(at)
      const logs = await plantLogs(db)
      const due = plants.filter((p) => {
        const d = plantDueDate(p, logs, day)
        return d !== null && d <= day && !logs.some(l => l.plantId === p.id && l.date === day)
      })
      ids = (due.length ? due : plants).map(p => p.id)
    }
    if (ids.length) await db.insert(habitLog).values(ids.map(plantId => ({ ...base, plantId }))).onConflictDoNothing()
  } else {
    throw new HabitError(400, `${h.name} is counted from your data`)
  }
  return { ok: true }
}

/**
 * Takes a tap back (every row of a "Water all"). Undoing twice still answers ok; a tap the server hasn't seen yet
 * answers ok too and is undone when it arrives.
 */
export async function undoLog(db: Db, target: string, now: Date): Promise<{ ok: true; missing?: true }> {
  const rows = await db.select({ id: habitLog.id }).from(habitLog).where(eq(habitLog.clientId, target)).limit(1)
  if (!rows.length) {
    // The tap may still be on its way (two sends crossed): remember the undo, so the tap counts as undone.
    await db.insert(clientAction).values({ clientId: `undo:${target}`, kind: 'undo', result: null, at: now }).onConflictDoNothing()
    return { ok: true, missing: true }
  }
  await db.update(habitLog).set({ undoneAt: now }).where(and(eq(habitLog.clientId, target), isNull(habitLog.undoneAt)))
  return { ok: true }
}

/** Client ids of a habit's taps on a local day that weren't undone, oldest first. */
export async function logIdsOn(db: Db, habitId: number, date: string): Promise<string[]> {
  const rows = await queryRows<{ client_id: string }>(db, sql`
    select client_id from habit_log
    where habit_id = ${habitId} and undone_at is null and to_char(at at time zone ${HOME_TZ}, 'YYYY-MM-DD') = ${date}
      and at >= ${new Date(`${addDays(date, -1)}T00:00:00Z`).toISOString()}::timestamptz and at < ${new Date(`${addDays(date, 2)}T00:00:00Z`).toISOString()}::timestamptz
    group by client_id order by min(at), min(id)`)
  return rows.map(r => r.client_id)
}

// ---- plants ----

export async function activePlants(db: Db): Promise<(PlantInput & { name: string })[]> {
  const rows = await db.select().from(plant).where(isNull(plant.archivedAt)).orderBy(asc(plant.id))
  return rows.map(r => ({ id: r.id, name: r.name, everyDays: r.everyDays, addedOn: localDate(r.createdAt) }))
}

/** Every watering that wasn't undone, by local day. */
export async function plantLogs(db: Db): Promise<PlantLog[]> {
  const rows = await queryRows<{ plant_id: number; d: string }>(db, sql`
    select distinct plant_id, to_char(at at time zone ${HOME_TZ}, 'YYYY-MM-DD') as d
    from habit_log where plant_id is not null and undone_at is null`)
  return rows.map(r => ({ plantId: Number(r.plant_id), date: r.d }))
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

export function plantRows(plants: (PlantInput & { name: string })[], logs: PlantLog[], today: string): PlantRow[] {
  return plants.map((p) => {
    let last: string | null = null
    for (const l of logs) if (l.plantId === p.id && l.date <= today && (!last || l.date > last)) last = l.date
    const next = last ? addDays(last, p.everyDays) : p.addedOn
    return { id: p.id, name: p.name, everyDays: p.everyDays, lastWatered: last, dueInDays: dayDiff(today, next) }
  })
}

export async function listPlants(db: Db, today: string): Promise<PlantRow[]> {
  return plantRows(await activePlants(db), await plantLogs(db), today)
}

/** Adds a plant; a replay of the same `clientId` returns the first one. */
export async function createPlant(db: Db, p: { clientId?: string; name: string; everyDays: number }, today: string): Promise<PlantRow> {
  const [row] = await db.insert(plant).values({ name: p.name, everyDays: p.everyDays, clientId: p.clientId ?? null })
    .onConflictDoNothing({ target: plant.clientId }).returning({ id: plant.id })
  const id = row?.id ?? (await db.select({ id: plant.id }).from(plant).where(eq(plant.clientId, p.clientId!)))[0]!.id
  return (await plantRowsFor(db, [id], today))[0]!
}

async function plantRowsFor(db: Db, ids: number[], today: string): Promise<PlantRow[]> {
  const rows = await db.select().from(plant).where(inArray(plant.id, ids))
  return plantRows(rows.map(r => ({ id: r.id, name: r.name, everyDays: r.everyDays, addedOn: localDate(r.createdAt) })), await plantLogs(db), today)
}

export async function updatePlant(db: Db, id: number, p: { name?: string; everyDays?: number }, today: string): Promise<PlantRow> {
  const [row] = await db.update(plant).set({ ...(p.name !== undefined ? { name: p.name } : {}), ...(p.everyDays !== undefined ? { everyDays: p.everyDays } : {}) })
    .where(eq(plant.id, id)).returning({ id: plant.id })
  if (!row) throw new HabitError(404, 'No such plant')
  return (await plantRowsFor(db, [id], today))[0]!
}

export async function archivePlant(db: Db, id: number, now: Date): Promise<{ ok: true }> {
  const [row] = await db.update(plant).set({ archivedAt: now }).where(and(eq(plant.id, id), isNull(plant.archivedAt))).returning({ id: plant.id })
  if (!row) {
    const [exists] = await db.select({ id: plant.id }).from(plant).where(eq(plant.id, id))
    if (!exists) throw new HabitError(404, 'No such plant')
  }
  return { ok: true }
}
