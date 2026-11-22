import { and, desc, eq, lte, ne } from 'drizzle-orm'
import type { Db } from '../db/client'
import { isHidden, loadHidden } from './hidden'
import { event, place } from '../db/schema'
import { type EventRow, listEvents } from '../events/store'
import { haversineM } from '../sources/owntracks/stays'
import type { StayView } from '../../shared/types/insights'

export type Place = typeof place.$inferSelect

const MIN = 60_000
const RUNNING_WITHIN_MS = 15 * MIN
// The same rules as computeStays: a stay holds while the phone is seen within its radius, and a phone
// silent for longer than this is treated as off.
const STAY_RADIUS_M = 150
const QUIET_PHONE_MS = 12 * 60 * MIN

/** A stay as the timeline shows it (clipped to the window), with the event it came from. */
export type StayRow = { view: StayView; event: EventRow }

export const listPlaces = (db: Db): Promise<Place[]> => db.select().from(place).orderBy(place.id)

/** The place nearest to a point whose own radius contains it. */
export function placeAt(places: Place[], lat: number, lon: number): Place | null {
  let best: Place | null = null
  let bestM = Infinity
  for (const p of places) {
    const m = haversineM(lat, lon, p.lat, p.lon)
    if (m <= p.radiusM && m < bestM) { best = p; bestM = m }
  }
  return best
}

export async function createPlace(
  db: Db,
  input: { name: string; lat: number; lon: number; category?: string; isHome?: boolean },
): Promise<number> {
  return db.transaction(async (tx) => {
    if (input.isHome) await tx.update(place).set({ isHome: false, homeManual: false, updatedAt: new Date() }).where(eq(place.isHome, true))
    const [row] = await tx.insert(place).values({
      name: input.name, lat: input.lat, lon: input.lon, category: input.category ?? null, source: 'user', isHome: input.isHome ?? false, homeManual: input.isHome ?? false,
    }).returning({ id: place.id })
    return row.id
  })
}

/**
 * Rename a place or make it home (which clears the flag everywhere else). A home chosen here is marked
 * manual, so inference leaves it alone; un-homing clears both flags. Returns false when there is no such place.
 */
export async function updatePlace(db: Db, id: number, patch: { name?: string; isHome?: boolean }): Promise<boolean> {
  return db.transaction(async (tx) => {
    const set: Partial<typeof place.$inferInsert> = { updatedAt: new Date() }
    if (patch.name !== undefined) set.name = patch.name
    if (patch.isHome !== undefined) { set.isHome = patch.isHome; set.homeManual = patch.isHome }
    const rows = await tx.update(place).set(set).where(eq(place.id, id)).returning({ id: place.id })
    if (!rows.length) return false
    if (patch.isHome) await tx.update(place).set({ isHome: false, homeManual: false, updatedAt: new Date() }).where(ne(place.id, id))
    return true
  })
}

/** The newest OwnTracks point at or before `now`, from any phone. */
async function lastPoint(db: Db, now: Date): Promise<{ at: Date; lat: number; lon: number } | null> {
  const [row] = await db.select({ at: event.startAt, data: event.data }).from(event)
    .where(and(eq(event.source, 'owntracks'), eq(event.kind, 'location'), lte(event.startAt, now)))
    .orderBy(desc(event.startAt)).limit(1)
  return row ? { at: row.at, lat: Number(row.data.lat), lon: Number(row.data.lon) } : null
}

/**
 * Stays overlapping [from, to), clipped to it. A stay still running ends at `now`: one with no end, one
 * whose end is moments ago, or one where the phone was last seen (after its start, within 12 hours) still
 * inside it. The stays job only runs hourly, so the saved end alone lags behind.
 */
export async function listStayRows(db: Db, from: Date, to: Date, now = new Date()): Promise<StayRow[]> {
  // Running only means something while `now` is inside the window.
  const nowInside = now >= from && now < to
  const [events, places, last, hidden] = await Promise.all([
    listEvents(db, { from, to, sources: ['owntracks'] }),
    listPlaces(db),
    nowInside ? lastPoint(db, now) : Promise.resolve(null),
    loadHidden(db),
  ])
  // Visits the user hid are gone from every reader of stays (map, list, totals, Today, the Timeline).
  const stays = events.filter(e => e.kind === 'stay'
    && !isHidden(hidden, { start: e.startAt, end: e.endAt ?? now, lat: Number(e.data.lat), lon: Number(e.data.lon) }))
  const newest = stays.reduce<EventRow | null>((a, e) => (a === null || e.startAt > a.startAt ? e : a), null)
  // Only the newest stay can still be going: an earlier visit to the same place has ended.
  const stillThere = (e: EventRow, lat: number, lon: number) => last !== null && e === newest
    && last.at >= e.startAt
    && now.getTime() - last.at.getTime() <= QUIET_PHONE_MS
    && haversineM(lat, lon, last.lat, last.lon) <= STAY_RADIUS_M
  return stays.map((e) => {
    const lat = Number(e.data.lat)
    const lon = Number(e.data.lon)
    const running = nowInside && (e.endAt === null || now.getTime() - e.endAt.getTime() <= RUNNING_WITHIN_MS || stillThere(e, lat, lon))
    const start = new Date(Math.max(e.startAt.getTime(), from.getTime()))
    const end = running ? now : new Date(Math.min((e.endAt ?? to).getTime(), to.getTime()))
    const match = placeAt(places, lat, lon)
    const town = typeof e.data.place === 'string' && e.data.place.trim() ? e.data.place.trim() : null
    const view: StayView = {
      id: e.id,
      start: start.toISOString(),
      end: (end < start ? start : end).toISOString(),
      minutes: Math.max(0, Math.round((end.getTime() - start.getTime()) / MIN)),
      lat,
      lon,
      name: match?.name ?? town ?? 'Unknown place',
      placeId: match?.id ?? null,
      isHome: match?.isHome ?? false,
      running,
    }
    return { view, event: e }
  })
}

export async function listStays(db: Db, from: Date, to: Date, now = new Date()): Promise<StayView[]> {
  return (await listStayRows(db, from, to, now)).map(r => r.view)
}
