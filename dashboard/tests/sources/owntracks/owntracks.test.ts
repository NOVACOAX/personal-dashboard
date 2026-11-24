import { createTestDb } from '../../helpers/db'
import { listEvents } from '../../../server/events/store'
import { runJob } from '../../../server/jobs/runner'
import { ingestOwnTracks } from '../../../server/sources/owntracks/ingest'
import { mergeTrail } from '../../../server/sources/owntracks/trail'
import { computeStays, haversineM } from '../../../server/sources/owntracks/stays'
import { loadPlaces } from '../../../server/sources/owntracks/places'
import { makeOwntracksStays } from '../../../server/sources/owntracks/jobs'
import { extractCities } from '../../../scripts/build-data'

const T0 = Date.parse('2026-11-18T06:00:00Z') / 1000
const loc = (tst: number, lat: number, lon: number, acc = 10) => ({ _type: 'location', tst, lat, lon, acc, alt: 1700, vel: 0, batt: 80, conn: 'w', t: 'p' })
const all = { from: new Date('2026-11-01Z'), to: new Date('2026-12-01Z') }
// ~0.0009° latitude ≈ 100 m
const HOME = [-1.2921, 36.8219] as const
const WORK = [-1.2635, 36.8030] as const

test('same point posted twice is stored once; non-location messages are acknowledged but not stored', async () => {
  const db = await createTestDb()
  expect(await ingestOwnTracks(db, 'iphone', loc(T0, ...HOME))).toBe(1)
  expect(await ingestOwnTracks(db, 'iphone', [loc(T0, ...HOME), { _type: 'transition', tst: T0, event: 'leave' }, { _type: 'lwt' }])).toBe(1)
  const ev = await listEvents(db, all)
  expect(ev).toHaveLength(1)
  expect(ev[0]).toMatchObject({ source: 'owntracks', kind: 'location', device: 'iphone', externalId: `iphone:${T0}`,
    startAt: new Date(T0 * 1000), data: { lat: HOME[0], lon: HOME[1], acc: 10, batt: 80, trigger: 'p' } })
})

test('bad bodies are ignored, not stored', async () => {
  const db = await createTestDb()
  expect(await ingestOwnTracks(db, 'iphone', { _type: 'location', lat: 'x' })).toBe(0)
  expect(await ingestOwnTracks(db, 'iphone', null)).toBe(0)
})

test('merged trail keeps the more accurate phone per minute', () => {
  const at = (s: number) => new Date((T0 + s) * 1000)
  const trail = mergeTrail([
    { device: 'iphone', at: at(5), lat: 1, lon: 1, acc: 50 },
    { device: 'android', at: at(20), lat: 2, lon: 2, acc: 8 },
    { device: 'iphone', at: at(70), lat: 3, lon: 3, acc: 5 },
  ])
  expect(trail.map(p => [p.lat, p.device])).toEqual([[2, 'android'], [3, 'iphone']])
})

test('distance is about right', () => {
  expect(Math.round(haversineM(HOME[0], HOME[1], HOME[0] + 0.0009, HOME[1]) / 10) * 10).toBe(100)
})

test('20 minutes within 100 m is one stay; walking away ends it; a 5-minute pause is not a stay', () => {
  const pts = []
  for (let m = 0; m <= 20; m++) pts.push({ device: 'iphone', at: new Date((T0 + m * 60) * 1000), lat: HOME[0] + (m % 2) * 0.0005, lon: HOME[1], acc: 10 })
  for (let m = 25; m <= 40; m++) pts.push({ device: 'iphone', at: new Date((T0 + m * 60) * 1000), lat: HOME[0] + (m - 24) * 0.003, lon: HOME[1], acc: 10 })
  for (let m = 41; m <= 45; m++) pts.push({ device: 'iphone', at: new Date((T0 + m * 60) * 1000), lat: WORK[0], lon: WORK[1], acc: 10 })
  const stays = computeStays(mergeTrail(pts))
  expect(stays).toHaveLength(1)
  // A stay lasts until you're next seen somewhere else (minute 25).
  expect(stays[0]).toMatchObject({ start: new Date(T0 * 1000), end: new Date((T0 + 25 * 60) * 1000), minutes: 25 })
  expect(Math.abs(stays[0].lat - HOME[0])).toBeLessThan(0.001)
})

test('a phone that reports rarely still gives an overnight stay (until next seen elsewhere)', () => {
  const at = (h: number) => new Date((T0 + h * 3600) * 1000)
  const stays = computeStays([
    { device: 'iphone', at: at(0), lat: HOME[0], lon: HOME[1], acc: 10 },
    { device: 'iphone', at: at(9), lat: WORK[0], lon: WORK[1], acc: 10 },
  ])
  expect(stays).toMatchObject([{ start: at(0), end: at(9), minutes: 540 }])
})

test('a gap longer than 12 hours does not become a stay (phone was off, not there)', () => {
  const at = (h: number) => new Date((T0 + h * 3600) * 1000)
  expect(computeStays([
    { device: 'iphone', at: at(0), lat: HOME[0], lon: HOME[1], acc: 10 },
    { device: 'iphone', at: at(30), lat: WORK[0], lon: WORK[1], acc: 10 },
  ])).toEqual([])
})

