import type { TrailPoint } from './trail'

export type Stay = { start: Date; end: Date; lat: number; lon: number; minutes: number; points: number }

const R = 6_371_000
const rad = (d: number) => (d * Math.PI) / 180

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

/**
 * Places you stayed: walk the trail, growing a cluster while each point is within `radiusM` of the
 * cluster's centre; a cluster lasting at least `minMinutes` is a stay.
 *
 * A stay lasts until you're next seen somewhere else, not just until its last point: in OwnTracks'
 * battery-friendly mode a phone sitting at home overnight may report only once. A gap longer than
 * `maxGapMinutes` is treated as "phone off", so the stay ends at its last point instead.
 *
 * A stay of one point has nothing but the gap to show you stopped, and while driving a phone in that mode reports
 * only every 5–15 minutes. So one point is a stay only if the phone didn't report moving (`movingKmh`), and the gap
 * leaves `minMinutes` after the drive to the next point at `travelKmh`.
 */
export function computeStays(trail: TrailPoint[], opts: { radiusM?: number; minMinutes?: number; maxGapMinutes?: number; movingKmh?: number; travelKmh?: number } = {}): Stay[] {
  const { radiusM = 150, minMinutes = 10, maxGapMinutes = 12 * 60, movingKmh = 10, travelKmh = 30 } = opts
  const stays: Stay[] = []
  let cluster: TrailPoint[] = []
  let cLat = 0
  let cLon = 0

  const flush = (next?: TrailPoint) => {
    if (!cluster.length) return
    const start = cluster[0].at
    const last = cluster[cluster.length - 1].at
    const end = next && next.at.getTime() - last.getTime() <= maxGapMinutes * 60_000 ? next.at : last
    const minutes = Math.round((end.getTime() - start.getTime()) / 60_000)
    if (cluster.length === 1 && next && end === next.at) {
      if ((cluster[0].vel ?? 0) >= movingKmh) return
      const driveMinutes = (haversineM(cLat, cLon, next.lat, next.lon) / 1000 / travelKmh) * 60
      if (minutes - driveMinutes < minMinutes) return
    }
    if (minutes >= minMinutes) stays.push({ start, end, lat: cLat, lon: cLon, minutes, points: cluster.length })
  }

  for (const p of trail) {
    if (cluster.length && haversineM(cLat, cLon, p.lat, p.lon) <= radiusM) {
      cluster.push(p)
      cLat += (p.lat - cLat) / cluster.length
      cLon += (p.lon - cLon) / cluster.length
      continue
    }
    flush(p)
    cluster = [p]
    cLat = p.lat
    cLon = p.lon
  }
  flush()
  return stays
}
