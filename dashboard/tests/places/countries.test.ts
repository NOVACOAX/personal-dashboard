import { createTestDb } from '../helpers/db'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { countryName, placesCountries } from '../../server/places/countries'

// Tests run in Africa/Nairobi (UTC+3).
const at = (date: string, hm = '12:00') => new Date(`${date}T${hm}:00+03:00`)

const stay = (id: string, when: Date, place: string | null, country: string | null): NewEvent => ({
  source: 'owntracks', kind: 'stay', startAt: when, endAt: new Date(when.getTime() + 3_600_000), externalId: id, data: { lat: -1.28, lon: 36.82, minutes: 60, place, country },
})
const point = (id: string, when: Date): NewEvent => ({
  source: 'owntracks', kind: 'location', startAt: when, externalId: id, device: 'phone', data: { lat: -1.28, lon: 36.82, acc: 5 },
})
const photo = (id: string, when: Date, city: string | null, country: string | null, kind: 'photo' | 'video' = 'photo'): NewEvent => ({
  source: 'immich', kind, startAt: when, externalId: id, data: { assetId: id, lat: null, lon: null, city, country },
})

test('countryName turns a two-letter code into its English name and leaves names alone', () => {
  expect(countryName('KE')).toBe('Kenya')
  expect(countryName('Kenya')).toBe('Kenya')
  expect(countryName('TZ')).toBe('Tanzania')
})

test('an empty database has no trail and no countries', async () => {
  const db = await createTestDb()
  expect(await placesCountries(db)).toEqual({ trailStart: null, trail: [], photosBefore: [] })
})

test('trail countries group their towns, busiest first, and codes and names meet in one row', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    point('p1', at('2026-11-18', '06:00')),
    stay('s1', at('2026-11-18'), 'Nairobi', 'KE'),
    stay('s2', at('2026-11-19'), 'Nairobi', 'KE'),
    stay('s3', at('2026-11-20'), 'Kiambu', 'Kenya'),
    stay('s4', at('2026-11-21'), 'Arusha', 'TZ'),
    stay('s5', at('2026-11-22'), null, null), // no town found: left out
  ])
  const r = await placesCountries(db)
  expect(r.trailStart).toBe(at('2026-11-18', '06:00').toISOString())
  expect(r.trail).toEqual([
    { country: 'Kenya', cities: ['Nairobi', 'Kiambu'], first: '2026-11-18', last: '2026-11-20', count: 3 },
    { country: 'Tanzania', cities: ['Arusha'], first: '2026-11-21', last: '2026-11-21', count: 1 },
  ])
})

test('photo countries count only photos from before the trail started', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    point('p1', at('2026-11-18', '06:00')),
    photo('a', at('2014-03-02'), 'Mombasa', 'Kenya'),
    photo('b', at('2019-08-10'), 'Kampala', 'Uganda'),
    photo('c', at('2020-01-05'), 'Kampala', 'Uganda', 'video'),
    photo('d', at('2021-06-01'), null, null), // no location: left out
    photo('e', at('2026-11-19'), 'Nairobi', 'Kenya'), // after the trail started: the trail covers it
  ])
  const r = await placesCountries(db)
  expect(r.photosBefore).toEqual([
    { country: 'Uganda', cities: ['Kampala'], first: '2019-08-10', last: '2020-01-05', count: 2 },
    { country: 'Kenya', cities: ['Mombasa'], first: '2014-03-02', last: '2014-03-02', count: 1 },
  ])
})

test('with no trail at all, every photo location counts', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [photo('a', at('2026-11-19'), 'Nairobi', 'Kenya')])
  const r = await placesCountries(db)
  expect(r.trailStart).toBeNull()
  expect(r.photosBefore).toEqual([{ country: 'Kenya', cities: ['Nairobi'], first: '2026-11-19', last: '2026-11-19', count: 1 }])
})
