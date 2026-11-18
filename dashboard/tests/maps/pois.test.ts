import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PMTiles, TileType } from 'pmtiles'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeMapSources, fileSource } from '../../server/maps/fileSource'
import { nearbyPois } from '../../server/maps/pois'
import { northOf, tileCentre, writeOneTilePmtiles } from '../helpers/pmtiles'

let dir: string
let file: string
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'pois-')); file = join(dir, 'kenya.pmtiles') })
afterEach(async () => { await closeMapSources(); await rm(dir, { recursive: true, force: true }) })

// A z15 tile near Nairobi; the query point is its centre.
const T = { z: 15, x: 19_850, y: 16_400 }
const here = tileCentre(T.z, T.x, T.y)
const poi = (metres: number, props: Record<string, string>) => ({ ...northOf(here.lat, here.lon, metres), props })
const layers = {
  pois: [
    poi(400, { name: 'Far café', kind: 'cafe' }),
    poi(50, { name: 'Near shop', kind: 'convenience' }),
    poi(180, { name: 'Mid clinic', kind: 'hospital' }),
    poi(20, { kind: 'bench' }), // within range but unnamed
  ],
  places: [poi(10, { name: 'A town label' })], // named but not in the pois layer
}

describe('fixture', () => {
  it('round-trips through the pmtiles reader', async () => {
    const raw = await writeOneTilePmtiles(file, { ...T, layers })
    const pm = new PMTiles(fileSource(file))
    const h = await pm.getHeader()
    expect(h).toMatchObject({ specVersion: 3, tileType: TileType.Mvt, minZoom: 15, maxZoom: 15 })
    const got = await pm.getZxy(T.z, T.x, T.y)
    expect(Buffer.from(got!.data).equals(raw)).toBe(true)
    expect(await pm.getZxy(T.z, T.x + 1, T.y)).toBeUndefined()
  })
})

describe('nearbyPois', () => {
  it('named pois within the radius come back nearest first', async () => {
    await writeOneTilePmtiles(file, { ...T, layers })
    const got = await nearbyPois(here.lat, here.lon, 250, file)
    expect(got.map(p => p.name)).toEqual(['Near shop', 'Mid clinic'])
    expect(got.map(p => p.kind)).toEqual(['convenience', 'hospital'])
    expect(got[0].distanceM).toBeGreaterThan(45)
    expect(got[0].distanceM).toBeLessThan(55)
    expect(got[1].distanceM).toBeGreaterThan(170)
    expect(got[1].distanceM).toBeLessThan(190)
    expect(got[0].lat).toBeCloseTo(here.lat + 50 / 111_320, 5)
  })

  it('reads gzip-compressed tiles and a wider radius', async () => {
    await writeOneTilePmtiles(file, { ...T, layers }, { gzipTile: true })
    const got = await nearbyPois(here.lat, here.lon, 500, file)
    expect(got.map(p => p.name)).toEqual(['Near shop', 'Mid clinic', 'Far café'])
  })

  it('finds a poi in the neighbouring tile', async () => {
    // The query point sits in the next tile east, a few metres from the shared edge.
    const east = tileCentre(T.z, T.x + 1, T.y)
    const edge = { lat: here.lat, lon: (here.lon + east.lon) / 2 + 0.00002 }
    await writeOneTilePmtiles(file, { ...T, layers: { pois: [{ lat: edge.lat, lon: edge.lon - 0.0002, props: { name: 'Edge stall' } }] } })
    const got = await nearbyPois(edge.lat, edge.lon + 0.0001, 250, file)
    expect(got.map(p => p.name)).toEqual(['Edge stall'])
  })

  it('returns an empty list when the file is missing or the tiles hold nothing', async () => {
    expect(await nearbyPois(here.lat, here.lon, 250, join(dir, 'absent.pmtiles'))).toEqual([])
    await writeOneTilePmtiles(file, { ...T, layers })
    expect(await nearbyPois(-30, 20, 250, file)).toEqual([])
  })
})
