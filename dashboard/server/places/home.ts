import { and, eq, ne } from 'drizzle-orm'
import type { Db } from '../db/client'
import { place } from '../db/schema'
import { listEvents } from '../events/store'
import { addDays, localDate, startOfLocalDay } from '../lib/dates'
import { defineJob } from '../jobs/runner'
import { haversineM } from '../sources/owntracks/stays'
import { listPlaces, placeAt } from './store'

const DAY = 86_400_000
const WINDOW_DAYS = 30
const CLUSTER_M = 150
const NIGHT_HOUR_MS = 3 * 3_600_000

type Cluster = { lat: number; lon: number; n: number; nights: Set<string> }

/**
 * Work out which place is home: the spot where the most of the last 30 nights (03:00 local) were
 * spent. A home the user chose (home_manual) is never replaced. Otherwise the winning spot reuses a saved place there,
 * or becomes a new place called "Home". Returns the home place id, or null with no overnight stays.
 */
export async function inferHome(db: Db, now: Date): Promise<number | null> {
  const places = await listPlaces(db)
  const chosen = places.find(p => p.isHome && p.homeManual)
  if (chosen) return chosen.id

  const from = new Date(now.getTime() - WINDOW_DAYS * DAY)
  const stays = (await listEvents(db, { from, to: now, sources: ['owntracks'] })).filter(e => e.kind === 'stay')

  // The 03:00 instants inside the window, one per local date.
  const nights: { date: string; at: number }[] = []
  for (let d = localDate(from); d <= localDate(now); d = addDays(d, 1)) {
    const at = startOfLocalDay(d).getTime() + NIGHT_HOUR_MS
    if (at >= from.getTime() && at <= now.getTime()) nights.push({ date: d, at })
  }

  // Greedy clusters of stay centres; a stay joins the first cluster whose centre is within 150 m.
  const clusters: Cluster[] = []
  for (const e of stays) {
    const lat = Number(e.data.lat)
    const lon = Number(e.data.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
    const end = (e.endAt ?? now).getTime()
    const covered = nights.filter(n => e.startAt.getTime() <= n.at && n.at < end).map(n => n.date)
    let c = clusters.find(k => haversineM(k.lat, k.lon, lat, lon) <= CLUSTER_M)
    if (!c) clusters.push(c = { lat, lon, n: 0, nights: new Set() })
    c.n++
    c.lat += (lat - c.lat) / c.n
    c.lon += (lon - c.lon) / c.n
    for (const date of covered) c.nights.add(date)
  }

  let best: Cluster | null = null
  for (const c of clusters) if (c.nights.size > (best?.nights.size ?? 0)) best = c
  if (!best) return null

  const existing = placeAt(places, best.lat, best.lon)
  return db.transaction(async (tx) => {
    let id: number
    if (existing) {
      id = existing.id
      await tx.update(place).set({ isHome: true, homeManual: false, updatedAt: new Date() }).where(eq(place.id, id))
    } else {
      const [row] = await tx.insert(place).values({ name: 'Home', lat: best.lat, lon: best.lon, source: 'auto', isHome: true, homeManual: false }).returning({ id: place.id })
      id = row.id
    }
    await tx.update(place).set({ isHome: false, homeManual: false, updatedAt: new Date() }).where(and(ne(place.id, id), eq(place.isHome, true)))
    return id
  })
}

export const placesHome = defineJob({
  name: 'places-home',
  cron: '20 4 * * *',
  async run({ db, now }) {
    return { homeId: await inferHome(db, now()) }
  },
})
