import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { event, hiddenStay } from '../db/schema'
import { haversineM } from '../sources/owntracks/stays'

export type HiddenStay = typeof hiddenStay.$inferSelect
const NEAR_M = 150

/**
 * Whether a stay is one the user hid: a hidden visit within 150 m whose time overlaps at least half of the shorter of
 * the two. So a recomputed stay (its start a few minutes off, its end moved) stays hidden, and another day's visit
 * to the same spot does not.
 */
export function isHidden(h: HiddenStay[], s: { start: Date; end: Date; lat: number; lon: number }): boolean {
  return h.some((x) => {
    if (haversineM(x.lat, x.lon, s.lat, s.lon) > NEAR_M) return false
    const overlap = Math.min(x.endAt.getTime(), s.end.getTime()) - Math.max(x.startAt.getTime(), s.start.getTime())
    const shorter = Math.min(x.endAt.getTime() - x.startAt.getTime(), s.end.getTime() - s.start.getTime())
    return overlap > 0 && overlap >= shorter / 2
  })
}

export const loadHidden = (db: Db): Promise<HiddenStay[]> => db.select().from(hiddenStay)

/** Hides the stay event with this id (its start, end and spot are kept). Null when there's no such stay. */
export async function hideStay(db: Db, stayEventId: number, now = new Date()): Promise<{ hiddenId: number } | null> {
  const [e] = await db.select().from(event).where(and(eq(event.id, stayEventId), eq(event.source, 'owntracks'), eq(event.kind, 'stay')))
  const lat = Number(e?.data.lat)
  const lon = Number(e?.data.lon)
  if (!e || !Number.isFinite(lat) || !Number.isFinite(lon)) return null
  const [row] = await db.insert(hiddenStay).values({ startAt: e.startAt, endAt: e.endAt ?? now, lat, lon }).returning({ id: hiddenStay.id })
  return { hiddenId: row!.id }
}

export async function unhideStay(db: Db, hiddenId: number): Promise<boolean> {
  return (await db.delete(hiddenStay).where(eq(hiddenStay.id, hiddenId)).returning({ id: hiddenStay.id })).length > 0
}
