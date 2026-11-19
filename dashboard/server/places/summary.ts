import type { Db } from '../db/client'
import { listEvents } from '../events/store'
import { haversineM } from '../sources/owntracks/stays'
import { trailBetween } from '../sources/owntracks/jobs'
import type { TrailPoint } from '../sources/owntracks/trail'
import { type StayRow, listPlaces, listStayRows } from './store'

const MIN = 60_000
const CHUNK_MS = 31 * 86_400_000

export type PlacesSummary = {
  distanceKm: number
  places: { placeId: number | null; name: string; minutes: number; visits: number; lastAt: string; isHome: boolean }[]
  awayMinutes: number
  longestTripKm: number
  photosAway: number
  countries: string[]
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** Overlapping or touching [start, end] ranges (ms) joined into disjoint ones. */
export function mergeRanges(ranges: [number, number][]): [number, number][] {
  const out: [number, number][] = []
  for (const [s, e] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1]
    if (last && s <= last[1]) last[1] = Math.max(last[1], e)
    else out.push([s, e])
  }
  return out
}

/** The trail in [from, to), oldest first, fetched in 31-day chunks so a long range never holds the whole trail at once. */
export async function* trailPoints(db: Db, from: Date, to: Date, opts: { raw?: boolean } = {}): AsyncGenerator<TrailPoint> {
  for (let t = from.getTime(); t < to.getTime(); t += CHUNK_MS) {
    yield* await trailBetween(db, new Date(t), new Date(Math.min(t + CHUNK_MS, to.getTime())), opts)
  }
}

function groupPlaces(stays: StayRow[]): PlacesSummary['places'] {
  const groups = new Map<string, PlacesSummary['places'][number]>()
  for (const { view } of stays) {
    const key = view.placeId === null ? `name:${view.name}` : `id:${view.placeId}`
    const g = groups.get(key) ?? { placeId: view.placeId, name: view.name, minutes: 0, visits: 0, lastAt: view.start, isHome: view.isHome }
    g.minutes += view.minutes
    g.visits++
    if (view.start > g.lastAt) g.lastAt = view.start
    groups.set(key, g)
  }
  return [...groups.values()].sort((a, b) => b.minutes - a.minutes)
}

/** Where the time went in [from, to): places by time spent, distance travelled, time away from home. */
export async function placesSummary(db: Db, from: Date, to: Date, now = new Date()): Promise<PlacesSummary> {
  const [stays, places, photos] = await Promise.all([
    listStayRows(db, from, to, now),
    listPlaces(db),
    listEvents(db, { from, to, sources: ['immich'] }),
  ])
  const home = places.find(p => p.isHome) ?? null
  const homeRanges = mergeRanges(stays.filter(s => s.view.isHome).map(s => [Date.parse(s.view.start), Date.parse(s.view.end)]))
  const atHome = (t: number) => homeRanges.some(([s, e]) => t >= s && t <= e)

  // Distance from the cleaned trail (GPS wobble while still is not travel); the time span from every fix.
  let distanceM = 0
  let longestM = 0
  let prev: { lat: number; lon: number } | null = null
  for await (const p of trailPoints(db, from, to)) {
    if (prev) distanceM += haversineM(prev.lat, prev.lon, p.lat, p.lon)
    if (home) longestM = Math.max(longestM, haversineM(home.lat, home.lon, p.lat, p.lon))
    prev = p
  }
  let first: number | null = null
  let last: { at: number } | null = null
  for await (const p of trailPoints(db, from, to, { raw: true })) {
    first ??= p.at.getTime()
    last = { at: p.at.getTime() }
  }

  let awayMinutes = 0
  if (first !== null && last) {
    const atHomeMs = homeRanges.reduce((n, [s, e]) => n + Math.max(0, Math.min(e, last.at) - Math.max(s, first)), 0)
    awayMinutes = Math.round((last.at - first - atHomeMs) / MIN)
  }

  const photosAway = photos.filter(e => (e.kind === 'photo' || e.kind === 'video') && e.data.lat !== null && e.data.lat !== undefined && !atHome(e.startAt.getTime())).length
  const countries = [...new Set(stays.map(s => s.event.data.country).filter((c): c is string => typeof c === 'string' && c !== ''))]

  return { distanceKm: round1(distanceM / 1000), places: groupPlaces(stays), awayMinutes, longestTripKm: round1(longestM / 1000), photosAway, countries }
}
