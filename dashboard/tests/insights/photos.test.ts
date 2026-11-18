import { createTestDb } from '../helpers/db'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { buildDay } from '../../server/insights/day'
import { clusterPhotos, listPhotos } from '../../server/insights/photos'
import type { StayView } from '../../shared/types/insights'

const D = '2026-11-18'
const at = (hm: string) => new Date(`${D}T${hm}:00+03:00`)
// About 111 m per 0.001 degree of latitude.
const LAT = -1.28
const LON = 36.82
const north = (m: number) => LAT + m / 111_195

const photo = (id: string, hm: string, over: Partial<{ lat: number | null; lon: number | null; personIds: string[] }> = {}) =>
  ({ id, at: at(hm), lat: LAT, lon: LON, personIds: [] as string[], ...over })

const stay: StayView = { id: 7, start: at('10:00').toISOString(), end: at('12:00').toISOString(), minutes: 120, lat: LAT, lon: LON, name: 'Cafe', placeId: 1, isHome: false, running: false }

test('photos inside a stay join that stay\'s cluster', () => {
  const r = clusterPhotos([photo('a', '10:30'), photo('b', '11:00', { lat: north(150) }), photo('c', '13:00')], [stay])
  expect(r.clusters).toHaveLength(2)
  expect(r.clusters[0]).toMatchObject({ stayId: 7, place: 'Cafe', photoIds: ['a', 'b'] })
  // Outside the stay's time: not part of it.
  expect(r.clusters[1]).toMatchObject({ stayId: null, place: null, photoIds: ['c'] })
})

test('a photo more than 200 m from the stay does not join it', () => {
  const r = clusterPhotos([photo('far', '10:30', { lat: north(250) })], [stay])
  expect(r.clusters).toHaveLength(1)
  expect(r.clusters[0].stayId).toBeNull()
})

test('a photo near two stays joins the nearest', () => {
  const other: StayView = { ...stay, id: 8, lat: north(100), name: 'Shop' }
  const r = clusterPhotos([photo('a', '10:30', { lat: north(90) })], [stay, other])
  expect(r.clusters).toHaveLength(1)
  expect(r.clusters[0]).toMatchObject({ stayId: 8, place: 'Shop' })
})

test('photos without coordinates are not clustered', () => {
  const r = clusterPhotos([photo('a', '09:00', { lat: null, lon: null }), photo('b', '09:01', { lat: 0, lon: 0 }), photo('c', '09:02', { lat: 1, lon: null }), photo('d', '09:03')], [])
  expect(r.unplaced).toEqual(['a', 'b', 'c'])
  expect(r.clusters).toHaveLength(1)
  expect(r.clusters[0].photoIds).toEqual(['d'])
  expect(r.clusters.some(c => c.lat === 0)).toBe(false)
})

test('photos close together chain into one cluster with mean position and time span', () => {
  const r = clusterPhotos([photo('b', '09:10', { lat: north(200) }), photo('a', '09:00'), photo('c', '09:35', { lat: north(400) })], [])
  expect(r.clusters).toHaveLength(1)
  expect(r.clusters[0]).toMatchObject({ photoIds: ['a', 'b', 'c'], start: at('09:00').toISOString(), end: at('09:35').toISOString() })
  expect(r.clusters[0].lat).toBeCloseTo(north(200), 6)
})

test('photos far apart in time start a new cluster', () => {
  const r = clusterPhotos([photo('a', '09:00'), photo('b', '09:45', { lat: north(300) })], [])
  expect(r.clusters.map(c => c.photoIds)).toEqual([['a'], ['b']])
})

test('photos far apart in distance start a new cluster', () => {
  const r = clusterPhotos([photo('a', '09:00'), photo('b', '09:05', { lat: north(400) })], [])
  expect(r.clusters).toHaveLength(2)
})

test('people counts per cluster, biggest first', () => {
  const r = clusterPhotos([photo('a', '09:00', { personIds: ['P', 'Q'] }), photo('b', '09:01', { personIds: ['P'] }), photo('c', '09:02', { personIds: ['P', 'Q', 'A'] })], [])
  expect(r.clusters[0].people).toEqual([{ id: 'P', count: 3 }, { id: 'Q', count: 2 }, { id: 'A', count: 1 }])
})

test('clusters are ordered by start', () => {
  const r = clusterPhotos([photo('late', '15:00'), photo('in', '10:30')], [stay])
  expect(r.clusters.map(c => c.start)).toEqual([at('10:30').toISOString(), at('15:00').toISOString()])
})

const immich = (id: string, kind: 'photo' | 'video', hm: string, data: Record<string, unknown> = {}): NewEvent =>
  ({ source: 'immich', kind, startAt: at(hm), endAt: null, externalId: id, data: { assetId: `asset-${id}`, lat: LAT, lon: LON, personIds: ['P'], ...data } })

test('listPhotos returns immich photos and videos in the window, oldest first', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    immich('2', 'video', '11:00'), immich('1', 'photo', '10:00'), immich('3', 'photo', '23:30'),
    { source: 'spotify', kind: 'play', startAt: at('10:30'), endAt: at('10:33'), externalId: 'x', data: {} },
  ])
  const r = await listPhotos(db, at('09:00'), at('12:00'))
  expect(r.map(p => [p.id, p.isVideo])).toEqual([['asset-1', false], ['asset-2', true]])
  expect(r[0]).toMatchObject({ lat: LAT, lon: LON, personIds: ['P'] })
})

test('listPhotos returns null coordinates for 0/0 and half-null pairs', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    immich('1', 'photo', '10:00', { lat: 0, lon: 0 }),
    immich('2', 'photo', '10:01', { lat: 1, lon: null }),
    immich('3', 'photo', '10:02', { lat: null, lon: 2 }),
    immich('4', 'photo', '10:03', { lat: 0, lon: 36.8 }),
  ])
  const r = await listPhotos(db, at('09:00'), at('12:00'))
  expect(r.map(p => [p.lat, p.lon])).toEqual([[null, null], [null, null], [null, null], [0, 36.8]])
})

test('buildDay fills photos with clusters and unplaced ids', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    { source: 'owntracks', kind: 'stay', startAt: at('10:00'), endAt: at('12:00'), externalId: 's', data: { lat: LAT, lon: LON, place: 'Cafe', minutes: 120 } },
    immich('1', 'photo', '10:30'), immich('2', 'photo', '14:00', { lat: null, lon: null }), immich('3', 'photo', '16:00'),
  ])
  const v = await buildDay(db, D, at('20:00'))
  expect(v.photos.unplaced).toEqual(['asset-2'])
  expect(v.photos.clusters.map(c => [c.photoIds, c.place])).toEqual([[['asset-1'], 'Cafe'], [['asset-3'], null]])
})
