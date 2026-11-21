import { and, asc, eq, gte, inArray, like, lt, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { event } from '../db/schema'

export type NewEvent = {
  source: string
  kind: string
  startAt: Date
  endAt?: Date | null
  utcOffsetMin?: number | null
  device?: string | null
  externalId: string
  provisional?: boolean
  data: Record<string, unknown>
}

export type EventRow = typeof event.$inferSelect

const BATCH = 1000

export async function upsertEvents(db: Db, input: NewEvent[]): Promise<{ inserted: number; updated: number }> {
  // Postgres rejects an upsert that touches the same row twice, and sources do repeat items
  // (WakaTime returned one duration twice for 2026-07-29). Keep the last copy of each.
  const unique = new Map<string, NewEvent>()
  for (const e of input) unique.set(`${e.source}\u0000${e.externalId}`, e)
  const events = [...unique.values()]
  let inserted = 0
  let updated = 0
  for (let i = 0; i < events.length; i += BATCH) {
    const rows = events.slice(i, i + BATCH).map(e => ({
      source: e.source,
      kind: e.kind,
      startAt: e.startAt,
      endAt: e.endAt ?? null,
      utcOffsetMin: e.utcOffsetMin ?? null,
      device: e.device ?? null,
      externalId: e.externalId,
      provisional: e.provisional ?? false,
      data: e.data,
    }))
    const result = await db.insert(event).values(rows)
      .onConflictDoUpdate({
        target: [event.source, event.externalId],
        set: {
          kind: sql`excluded.kind`,
          startAt: sql`excluded.start_at`,
          endAt: sql`excluded.end_at`,
          utcOffsetMin: sql`excluded.utc_offset_min`,
          device: sql`excluded.device`,
          provisional: sql`excluded.provisional`,
          data: sql`excluded.data`,
          updatedAt: sql`now()`,
        },
        // Sources re-send days of unchanged rows (the Mac helper, Kavita's minute job): leave those alone.
        setWhere: sql`(${event.kind}, ${event.startAt}, ${event.endAt}, ${event.utcOffsetMin}, ${event.device}, ${event.provisional}, ${event.data})
          is distinct from (excluded.kind, excluded.start_at, excluded.end_at, excluded.utc_offset_min, excluded.device, excluded.provisional, excluded.data)`,
      })
      .returning({ inserted: sql<boolean>`(xmax = 0)` })
    for (const r of result) {
      if (r.inserted) inserted++
      else updated++
    }
  }
  return { inserted, updated }
}

export async function listEvents(db: Db, q: { from: Date; to: Date; sources?: string[] }): Promise<EventRow[]> {
  const conds = [
    lt(event.startAt, q.to),
    // Starts inside the window, or is still running after its start. An event ending exactly at
    // `from` (e.g. midnight) belongs to the previous day only.
    // Raw SQL bypasses drizzle's column mapping, so pass ISO strings with an explicit cast.
    sql`(${event.startAt} >= ${q.from.toISOString()}::timestamptz or ${event.endAt} > ${q.from.toISOString()}::timestamptz)`,
  ]
  if (q.sources?.length) conds.push(inArray(event.source, q.sources))
  return db.select().from(event).where(and(...conds)).orderBy(asc(event.startAt), asc(event.id))
}

/**
 * Make `events` the complete set for this source and kinds with `startAt` in [from, to):
 * upsert them, and delete ones the source no longer reports (moved, merged or cancelled).
 * `prefix` narrows deletion to externalIds starting with it (e.g. one calendar or one day).
 */
export async function replaceWindow(
  db: Db,
  source: string,
  kinds: string[],
  from: Date,
  to: Date,
  events: NewEvent[],
  opts: { prefix?: string } = {},
): Promise<{ upserted: number; removed: number }> {
  const conds = [eq(event.source, source), inArray(event.kind, kinds), gte(event.startAt, from), lt(event.startAt, to)]
  if (opts.prefix) conds.push(like(event.externalId, `${opts.prefix.replace(/[\\%_]/g, c => `\\${c}`)}%`))
  const existing = await db.select({ externalId: event.externalId }).from(event).where(and(...conds))
  const keep = new Set(events.map(e => e.externalId))
  const removed = await deleteEvents(db, source, existing.map(e => e.externalId).filter(id => !keep.has(id)))
  const r = await upsertEvents(db, events)
  return { upserted: r.inserted + r.updated, removed }
}

export async function deleteEvents(db: Db, source: string, externalIds: string[]): Promise<number> {
  if (!externalIds.length) return 0
  const rows = await db.delete(event)
    .where(and(eq(event.source, source), inArray(event.externalId, externalIds)))
    .returning({ id: event.id })
  return rows.length
}
