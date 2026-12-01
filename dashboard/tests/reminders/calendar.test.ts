import type { Db } from '../../server/db/client'
import { type EventRow, listEvents, upsertEvents } from '../../server/events/store'
import { qualifies, quietKey, quietKeys } from '../../server/reminders/calendar'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

const ev = (id: string, data: Record<string, unknown>, start = '2026-12-01T07:00:00Z') => ({
  source: 'calendar', kind: 'calendar', startAt: new Date(start), endAt: new Date(new Date(start).getTime() + 3600_000), externalId: `cal1:${id}`,
  data: { calendar: 'Mine', title: id, location: null, status: 'confirmed', allDay: false, attendees: 0, own: true, response: 'accepted', seriesId: null, ...data },
})
const row = (data: Record<string, unknown>) => ({ ...ev('x', data), id: 1, utcOffsetMin: null, device: null, provisional: false, createdAt: new Date(), updatedAt: new Date() }) as EventRow
const quiet = (body: unknown) => callRoute<{ ok: true }>('../../server/api/calendar/quiet.put.ts', { params: {}, body })

beforeEach(async () => {
  db = await createTestDb()
})

test('qualifies: timed, own and accepted', () => {
  expect(qualifies(row({}))).toBe(true)
})

test('qualifies rejects all-day, shared, tentative, needsAction', () => {
  expect(qualifies(row({ allDay: true }))).toBe(false)
  expect(qualifies(row({ own: false }))).toBe(false)
  expect(qualifies(row({ response: 'tentative' }))).toBe(false)
  expect(qualifies(row({ response: 'needsAction' }))).toBe(false)
  expect(qualifies(row({ response: null }))).toBe(false)
  expect(qualifies(row({ status: 'cancelled' }))).toBe(false)
  expect(qualifies({ ...row({}), source: 'wakatime' })).toBe(false)
})

test('quietKey: event and series keys', () => {
  expect(quietKey(row({ seriesId: 's1' }))).toEqual({ event: 'event:cal1:x', series: 'series:cal1:s1' })
  expect(quietKey(row({}))).toEqual({ event: 'event:cal1:x', series: null })
})

test('series quiet covers another occurrence', async () => {
  await upsertEvents(db, [ev('a_1', { seriesId: 'S' }), ev('a_2', { seriesId: 'S' }, '2026-12-02T07:00:00Z')])
  expect(await quiet({ externalId: 'cal1:a_1', scope: 'series', quiet: true })).toEqual({ ok: true })
  const keys = await quietKeys(db)
  expect(keys.has('series:cal1:S')).toBe(true)
  const other = (await listEvents(db, { from: new Date('2026-12-02T00:00:00Z'), to: new Date('2026-12-03T00:00:00Z') }))[0]!
  expect(keys.has(quietKey(other).series!)).toBe(true)
})

test('event quiet covers only that event', async () => {
  await upsertEvents(db, [ev('b', {})])
  await quiet({ externalId: 'cal1:b', scope: 'event', quiet: true })
  expect([...await quietKeys(db)]).toEqual(['event:cal1:b'])
})

test('quiet false removes the mark', async () => {
  await upsertEvents(db, [ev('a_1', { seriesId: 'S' })])
  await quiet({ externalId: 'cal1:a_1', scope: 'series', quiet: true })
  await quiet({ externalId: 'cal1:a_1', scope: 'series', quiet: false })
  expect((await quietKeys(db)).size).toBe(0)
})

test('quiet route: 404 for an unknown event, 400 for series without a series id', async () => {
  await upsertEvents(db, [ev('c', {})])
  expect(await statusOf(quiet({ externalId: 'cal1:nope', scope: 'event', quiet: true }))).toBe(404)
  expect(await statusOf(quiet({ externalId: 'cal1:c', scope: 'series', quiet: true }))).toBe(400)
})

test('quiet GET: an event row\'s quiet state, 404 for a non-calendar event', async () => {
  await upsertEvents(db, [ev('a_1', { seriesId: 'S' }), { source: 'wakatime', kind: 'coding', startAt: new Date(), externalId: 'w', data: {} }])
  const rows = await listEvents(db, { from: new Date('2026-01-01Z'), to: new Date('2027-01-01Z') })
  const cal = rows.find(r => r.source === 'calendar')!
  const get = (id: number) => callRoute<Record<string, unknown>>('../../server/api/calendar/quiet.get.ts', { params: {}, query: { id: String(id) } })
  expect(await get(cal.id)).toEqual({ externalId: 'cal1:a_1', seriesId: 'S', counts: true, quiet: false, quietScope: null })
  await quiet({ externalId: 'cal1:a_1', scope: 'series', quiet: true })
  expect(await get(cal.id)).toMatchObject({ quiet: true, quietScope: 'series' })
  expect(await statusOf(get(rows.find(r => r.source === 'wakatime')!.id))).toBe(404)
})

test('a timed multi-day event does not count (spec §5.8)', () => {
  const trip = { ...row({}), startAt: new Date('2026-12-05T04:00:00Z'), endAt: new Date('2026-12-07T15:00:00Z') }
  expect(qualifies(trip)).toBe(false)
  const lateDinner = { ...row({}), startAt: new Date('2026-12-05T18:00:00Z'), endAt: new Date('2026-12-05T22:30:00Z') }
  expect(qualifies(lateDinner)).toBe(true)
})
