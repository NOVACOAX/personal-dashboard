import type { Db } from '../db/client'
import { type EventRow, listEvents } from '../events/store'
import { haversineM } from '../sources/owntracks/stays'
import type { PhotoCluster, StayView } from '../../shared/types/insights'

const STAY_RADIUS_M = 200
const CHAIN_RADIUS_M = 300
const CHAIN_GAP_MS = 30 * 60_000

export type PhotoPoint = { id: string; at: Date; lat: number | null; lon: number | null; personIds: string[] }
type Located = PhotoPoint & { lat: number; lon: number }

/** No GPS: null, or the 0/0 a camera writes when it has no fix. */
const hasCoords = (p: PhotoPoint): p is Located =>
  p.lat !== null && p.lon !== null && !(p.lat === 0 && p.lon === 0)

function build(members: Located[], stay: StayView | null): PhotoCluster {
  const counts = new Map<string, number>()
  for (const p of members) for (const id of new Set(p.personIds)) counts.set(id, (counts.get(id) ?? 0) + 1)
  const times = members.map(p => p.at.getTime())
  return {
    lat: members.reduce((n, p) => n + p.lat, 0) / members.length,
    lon: members.reduce((n, p) => n + p.lon, 0) / members.length,
    start: new Date(Math.min(...times)).toISOString(),
    end: new Date(Math.max(...times)).toISOString(),
    photoIds: members.map(p => p.id),
    people: [...counts.entries()].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)),
    stayId: stay?.id ?? null,
    place: stay?.name ?? null,
  }
}

/**
 * Group photos for a map: ones taken at a stay (within 200 m, during it) join that stay's cluster;
 * the rest chain together while each is within 300 m and 30 min of the one before.
 * Photos without coordinates are only listed.
 */
export function clusterPhotos(photos: PhotoPoint[], stays: StayView[]): { clusters: PhotoCluster[]; unplaced: string[] } {
  const sorted = [...photos].sort((a, b) => a.at.getTime() - b.at.getTime())
  const unplaced: string[] = []
  const byStay = new Map<number, Located[]>()
  const chains: Located[][] = []
  const stayWindows = stays.map(s => ({ s, from: Date.parse(s.start), to: Date.parse(s.end) }))

  for (const p of sorted) {
    if (!hasCoords(p)) { unplaced.push(p.id); continue }
    const t = p.at.getTime()
    let best: { s: StayView; d: number } | null = null
    for (const { s, from, to } of stayWindows) {
      if (t < from || t > to) continue
      const d = haversineM(p.lat, p.lon, s.lat, s.lon)
      if (d <= STAY_RADIUS_M && (!best || d < best.d)) best = { s, d }
    }
    if (best) {
      byStay.set(best.s.id, [...(byStay.get(best.s.id) ?? []), p])
      continue
    }
    const chain = chains[chains.length - 1]
    const prev = chain?.[chain.length - 1]
    if (prev && t - prev.at.getTime() <= CHAIN_GAP_MS && haversineM(prev.lat, prev.lon, p.lat, p.lon) <= CHAIN_RADIUS_M) chain.push(p)
    else chains.push([p])
  }

  const clusters = [
    ...stays.filter(s => byStay.has(s.id)).map(s => build(byStay.get(s.id)!, s)),
    ...chains.map(c => build(c, null)),
  ].sort((a, b) => a.start.localeCompare(b.start))
  return { clusters, unplaced }
}

const asString = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const asNumber = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export type ListedPhoto = PhotoPoint & { isVideo: boolean; durationSec: number | null }

export function photoOf(e: EventRow): ListedPhoto {
  const d = e.data as Record<string, unknown>
  // Both or neither: a lone coordinate, or the 0/0 of a missing fix, means no location.
  const lat = asNumber(d.lat)
  const lon = asNumber(d.lon)
  const located = lat !== null && lon !== null && !(lat === 0 && lon === 0)
  return {
    id: asString(d.assetId) ?? e.externalId,
    at: e.startAt,
    lat: located ? lat : null,
    lon: located ? lon : null,
    personIds: Array.isArray(d.personIds) ? d.personIds.filter((p): p is string => typeof p === 'string') : [],
    isVideo: e.kind === 'video',
    durationSec: e.kind === 'video' ? asNumber(d.durationSec) ?? 0 : null,
  }
}

/** Which of these are videos, and their length in seconds (0 when Immich didn't say), for the play badges. */
export function videoLengths(list: ListedPhoto[]): Record<string, number> {
  return Object.fromEntries(list.filter(p => p.isVideo).map(p => [p.id, p.durationSec ?? 0]))
}

/** Immich photos and videos taken in [from, to), oldest first. */
export async function listPhotos(db: Db, from: Date, to: Date): Promise<ListedPhoto[]> {
  const events = await listEvents(db, { from, to, sources: ['immich'] })
  return events
    // listEvents also returns videos that began earlier and run into the window.
    .filter(e => (e.kind === 'photo' || e.kind === 'video') && e.startAt >= from && e.startAt < to)
    .map(photoOf)
}
