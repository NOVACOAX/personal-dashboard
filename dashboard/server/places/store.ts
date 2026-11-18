import { eq, ne } from 'drizzle-orm'
import type { Db } from '../db/client'
import { place } from '../db/schema'
import { type EventRow, listEvents } from '../events/store'
import { haversineM } from '../sources/owntracks/stays'
import type { StayView } from '../../shared/types/insights'

export type Place = typeof place.$inferSelect

const MIN = 60_000
const RUNNING_WITHIN_MS = 15 * MIN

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

/** Stays overlapping [from, to), clipped to it. A stay still running (no end, or a point moments ago) ends at `now`. */
export async function listStayRows(db: Db, from: Date, to: Date, now = new Date()): Promise<StayRow[]> {
  const [events, places] = await Promise.all([listEvents(db, { from, to, sources: ['owntracks'] }), listPlaces(db)])
  return events.filter(e => e.kind === 'stay').map((e) => {
    const lat = Number(e.data.lat)
    const lon = Number(e.data.lon)
    // Running only means something while `now` is inside the window.
    const running = now >= from && now < to && (e.endAt === null || now.getTime() - e.endAt.getTime() <= RUNNING_WITHIN_MS)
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
