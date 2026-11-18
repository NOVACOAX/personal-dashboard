import { readDataFile } from '../../lib/dataFiles'
import { haversineM } from './stays'

type Place = { name: string; country: string; lat: number; lon: number }
export type NearestPlace = { name: string; country: string; distanceKm: number }

/**
 * Offline reverse geocoding: the nearest town from GeoNames cities1000 (`name\tcountry\tlat\tlon`),
 * so locations never leave the server. Indexed in 1° cells; searches outward ring by ring.
 */
export function loadPlaces(tsv: string) {
  const cells = new Map<string, Place[]>()
  const cellKey = (lat: number, lon: number) => `${Math.floor(lat)}:${Math.floor(lon)}`
  for (const line of tsv.split('\n')) {
    const [name, country, la, lo] = line.split('\t')
    const lat = Number(la)
    const lon = Number(lo)
    if (!name || Number.isNaN(lat) || Number.isNaN(lon)) continue
    const k = cellKey(lat, lon)
    const list = cells.get(k)
    if (list) list.push({ name, country, lat, lon })
    else cells.set(k, [{ name, country, lat, lon }])
  }

  return {
    size: [...cells.values()].reduce((n, l) => n + l.length, 0),
    nearest(lat: number, lon: number): NearestPlace | null {
      const baseLat = Math.floor(lat)
      const baseLon = Math.floor(lon)
      let best: Place | null = null
      let bestM = Infinity
      for (let ring = 0; ring <= 3; ring++) {
        for (let dLat = -ring; dLat <= ring; dLat++) {
          for (let dLon = -ring; dLon <= ring; dLon++) {
            if (Math.max(Math.abs(dLat), Math.abs(dLon)) !== ring) continue
            for (const p of cells.get(`${baseLat + dLat}:${baseLon + dLon}`) ?? []) {
              const m = haversineM(lat, lon, p.lat, p.lon)
              if (m < bestM) {
                bestM = m
                best = p
              }
            }
          }
        }
        // Anything in a further ring is at least `ring` cells (~111 km each) away.
        if (best && bestM < ring * 111_000) break
      }
      return best ? { name: best.name, country: best.country, distanceKm: Math.round(bestM / 100) / 10 } : null
    },
  }
}

let cached: ReturnType<typeof loadPlaces> | null = null
export function defaultPlaces() {
  cached ??= loadPlaces(readDataFile('cities1000.tsv') ?? '')
  return cached
}
