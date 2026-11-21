import { createTestDb } from '../helpers/db'
import type { Db } from '../../server/db/client'
import { type NewEvent, listEvents, replaceWindow, upsertEvents } from '../../server/events/store'
import { addDays } from '../../server/lib/dates'
import { hideStay, isHidden, loadHidden, unhideStay } from '../../server/places/hidden'
import { listStays } from '../../server/places/store'
import { placesSummary } from '../../server/places/summary'
import { placesCountries } from '../../server/places/countries'

const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+03:00`)
const D = '2026-11-18'
const A = { lat: -1.2800, lon: 36.8200 }
const day = (d = D) => [at(d, '00:00'), at(addDays(d, 1), '00:00')] as const
const stay = (id: string, st: Date, en: Date, where = A, town = 'Nairobi'): NewEvent => ({
  source: 'owntracks', kind: 'stay', startAt: st, endAt: en, externalId: id, data: { ...where, place: town, country: 'Kenya', minutes: 0 },
})
const point = (id: string, when: Date): NewEvent => ({ source: 'owntracks', kind: 'location', startAt: when, externalId: id, device: 'phone', data: { ...A, acc: 5 } })
const NOON = at(D, '23:00')

async function seeded(): Promise<{ db: Db; id: number }> {
  const db = await createTestDb()
  await upsertEvents(db, [stay('s1', at(D, '09:00'), at(D, '12:00')), stay('s2', at(D, '14:00'), at(D, '15:00'), { lat: -1.35, lon: 36.9 }, 'Kitengela')])
  const [first] = await listStays(db, ...day(), NOON)
  return { db, id: first!.id }
}

test('hidden stays leave stays and summary', async () => {
  const { db, id } = await seeded()
  expect((await placesSummary(db, ...day(), NOON)).places).toHaveLength(2)
  const r = await hideStay(db, id)
  expect(r).toMatchObject({ hiddenId: expect.any(Number) })
  expect((await listStays(db, ...day(), NOON)).map(s => s.start)).toEqual([at(D, '14:00').toISOString()])
  expect((await placesSummary(db, ...day(), NOON)).places).toHaveLength(1)
})

test('hidden survives a recompute', async () => {
  const { db, id } = await seeded()
  await hideStay(db, id)
  // The stays job replaces the window with a recomputed stay: start +4 min, end +2 h, a new id.
  await replaceWindow(db, 'owntracks', ['stay'], ...day(), [stay('s1-new', at(D, '09:04'), at(D, '14:00'))])
  expect(await listStays(db, ...day(), NOON)).toEqual([])
})

test("another day's visit stays visible", async () => {
  const { db, id } = await seeded()
  await hideStay(db, id)
  const next = addDays(D, 1)
  await upsertEvents(db, [stay('s3', at(next, '09:00'), at(next, '12:00'))])
  expect(await listStays(db, ...day(next), at(next, '23:00'))).toHaveLength(1)
})

test('unhide brings it back', async () => {
  const { db, id } = await seeded()
  const { hiddenId } = (await hideStay(db, id))!
  expect(await unhideStay(db, hiddenId)).toBe(true)
  expect(await listStays(db, ...day(), NOON)).toHaveLength(2)
  expect(await unhideStay(db, hiddenId)).toBe(false)
  expect(await hideStay(db, 999_999)).toBeNull()
})

test('the raw trail is untouched', async () => {
  const { db, id } = await seeded()
  await upsertEvents(db, [point('p1', at(D, '09:30')), point('p2', at(D, '10:30'))])
  await hideStay(db, id)
  expect((await listEvents(db, { from: day()[0], to: day()[1], sources: ['owntracks'] })).filter(e => e.kind === 'location')).toHaveLength(2)
})

test('a hidden stay leaves the countries list', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [{ ...stay('far', at(D, '09:00'), at(D, '12:00'), { lat: -6.8, lon: 39.28 }), data: { lat: -6.8, lon: 39.28, place: 'Dar es Salaam', country: 'TZ', minutes: 0 } }])
  const [s] = await listStays(db, ...day(), NOON)
  await hideStay(db, s!.id)
  expect((await placesCountries(db)).trail).toEqual([])
})

test('isHidden: within 150 m and overlapping at least half of the shorter visit', () => {
  const h = [{ id: 1, startAt: at(D, '09:00'), endAt: at(D, '12:00'), lat: A.lat, lon: A.lon, createdAt: new Date() }]
  expect(isHidden(h, { start: at(D, '10:00'), end: at(D, '11:00'), lat: A.lat + 0.001, lon: A.lon })).toBe(true) // ~111 m
  expect(isHidden(h, { start: at(D, '10:00'), end: at(D, '11:00'), lat: A.lat + 0.002, lon: A.lon })).toBe(false) // ~222 m
  expect(isHidden(h, { start: at(D, '11:30'), end: at(D, '14:00'), lat: A.lat, lon: A.lon })).toBe(false) // 30 of 150 min
})

test('loadHidden lists them', async () => {
  const { db, id } = await seeded()
  await hideStay(db, id)
  expect(await loadHidden(db)).toHaveLength(1)
})
