import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { mapsDir } from './serve'
import { openPmtiles } from './fileSource'

export type Poi = { name: string; kind: string; lat: number; lon: number; distanceM: number }

const Z = 15
const MAX_RESULTS = 10
const EARTH_M = 6_371_008.8
const rad = (d: number) => (d * Math.PI) / 180

function haversineM(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLon - aLon) / 2) ** 2
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

function tileOf(lat: number, lon: number, z: number): { x: number; y: number } {
  const n = 2 ** z
  const r = rad(Math.max(-85.0511, Math.min(85.0511, lat)))
  const x = Math.floor(((lon + 180) / 360) * n)
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)
  return { x: Math.min(n - 1, Math.max(0, x)), y: Math.min(n - 1, Math.max(0, y)) }
}

/**
 * Named places of interest within `radiusM` of a point, nearest first (at most 10), read from the
 * `pois` layer of the z15 tile holding the point and its 8 neighbours. [] when the map file is not there.
 */
export async function nearbyPois(lat: number, lon: number, radiusM = 250, file = `${mapsDir()}/kenya.pmtiles`): Promise<Poi[]> {
  const pm = await openPmtiles(file)
  if (!pm) return []
  const n = 2 ** Z
  const c = tileOf(lat, lon, Z)
  const found = new Map<string, Poi>() // keyed by name + position: a feature near a tile edge can sit in two tiles

  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const x = (c.x + dx + n) % n // wrap across the antimeridian
      const y = c.y + dy
      if (y < 0 || y >= n) continue
      const tile = await pm.getZxy(Z, x, y) // decompressed per the header's tileCompression
      const layer = tile && new VectorTile(new PbfReader(new Uint8Array(tile.data))).layers.pois
      if (!layer) continue
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i)
        const name = feature.properties.name
        if (typeof name !== 'string' || !name) continue
        const g = feature.toGeoJSON(x, y, Z).geometry
        const point = g.type === 'Point' ? g.coordinates : g.type === 'MultiPoint' ? g.coordinates[0] : null
        if (!point) continue
        const [pLon, pLat] = point
        const distanceM = haversineM(lat, lon, pLat, pLon)
        if (distanceM > radiusM) continue
        const kind = typeof feature.properties.kind === 'string' ? feature.properties.kind : ''
        found.set(`${name}@${pLat.toFixed(6)},${pLon.toFixed(6)}`, { name, kind, lat: pLat, lon: pLon, distanceM })
      }
    }
  }
  return [...found.values()].sort((a, b) => a.distanceM - b.distanceM).slice(0, MAX_RESULTS)
}
