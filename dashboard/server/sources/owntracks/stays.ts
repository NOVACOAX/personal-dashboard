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
 */
export function computeStays(trail: TrailPoint[], opts = { radiusM: 150, minMinutes: 10 }): Stay[] {
  const stays: Stay[] = []
  let cluster: TrailPoint[] = []
  let cLat = 0
  let cLon = 0

  const flush = () => {
    if (!cluster.length) return
    const start = cluster[0].at
    const end = cluster[cluster.length - 1].at
    const minutes = Math.round((end.getTime() - start.getTime()) / 60_000)
    if (minutes >= opts.minMinutes) stays.push({ start, end, lat: cLat, lon: cLon, minutes, points: cluster.length })
  }

  for (const p of trail) {
    if (cluster.length && haversineM(cLat, cLon, p.lat, p.lon) <= opts.radiusM) {
      cluster.push(p)
      cLat += (p.lat - cLat) / cluster.length
      cLon += (p.lon - cLon) / cluster.length
      continue
    }
    flush()
    cluster = [p]
    cLat = p.lat
    cLon = p.lon
  }
  flush()
  return stays
}
