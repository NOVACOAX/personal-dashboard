import { writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { zxyToTileId } from 'pmtiles'
// @ts-expect-error vt-pbf ships no types
import vtpbf from 'vt-pbf'

export type FixturePoint = { lat: number; lon: number; props: Record<string, string | number | boolean> }
const EXTENT = 4096

/** Web-mercator tile (fractional) of a point. */
function tileCoords(lat: number, lon: number, z: number) {
  const n = 2 ** z
  const rad = (lat * Math.PI) / 180
  return { x: ((lon + 180) / 360) * n, y: ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n }
}

/** Centre of a tile as lat/lon, so a test can place points around a known spot inside one tile. */
export function tileCentre(z: number, x: number, y: number) {
  const n = 2 ** z
  const lon = ((x + 0.5) / n) * 360 - 180
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n))) * 180) / Math.PI
  return { lat, lon }
}

/** An MVT tile as vt-pbf wants it: layers of point features, geometry in tile-local coordinates. */
function mvtTile(layers: Record<string, FixturePoint[]>, z: number, x: number, y: number): Buffer {
  const out: Record<string, unknown> = {}
  for (const [name, points] of Object.entries(layers)) {
    out[name] = {
      version: 2, name, extent: EXTENT, length: points.length,
      feature: (i: number) => {
        const p = points[i]
        const t = tileCoords(p.lat, p.lon, z)
        const geom = [[{ x: Math.round((t.x - x) * EXTENT), y: Math.round((t.y - y) * EXTENT) }]]
        return { id: i + 1, type: 1, properties: p.props, loadGeometry: () => geom }
      },
    }
  }
  return Buffer.from(vtpbf.fromVectorTileJs({ layers: out }))
}

const varint = (n: number): number[] => {
  const bytes: number[] = []
  while (n >= 0x80) { bytes.push((n % 0x80) | 0x80); n = Math.floor(n / 0x80) }
  bytes.push(n)
  return bytes
}

/**
 * Writes a valid PMTiles v3 archive holding exactly one MVT tile: 127-byte header, a root directory with
 * one entry, empty JSON metadata, then the tile. Internal compression is none; the tile may be gzipped.
 */
export async function writeOneTilePmtiles(
  file: string,
  tile: { z: number; x: number; y: number; layers: Record<string, FixturePoint[]> },
  opts: { gzipTile?: boolean } = {},
): Promise<Buffer> {
  const raw = mvtTile(tile.layers, tile.z, tile.x, tile.y)
  const data = opts.gzipTile ? gzipSync(raw) : raw
  const dir = Buffer.from([
    ...varint(1), // one entry
    ...varint(zxyToTileId(tile.z, tile.x, tile.y)), // tile id (delta from 0)
    ...varint(1), // run length
    ...varint(data.length), // length
    ...varint(1), // offset + 1 (0 would mean "directly after the previous entry")
  ])
  const meta = Buffer.from('{}')
  const rootOffset = 127
  const metaOffset = rootOffset + dir.length
  const dataOffset = metaOffset + meta.length

  const header = Buffer.alloc(127)
  header.write('PMTiles', 0, 'latin1')
  header.writeUInt8(3, 7)
  const u64 = (off: number, v: number) => header.writeBigUInt64LE(BigInt(v), off)
  u64(8, rootOffset); u64(16, dir.length)
  u64(24, metaOffset); u64(32, meta.length)
  u64(40, 0); u64(48, 0) // no leaf directories
  u64(56, dataOffset); u64(64, data.length)
  u64(72, 1); u64(80, 1); u64(88, 1)
  header.writeUInt8(1, 96) // clustered
  header.writeUInt8(1, 97) // internal compression: none
  header.writeUInt8(opts.gzipTile ? 2 : 1, 98) // tile compression
  header.writeUInt8(1, 99) // tile type: MVT
  header.writeUInt8(tile.z, 100); header.writeUInt8(tile.z, 101)
  const c = tileCentre(tile.z, tile.x, tile.y)
  header.writeInt32LE(Math.round((c.lon - 0.01) * 1e7), 102); header.writeInt32LE(Math.round((c.lat - 0.01) * 1e7), 106)
  header.writeInt32LE(Math.round((c.lon + 0.01) * 1e7), 110); header.writeInt32LE(Math.round((c.lat + 0.01) * 1e7), 114)
  header.writeUInt8(tile.z, 118)
  header.writeInt32LE(Math.round(c.lon * 1e7), 119); header.writeInt32LE(Math.round(c.lat * 1e7), 123)

  const bytes = Buffer.concat([header, dir, meta, data])
  await writeFile(file, bytes)
  return raw
}

/** Move a point `metres` due north (good enough for tests at ~1 km scale). */
export const northOf = (lat: number, lon: number, metres: number) => ({ lat: lat + metres / 111_320, lon })
