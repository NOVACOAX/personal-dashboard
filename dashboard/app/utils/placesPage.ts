import type { PhotoCluster, StayView } from '../../shared/types/insights'
import { shiftDate } from './dates'
import { haversineM } from './timelineSelect'

// Helpers for the Places page: how a long range is fetched, the day arrows, and the grouping of photos
// and unnamed stays that the server only does per day.

/** [from, to] (days, both included) cut into consecutive pieces of at most `n` days. */
export function chunkDays(from: string, to: string, n: number): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = []
  for (let a = from; a <= to; a = shiftDate(a, n)) {
    const b = shiftDate(a, n - 1)
    out.push({ from: a, to: b > to ? to : b })
  }
  return out
}

export type ListedPhoto = { id: string; at: string; lat: number | null; lon: number | null; personIds: string[]; isVideo: boolean; durationSec?: number | null }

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

export type UnnamedPlace = { lat: number; lon: number; town: string; visits: number; minutes: number; lastAt: string; stayIds: number[] }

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
    stayIds: g.stays.map(s => s.id),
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

/** The day before or after, or null past today. */
export function stepDay(date: string, by: -1 | 1, today: string): string | null {
  const next = shiftDate(date, by)
  return next > today ? null : next
}
