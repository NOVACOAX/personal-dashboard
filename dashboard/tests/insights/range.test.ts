import { createTestDb } from '../helpers/db'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { createPlace } from '../../server/places/store'
import { TimelineRangeQuery, buildRange } from '../../server/insights/range'

// Tests run in Africa/Nairobi (UTC+3): 09:00 local is 06:00Z.
const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+03:00`)
const W1 = '2026-11-16'
const W7 = '2026-11-22'
const HOME = { lat: -1.28, lon: 36.82 }
const OFFICE = { lat: -1.35, lon: 36.9 }

const coding = (id: string, start: Date, end: Date): NewEvent => ({ source: 'wakatime', kind: 'coding', startAt: start, endAt: end, externalId: id, data: { project: 'dash' } })
const app = (id: string, start: Date, end: Date, platform: 'ios' | 'macos', bundleId: string): NewEvent => ({ source: 'screentime', kind: 'app', startAt: start, endAt: end, externalId: id, data: { platform, bundleId } })
const stay = (id: string, start: Date, end: Date, where: { lat: number; lon: number }, town = 'Nairobi'): NewEvent => ({ source: 'owntracks', kind: 'stay', startAt: start, endAt: end, externalId: id, data: { ...where, place: town, minutes: 0 } })
const point = (id: string, when: Date, where: { lat: number; lon: number }): NewEvent => ({ source: 'owntracks', kind: 'location', startAt: when, externalId: id, device: 'phone', data: { ...where, acc: 5 } })
const photo = (id: string, when: Date, data: Record<string, unknown> = {}): NewEvent => ({ source: 'immich', kind: 'photo', startAt: when, externalId: id, data: { assetId: id, lat: null, lon: null, ...data } })

test('a week has seven days even with no data', async () => {
  const db = await createTestDb()
  const v = await buildRange(db, W1, W7, at(W7, '12:00'))
  expect(v.from).toBe(W1)
  expect(v.to).toBe(W7)
  expect(v.days.map(d => d.date)).toEqual(['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'])
  for (const d of v.days) expect(d).toMatchObject({ minutes: {}, strips: {}, mainPlace: null, photoId: null, photoCount: 0, recordedMinutes: 0 })
  expect(v).toMatchObject({ totals: {}, previous: {}, places: [], people: [], photoIds: [] })
})

test('strips merge sessions closer than ten minutes', async () => {
  const db = await createTestDb()
  const d = '2026-11-18'
  await upsertEvents(db, [coding('a', at(d, '09:00'), at(d, '09:20')), coding('b', at(d, '09:25'), at(d, '09:40')), coding('c', at(d, '14:03'), at(d, '14:31'))])
  const day = (await buildRange(db, W1, W7, at(W7, '12:00'))).days.find(x => x.date === d)!
  expect(day.strips.coding).toEqual([[540, 580], [840, 880]])
  expect(day.strips.music).toBeUndefined()
  expect(day.minutes).toEqual({ coding: 63 })
})

test('events crossing midnight are clipped to each day, and totals add the days', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [coding('a', at('2026-11-17', '23:30'), at('2026-11-18', '00:45'))])
  const v = await buildRange(db, W1, W7, at(W7, '12:00'))
  expect(v.days[1].minutes.coding).toBe(30)
  expect(v.days[1].strips.coding).toEqual([[1410, 1440]])
  expect(v.days[2].minutes.coding).toBe(45)
  expect(v.days[2].strips.coding).toEqual([[0, 50]])
  expect(v.totals.coding).toBe(75)
  expect(v.days[1].recordedMinutes).toBe(30)
})

test('doom counts iPhone apps and matching websites, not Mac apps', async () => {
  const db = await createTestDb()
  const d = '2026-11-18'
  await upsertEvents(db, [
    app('i', at(d, '20:00'), at(d, '20:30'), 'ios', 'com.burbn.instagram'),
    app('i2', at(d, '21:00'), at(d, '21:10'), 'ios', 'com.example.notes'),
    app('m', at(d, '10:00'), at(d, '11:00'), 'macos', 'com.burbn.instagram'),
    { source: 'web', kind: 'visit', startAt: at(d, '12:00'), endAt: at(d, '12:20'), externalId: 'w', data: { domain: 'www.reddit.com' } },
    { source: 'web', kind: 'visit', startAt: at(d, '13:00'), endAt: at(d, '13:20'), externalId: 'w2', data: { domain: 'docs.example.com' } },
  ])
  const v = await buildRange(db, W1, W7, at(W7, '12:00'))
  const day = v.days[2]
  expect(day.minutes).toMatchObject({ doom: 50, iphone: 40, mac: 60, web: 40 })
  expect(day.strips.doom).toEqual([[720, 740], [1200, 1230]])
  expect(v.totals.doom).toBe(50)
})

test('previous covers the equal period before', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    coding('now', at('2026-11-18', '09:00'), at('2026-11-18', '10:00')),
    coding('before', at('2026-11-10', '09:00'), at('2026-11-10', '09:30')),
    coding('too-old', at('2026-11-08', '09:00'), at('2026-11-08', '12:00')),
    app('prev-doom', at('2026-11-12', '20:00'), at('2026-11-12', '20:15'), 'ios', 'com.burbn.instagram'),
  ])
  const v = await buildRange(db, W1, W7, at(W7, '12:00'))
  expect(v.totals).toEqual({ coding: 60 })
  expect(v.previous).toEqual({ coding: 30, iphone: 15, doom: 15 })
})

test('mainPlace skips home and places include it', async () => {
  const db = await createTestDb()
  await createPlace(db, { name: 'Home', ...HOME, isHome: true })
  await createPlace(db, { name: 'Office', ...OFFICE })
  const d = '2026-11-18'
  await upsertEvents(db, [
    stay('night', at('2026-11-17', '20:00'), at(d, '08:00'), HOME),
    stay('work', at(d, '09:00'), at(d, '11:00'), OFFICE),
    stay('home', at(d, '12:00'), at('2026-11-19', '07:00'), HOME),
    stay('town', at('2026-11-20', '10:00'), at('2026-11-20', '10:30'), { lat: -0.5, lon: 35 }, 'Nakuru'),
  ])
  const v = await buildRange(db, W1, W7, at(W7, '12:00'))
  expect(v.days.map(x => x.mainPlace)).toEqual([null, null, 'Office', null, 'Nakuru', null, null])
  expect(v.places.map(p => p.name)).toEqual(['Home', 'Office', 'Nakuru'])
  expect(v.places[0]).toMatchObject({ isHome: true, days: 3, lat: HOME.lat, lon: HOME.lon })
  expect(v.places[1]).toMatchObject({ minutes: 120, days: 1, isHome: false, lat: OFFICE.lat })
  expect(v.places[2]).toMatchObject({ minutes: 30, days: 1, isHome: false, lat: -0.5, lon: 35 })
})

test('away strip is the trail span of the day minus home stays', async () => {
  const db = await createTestDb()
  await createPlace(db, { name: 'Home', ...HOME, isHome: true })
  const d = '2026-11-18'
  await upsertEvents(db, [
    stay('home', at(d, '00:00'), at(d, '08:00'), HOME),
    stay('home2', at(d, '17:00'), at(d, '23:59'), HOME),
    point('p1', at(d, '07:00'), HOME),
    point('p2', at(d, '08:30'), OFFICE),
    point('p3', at(d, '17:30'), OFFICE),
  ])
  const v = await buildRange(db, W1, W7, at(W7, '12:00'))
  // Trail 07:00 to 17:30, home until 08:00 and from 17:00: away 08:00 to 17:00.
  expect(v.days[2].strips.away).toEqual([[480, 1020]])
  expect(v.days[3].strips.away).toBeUndefined()
  // Time at home is drawn too, so a day spent at home is not an empty row.
  expect(v.days[2].strips.home).toEqual([[0, 480], [1020, 1440]])
})

test('a photo day: favourite wins, otherwise the middle one; the town names a day with no stays', async () => {
  const db = await createTestDb()
  const fav = '2026-11-18'
  const plain = '2026-11-19'
  await upsertEvents(db, [
    photo('a1', at(fav, '09:00'), { city: 'Mombasa', personIds: ['p1'] }),
    photo('a2', at(fav, '10:00'), { city: 'Mombasa', isFavorite: true, personIds: ['p1', 'p2'] }),
    photo('a3', at(fav, '11:00'), { city: 'Kilifi' }),
    photo('b1', at(plain, '09:00')), photo('b2', at(plain, '10:00')), photo('b3', at(plain, '11:00')),
    { source: 'immich', kind: 'video', startAt: at(plain, '12:00'), externalId: 'b4', data: { assetId: 'b4' } },
  ])
  const v = await buildRange(db, W1, W7, at(W7, '12:00'))
  expect(v.days[2]).toMatchObject({ photoId: 'a2', photoCount: 3, mainPlace: 'Mombasa' })
  expect(v.days[3]).toMatchObject({ photoId: 'b3', photoCount: 4, mainPlace: null })
  expect(v.people).toEqual([{ id: 'p1', count: 2 }, { id: 'p2', count: 1 }])
})

test('photoIds are favourites first, then an even spread, at most eight', async () => {
  const db = await createTestDb()
  const events: NewEvent[] = []
  for (let i = 0; i < 20; i++) events.push(photo(`p${String(i).padStart(2, '0')}`, at('2026-11-18', `${String(i).padStart(2, '0')}:00`), i === 3 || i === 7 ? { isFavorite: true } : {}))
  await upsertEvents(db, events)
  const v = await buildRange(db, W1, W7, at(W7, '12:00'))
  expect(v.photoIds).toHaveLength(8)
  expect(v.photoIds.slice(0, 2)).toEqual(['p07', 'p03'])
  const rest = v.photoIds.slice(2)
  expect(rest).toEqual([...rest].sort())
  expect(new Set(v.photoIds).size).toBe(8)
  expect(rest[0] < 'p05').toBe(true)
  expect(rest[5] > 'p15').toBe(true)
})

test('ranges over 42 days are rejected', () => {
  const over = TimelineRangeQuery.safeParse({ from: '2026-10-01', to: '2026-11-12' })
  expect(over.success).toBe(false)
  expect(over.error?.issues[0].message).toBe('Range must be at most 42 days')
  expect(TimelineRangeQuery.safeParse({ from: '2026-10-01', to: '2026-11-11' }).success).toBe(true)
  expect(TimelineRangeQuery.safeParse({ from: '2026-11-02', to: '2026-11-01' }).success).toBe(false)
  expect(TimelineRangeQuery.safeParse({ from: '2026-11-01', to: 'nope' }).success).toBe(false)
})

test('calendar events are plans, not recorded time: an all-day event does not make a day 24 h', async () => {
  const db = await createTestDb()
  const d = '2026-11-18'
  await upsertEvents(db, [
    { source: 'calendar', kind: 'calendar', startAt: at(d, '00:00'), endAt: at('2026-11-19', '00:00'), externalId: 'cal1', data: { title: 'Holiday', allDay: true } },
    coding('a', at(d, '09:00'), at(d, '09:30')),
  ])
  const day = (await buildRange(db, W1, W7, at(W7, '12:00'))).days.find(x => x.date === d)!
  expect(day.minutes.calendar).toBe(1440)
  expect(day.recordedMinutes).toBe(30)
})

test('the range says which of its picked photos are videos, and how long each is', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    photo('a1', at('2026-11-18', '09:00')),
    { source: 'immich', kind: 'video', startAt: at('2026-11-18', '10:00'), externalId: 'v1', data: { assetId: 'v1', durationSec: 75 } },
  ])
  const v = await buildRange(db, W1, W7, at(W7, '12:00'))
  expect(v.photoIds.sort()).toEqual(['a1', 'v1'])
  expect(v.videos).toEqual({ v1: 75 })
})
