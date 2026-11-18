import { eq } from 'drizzle-orm'
import { createTestDb } from '../helpers/db'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { place } from '../../server/db/schema'
import { addDays } from '../../server/lib/dates'
import { createPlace, listStays, updatePlace } from '../../server/places/store'
import { inferHome } from '../../server/places/home'
import { RangeQuery, previousRange, rangeWindow } from '../../server/places/range'
import { placesSummary } from '../../server/places/summary'

// Tests run in Africa/Nairobi (UTC+3).
const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+03:00`)
const D = '2026-11-18'
const A = { lat: -1.2800, lon: 36.8200 }
const B = { lat: -1.3500, lon: 36.9000 }

const stay = (id: string, st: Date, en: Date | null, where = A, data: Record<string, unknown> = {}): NewEvent => ({
  source: 'owntracks', kind: 'stay', startAt: st, endAt: en, externalId: id, data: { ...where, place: 'Nairobi', country: 'Kenya', minutes: 0, ...data },
})
/** A stay from 20:00 on `date` to 07:00 the next morning: it covers 03:00 of the next date. */
const night = (date: string, where = A) => stay(`night-${date}-${where.lat}`, at(date, '20:00'), at(addDays(date, 1), '07:00'), where)
const point = (id: string, when: Date, lat: number, lon: number): NewEvent => ({
  source: 'owntracks', kind: 'location', startAt: when, externalId: id, device: 'phone', data: { lat, lon, acc: 5 },
})
const photo = (id: string, when: Date, lat: number | null): NewEvent => ({
  source: 'immich', kind: 'photo', startAt: when, externalId: id, data: { lat, lon: lat === null ? null : 36.82, assetId: id },
})

test('a stay takes the name of a place within its radius', async () => {
  const db = await createTestDb()
  const id = await createPlace(db, { name: 'Office', lat: A.lat + 0.0005, lon: A.lon, category: 'work' })
  await upsertEvents(db, [stay('s1', at(D, '08:00'), at(D, '10:00'))])
  const stays = await listStays(db, at(D, '00:00'), at(addDays(D, 1), '00:00'), at(D, '12:00'))
  expect(stays).toHaveLength(1)
  expect(stays[0]).toMatchObject({ name: 'Office', placeId: id, isHome: false, minutes: 120, running: false })
})

test('the nearest of several matching places wins, and a place out of radius does not match', async () => {
  const db = await createTestDb()
  await createPlace(db, { name: 'Far', lat: A.lat + 0.001, lon: A.lon }) // ~111 m
  const near = await createPlace(db, { name: 'Near', lat: A.lat + 0.0002, lon: A.lon }) // ~22 m
  await createPlace(db, { name: 'Outside', lat: A.lat + 0.01, lon: A.lon }) // ~1.1 km
  await upsertEvents(db, [stay('s1', at(D, '08:00'), at(D, '10:00'))])
  const [s] = await listStays(db, at(D, '00:00'), at(addDays(D, 1), '00:00'), at(D, '12:00'))
  expect(s).toMatchObject({ name: 'Near', placeId: near })
})

test('a stay with no place keeps the town name and placeId null', async () => {
  const db = await createTestDb()
  await createPlace(db, { name: 'Elsewhere', lat: B.lat, lon: B.lon })
  await upsertEvents(db, [stay('s1', at(D, '08:00'), at(D, '10:00')), stay('s2', at(D, '11:00'), at(D, '12:00'), A, { place: null })])
  const stays = await listStays(db, at(D, '00:00'), at(addDays(D, 1), '00:00'), at(D, '13:00'))
  expect(stays[0]).toMatchObject({ name: 'Nairobi', placeId: null, isHome: false })
  expect(stays[1]).toMatchObject({ name: 'Unknown place', placeId: null })
})

test('inferHome picks the place with the most nights', async () => {
  const db = await createTestDb()
  const now = at(D, '12:00')
  const nights = ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14']
  await upsertEvents(db, [...nights.map(d => night(d, A)), night('2026-11-15', B), night('2026-11-16', B)])
  const id = await inferHome(db, now)
  expect(id).not.toBeNull()
  const rows = await db.select().from(place)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ id, name: 'Home', source: 'auto', isHome: true, homeManual: false, lat: A.lat, lon: A.lon })
  // Running again reuses the same place.
  expect(await inferHome(db, now)).toBe(id)
  expect(await db.select().from(place)).toHaveLength(1)
})

test('inferHome reuses a place at the winning cluster and moves the home flag to it', async () => {
  const db = await createTestDb()
  const old = await createPlace(db, { name: 'Old flat', lat: B.lat, lon: B.lon, isHome: true })
  await db.update(place).set({ source: 'auto', homeManual: false }).where(eq(place.id, old))
  const flat = await createPlace(db, { name: 'Flat', lat: A.lat + 0.0003, lon: A.lon })
  await upsertEvents(db, [night('2026-11-10', A), night('2026-11-11', A), night('2026-11-12', B)])
  expect(await inferHome(db, at(D, '12:00'))).toBe(flat)
  const rows = await db.select().from(place)
  expect(rows.find(r => r.id === flat)!.isHome).toBe(true)
  expect(rows.find(r => r.id === old)!.isHome).toBe(false)
})

test('inferHome returns null with no overnight stays', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [stay('day', at('2026-11-12', '09:00'), at('2026-11-12', '17:00'))])
  expect(await inferHome(db, at(D, '12:00'))).toBeNull()
  expect(await db.select().from(place)).toEqual([])
})

test('inferHome never overrides a home the user set', async () => {
  const db = await createTestDb()
  const mine = await createPlace(db, { name: 'My house', lat: B.lat, lon: B.lon })
  await updatePlace(db, mine, { isHome: true })
  await upsertEvents(db, [night('2026-11-10', A), night('2026-11-11', A), night('2026-11-12', A)])
  expect(await inferHome(db, at(D, '12:00'))).toBe(mine)
  const rows = await db.select().from(place)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ id: mine, name: 'My house', isHome: true, homeManual: true })
})

test('a home chosen in Settings keeps winning', async () => {
  const db = await createTestDb()
  const flat = await createPlace(db, { name: 'Flat', lat: A.lat, lon: A.lon })
  const other = await createPlace(db, { name: 'Other', lat: B.lat, lon: B.lon })
  await upsertEvents(db, [night('2026-11-10', A), night('2026-11-11', A)])
  expect(await inferHome(db, at(D, '12:00'))).toBe(flat)
  await updatePlace(db, other, { isHome: true })
  // Many more nights at A do not move a home the user chose.
  await upsertEvents(db, ['2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15'].map(d => night(d, A)))
  expect(await inferHome(db, at(D, '12:00'))).toBe(other)
  const rows = await db.select().from(place)
  expect(rows.filter(r => r.isHome).map(r => r.id)).toEqual([other])
  // Un-homing it hands the decision back to inference.
  await updatePlace(db, other, { isHome: false })
  expect(await inferHome(db, at(D, '12:00'))).toBe(flat)
})

test('inferHome may move an inferred home that sits on a user-created place', async () => {
  const db = await createTestDb()
  const flat = await createPlace(db, { name: 'Flat', lat: A.lat, lon: A.lon })
  const bNights = Array.from({ length: 16 }, (_, i) => night(addDays('2026-11-15', i), B))
  await upsertEvents(db, [...['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14'].map(d => night(d, A)), ...bNights])
  expect(await inferHome(db, at(D, '12:00'))).toBe(flat)
  expect((await db.select().from(place).where(eq(place.id, flat)))[0]).toMatchObject({ source: 'user', isHome: true, homeManual: false })
  // Two and a half weeks on, the nights are at B: inference moves home there.
  const moved = await inferHome(db, at('2026-12-05', '12:00'))
  expect(moved).not.toBe(flat)
  const rows = await db.select().from(place)
  expect(rows.filter(r => r.isHome).map(r => r.id)).toEqual([moved])
  expect(rows.find(r => r.id === moved)).toMatchObject({ name: 'Home', source: 'auto', homeManual: false })
})

test('setting a new home clears the old one', async () => {
  const db = await createTestDb()
  const first = await createPlace(db, { name: 'First', lat: A.lat, lon: A.lon, isHome: true })
  const second = await createPlace(db, { name: 'Second', lat: B.lat, lon: B.lon })
  await updatePlace(db, second, { isHome: true })
  const rows = await db.select().from(place)
  expect(rows.find(r => r.id === first)!.isHome).toBe(false)
  expect(rows.find(r => r.id === second)!.isHome).toBe(true)
  await updatePlace(db, second, { name: 'Renamed' })
  expect((await db.select().from(place).where(eq(place.id, second)))[0]).toMatchObject({ name: 'Renamed', isHome: true })
})

test('creating a place as home clears the old home', async () => {
  const db = await createTestDb()
  const first = await createPlace(db, { name: 'First', lat: A.lat, lon: A.lon, isHome: true })
  const second = await createPlace(db, { name: 'Second', lat: B.lat, lon: B.lon, isHome: true })
  const rows = await db.select().from(place)
  expect(rows.filter(r => r.isHome).map(r => r.id)).toEqual([second])
  expect(rows.find(r => r.id === first)!.isHome).toBe(false)
})

test('summary counts away minutes outside home stays', async () => {
  const db = await createTestDb()
  const home = await createPlace(db, { name: 'Home', lat: A.lat, lon: A.lon, isHome: true })
  const from = at(D, '00:00')
  const to = at(addDays(D, 1), '00:00')
  await upsertEvents(db, [
    stay('home1', at(D, '00:00'), at(D, '09:00'), A),
    stay('town', at(D, '10:00'), at(D, '12:00'), B, { place: 'Thika', country: 'Kenya' }),
    stay('home2', at(D, '14:00'), at(D, '20:00'), A),
    // First trail point 08:00, last 18:00: ten hours, minus an hour at home (08:00-09:00) and four (14:00-18:00).
    point('p1', at(D, '08:00'), A.lat, A.lon),
    point('p2', at(D, '10:00'), B.lat, B.lon),
    point('p3', at(D, '18:00'), A.lat, A.lon),
    photo('ph-home', at(D, '08:30'), A.lat),
    photo('ph-away', at(D, '11:00'), B.lat),
    photo('ph-nogps', at(D, '11:30'), null),
  ])
  const s = await placesSummary(db, from, to)
  expect(s.awayMinutes).toBe(5 * 60)
  expect(s.photosAway).toBe(1)
  expect(s.countries).toEqual(['Kenya'])
  // A to B to A: about 2 x 12.3 km.
  expect(s.distanceKm).toBeGreaterThan(20)
  expect(s.distanceKm).toBeLessThan(30)
  expect(s.longestTripKm).toBeCloseTo(s.distanceKm / 2, 0)
  expect(s.places.map(p => [p.name, p.minutes, p.visits, p.isHome])).toEqual([['Home', 9 * 60 + 6 * 60, 2, true], ['Thika', 120, 1, false]])
  expect(s.places[0]).toMatchObject({ placeId: home, lastAt: at(D, '14:00').toISOString() })
  expect(s.places[1]).toMatchObject({ placeId: null })
})

test('summary has no longest trip without a home, and groups unmatched stays by name', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    stay('a', at(D, '08:00'), at(D, '09:00'), A, { place: 'Thika' }),
    stay('b', at(D, '10:00'), at(D, '12:00'), A, { place: 'Thika', country: 'Kenya' }),
    stay('c', at(D, '13:00'), at(D, '13:30'), B, { place: 'Kiambu', country: null }),
    point('p1', at(D, '08:00'), A.lat, A.lon), point('p2', at(D, '13:00'), B.lat, B.lon),
  ])
  const s = await placesSummary(db, at(D, '00:00'), at(addDays(D, 1), '00:00'))
  expect(s.longestTripKm).toBe(0)
  expect(s.places.map(p => [p.name, p.minutes, p.visits])).toEqual([['Thika', 180, 2], ['Kiambu', 30, 1]])
  expect(s.countries).toEqual(['Kenya'])
})

test('summary of an empty window is zeroes', async () => {
  const db = await createTestDb()
  expect(await placesSummary(db, at(D, '00:00'), at(addDays(D, 1), '00:00'))).toEqual({ distanceKm: 0, places: [], awayMinutes: 0, longestTripKm: 0, photosAway: 0, countries: [] })
})

describe('range query', () => {
  const ok = (from: string, to: string) => RangeQuery.safeParse({ from, to }).success

  test('accepts one day and up to 400 days, and rejects the rest', () => {
    expect(ok('2026-11-18', '2026-11-18')).toBe(true)
    expect(ok('2025-10-15', '2026-11-18')).toBe(true) // 400 days inclusive
    expect(ok('2025-10-14', '2026-11-18')).toBe(false) // 401
    expect(ok('2026-11-18', '2026-11-17')).toBe(false)
    expect(ok('2026-11-18', '2026-13-45')).toBe(false)
    expect(ok('2026-11-18', 'tomorrow')).toBe(false)
  })

  test('the window covers both end days and the previous range is the same length just before', () => {
    const q = { from: '2026-11-16', to: '2026-11-18' }
    expect(rangeWindow(q)).toEqual({ from: at('2026-11-16', '00:00'), to: at('2026-11-19', '00:00') })
    expect(previousRange(q)).toEqual({ from: '2026-11-13', to: '2026-11-15' })
  })
})
