import type { PhotoCluster, StayView } from '../../shared/types/insights'
import { isDateString, localDateOf, shiftDate } from './dates'
import { haversineM } from './timelineSelect'

// Helpers for the Places page: which days it shows, how a long range is fetched, and the grouping of photos
// and unnamed stays that the server only does per day.

export type PlacesPreset = 'today' | '7d' | '30d' | 'year' | 'all'
export type PlacesRange = { preset: PlacesPreset | null; from: string; to: string }

export const PLACES_PRESETS: { id: PlacesPreset; label: string }[] = [
  { id: 'today', label: 'Today' }, { id: '7d', label: '7 days' }, { id: '30d', label: '30 days' }, { id: 'year', label: 'This year' }, { id: 'all', label: 'All' },
]

/** The server answers at most 400 days per call (server/places/range.ts). */
export const PLACES_MAX_DAYS = 400

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
const clampFrom = (from: string, to: string) => (daysBetween(from, to) + 1 > PLACES_MAX_DAYS ? shiftDate(to, -(PLACES_MAX_DAYS - 1)) : from)

/**
 * `?range=today|7d|30d|year|all`, or `?from&to` (both days included) from an Enlarge button. Nothing, or anything
 * unreadable, is the last 7 days. "All" starts on the first trail day; every range ends by today and spans at most 400 days.
 */
export function parsePlacesRange(q: Record<string, string | undefined>, today: string, trailStart: string | null): PlacesRange {
  if (isDateString(q.from) && isDateString(q.to) && q.from <= q.to) {
    const to = q.to > today ? today : q.to
    const from = q.from > to ? to : q.from
    return { preset: null, from: clampFrom(from, to), to }
  }
  const preset = (PLACES_PRESETS.some(p => p.id === q.range) ? q.range : '7d') as PlacesPreset
  const from = {
    today: today,
    '7d': shiftDate(today, -6),
    '30d': shiftDate(today, -29),
    year: `${today.slice(0, 4)}-01-01`,
    all: trailStart ? localDateOf(trailStart) : shiftDate(today, -(PLACES_MAX_DAYS - 1)),
  }[preset]
  return { preset, from: clampFrom(from, today), to: today }
}

/** [from, to] (days, both included) cut into consecutive pieces of at most `n` days. */
export function chunkDays(from: string, to: string, n: number): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = []
  for (let a = from; a <= to; a = shiftDate(a, n)) {
    const b = shiftDate(a, n - 1)
    out.push({ from: a, to: b > to ? to : b })
  }
  return out
}

export type ListedPhoto = { id: string; at: string; lat: number | null; lon: number | null; personIds: string[]; isVideo: boolean }

/** About 220 m: photos in the same cell share a pin. */
const CELL_DEG = 0.002
const located = (p: ListedPhoto): p is ListedPhoto & { lat: number; lon: number } =>
  p.lat !== null && p.lon !== null && Number.isFinite(p.lat) && Number.isFinite(p.lon) && !(p.lat === 0 && p.lon === 0)

/** Photos with real coordinates, grouped by map area into pins (oldest photo first). Photos without GPS never get a pin. */
export function groupPhotosByArea(photos: ListedPhoto[]): PhotoCluster[] {
  const cells = new Map<string, (ListedPhoto & { lat: number; lon: number })[]>()
  for (const p of photos) {
    if (!located(p)) continue
    const key = `${Math.round(p.lat / CELL_DEG)}:${Math.round(p.lon / CELL_DEG)}`
    const list = cells.get(key)
    if (list) list.push(p)
    else cells.set(key, [p])
  }
  return [...cells.values()].map((list) => {
    list.sort((a, b) => a.at.localeCompare(b.at))
    const people = new Map<string, number>()
    for (const p of list) for (const id of new Set(p.personIds)) people.set(id, (people.get(id) ?? 0) + 1)
    return {
      lat: list.reduce((s, p) => s + p.lat, 0) / list.length,
      lon: list.reduce((s, p) => s + p.lon, 0) / list.length,
      start: list[0]!.at,
      end: list[list.length - 1]!.at,
      photoIds: list.map(p => p.id),
      people: [...people.entries()].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)),
      stayId: null,
      place: null,
    }
  })
}

/** Same as a saved place's default radius (server/db/schema.ts): a name saved here then covers these stays. */
const NAME_RADIUS_M = 150

export type UnnamedPlace = { lat: number; lon: number; town: string; visits: number; minutes: number; lastAt: string }

/** Stays with no saved place, grouped when they are within 150 m of each other; most time first. */
export function groupUnnamedStays(stays: StayView[]): UnnamedPlace[] {
  const groups: { stays: StayView[]; lat: number; lon: number }[] = []
  for (const s of [...stays].filter(s => s.placeId === null).sort((a, b) => b.minutes - a.minutes)) {
    const g = groups.find(g => haversineM(g.lat, g.lon, s.lat, s.lon) <= NAME_RADIUS_M)
    if (g) {
      g.stays.push(s)
      g.lat = g.stays.reduce((n, x) => n + x.lat, 0) / g.stays.length
      g.lon = g.stays.reduce((n, x) => n + x.lon, 0) / g.stays.length
    } else {
      groups.push({ stays: [s], lat: s.lat, lon: s.lon })
    }
  }
  return groups.map(g => ({
    lat: g.lat,
    lon: g.lon,
    town: g.stays[0]!.name,
    visits: g.stays.length,
    minutes: g.stays.reduce((n, s) => n + s.minutes, 0),
    lastAt: g.stays.reduce((last, s) => (s.start > last ? s.start : last), g.stays[0]!.start),
  })).sort((a, b) => b.minutes - a.minutes)
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
/** 'KE' → 'Kenya'; anything that is already a name is left as it is. */
export function countryLabel(raw: string): string {
  if (!/^[A-Z]{2}$/.test(raw)) return raw
  try {
    return regionNames.of(raw) ?? raw
  } catch {
    return raw
  }
}

/**
 * A range picked by hand: one day (`to` null) or two days in either order, ending by today and spanning at
 * most 400 days (the end is kept, the start moves). Null when a date isn't a real one.
 */
export function customRange(a: string, b: string | null, today: string): { from: string; to: string } | null {
  if (!isDateString(a) || (b !== null && !isDateString(b))) return null
  let from = b !== null && b < a ? b : a
  let to = b === null ? a : b < a ? a : b
  if (to > today) to = today
  if (from > to) from = to
  return { from: clampFrom(from, to), to }
}

/** The day before or after, or null past today. */
export function stepDay(date: string, by: -1 | 1, today: string): string | null {
  const next = shiftDate(date, by)
  return next > today ? null : next
}