test('one point passed at speed is not a stay, however long until the next point (Karuri, 23 Nov)', () => {
  const at = (iso: string) => new Date(iso)
  expect(computeStays([
    { device: 'iPhone', at: at('2026-11-23T02:46:31Z'), lat: -1.1803, lon: 36.7260, acc: 23, vel: 36 },
    { device: 'iPhone', at: at('2026-11-23T02:52:46Z'), lat: -1.1976, lon: 36.7257, acc: 27, vel: 50 },
    { device: 'iPhone', at: at('2026-11-23T03:05:02Z'), lat: -1.2455, lon: 36.6652, acc: 1400, vel: null },
  ])).toEqual([])
})

test('one point with no speed is not a stay when the gap is only the drive to the next point (22 Nov)', () => {
  // 4.2 km in 11 minutes: at 30 km/h the drive alone takes 8.4 of them.
  const at = (iso: string) => new Date(iso)
  expect(computeStays([
    { device: 'iPhone', at: at('2026-11-22T02:42:56Z'), lat: -1.2579, lon: 36.7011, acc: 180, vel: null },
    { device: 'android', at: at('2026-11-22T02:54:03Z'), lat: -1.2505, lon: 36.6637, acc: 40, vel: null },
  ])).toEqual([])
})

test('one point, then a drive, is still a stay when the stop outlasts the drive', () => {
  // 20 minutes to the next point 4.2 km away: about 8 minutes driving, 12 stopped.
  const at = (m: number) => new Date((T0 + m * 60) * 1000)
  expect(computeStays([
    { device: 'iPhone', at: at(0), lat: -1.2579, lon: 36.7011, acc: 20, vel: 0 },
    { device: 'iPhone', at: at(20), lat: -1.2505, lon: 36.6637, acc: 20, vel: 45 },
  ])).toMatchObject([{ start: at(0), end: at(20), minutes: 20, points: 1 }])
})

test('a long stay seen by many hourly runs is stored once, not once per run', async () => {
  const db = await createTestDb()
  const job = makeOwntracksStays({ places: loadPlaces('Nairobi\tKE\t-1.28333\t36.81667') })
  // 60 hours at home, a point every 30 minutes, the job running every 3 hours as time passes.
  for (let h = 0; h <= 60; h += 3) {
    for (let m = h * 60; m < (h + 3) * 60 && m <= 60 * 60; m += 30) await ingestOwnTracks(db, 'iphone', loc(T0 + m * 60, HOME[0], HOME[1]))
    await runJob(db, job, { now: () => new Date((T0 + (h + 3) * 3600) * 1000) })
  }
  const stays = (await listEvents(db, { from: new Date('2026-11-01Z'), to: new Date('2026-12-31Z') })).filter(e => e.kind === 'stay')
  expect(stays).toHaveLength(1)
  expect(stays[0].startAt).toEqual(new Date(T0 * 1000))
  expect(stays[0].endAt).toEqual(new Date((T0 + 60 * 3600) * 1000))
}, 60000)

const TSV = ['Nairobi\tKE\t-1.28333\t36.81667', 'Thika\tKE\t-1.03326\t37.06933', 'Kampala\tUG\t0.31628\t32.58219'].join('\n')

test('nearest place finds Nairobi for central Nairobi coordinates', () => {
  const places = loadPlaces(TSV)
  expect(places.nearest(HOME[0], HOME[1])).toMatchObject({ name: 'Nairobi', country: 'KE' })
  expect(places.nearest(HOME[0], HOME[1])!.distanceKm).toBeLessThan(2)
  expect(places.nearest(-1.04, 37.07)!.name).toBe('Thika')
})

test('stays job turns the last two days of points into named stays, replacing old ones', async () => {
  const db = await createTestDb()
  for (let m = 0; m <= 30; m += 2) await ingestOwnTracks(db, 'iphone', loc(T0 + m * 60, HOME[0], HOME[1]))
  const job = makeOwntracksStays({ places: loadPlaces(TSV) })
  const res = await runJob(db, job, { now: () => new Date((T0 + 3600) * 1000) })
  expect(res.stats).toMatchObject({ points: 16, stays: 1 })
  const stays = (await listEvents(db, all)).filter(e => e.kind === 'stay')
  expect(stays).toHaveLength(1)
  expect(stays[0]).toMatchObject({ source: 'owntracks', startAt: new Date(T0 * 1000), data: { place: 'Nairobi', country: 'KE', minutes: 30 } })
  await runJob(db, job, { now: () => new Date((T0 + 3600) * 1000) })
  expect((await listEvents(db, all)).filter(e => e.kind === 'stay')).toHaveLength(1)
})

test('GeoNames cities1000 rows are trimmed to name, country, lat, lon', () => {
  const row = ['184745', 'Nairobi', 'Nairobi', 'NBO,Nairobi', '-1.28333', '36.81667', 'P', 'PPLC', 'KE', '', '30', '', '', '', '2750547', '', '1661', 'Africa/Nairobi', '2024-01-01'].join('\t')
  expect(extractCities(`${row}\n`)).toBe('Nairobi\tKE\t-1.28333\t36.81667\n')
})
