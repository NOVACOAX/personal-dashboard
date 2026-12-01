import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestDb } from '../helpers/db'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { startOfLocalDay } from '../../server/lib/dates'
import { buildUpcoming } from '../../server/insights/upcoming'
import type { UpcomingView } from '../../shared/types/upcoming'

// Tests run in Africa/Nairobi (UTC+3).
const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+03:00`)
const D = '2026-12-02'
const EMPTY = 'tests/fixtures/opengym/empty'
const PLAN = 'tests/fixtures/opengym/plan'

const cal = (id: string, startAt: Date, endAt: Date | null, data: Record<string, unknown>): NewEvent =>
  ({ source: 'calendar', kind: 'calendar', startAt, endAt, externalId: id, data })
const titles = (v: UpcomingView, date: string) => v.days.find(d => d.date === date)!.events.map(e => e.title)

test('seven days after the date, empty', async () => {
  const v = await buildUpcoming(await createTestDb(), D, EMPTY)
  expect(v).toMatchObject({ from: '2026-12-03', to: '2026-12-09', perWeek: null })
  expect(v.days.map(d => d.date)).toEqual(['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09'])
  expect(v.days.every(d => d.events.length === 0 && d.workout === null)).toBe(true)
})

test('timed events land on their start day, sorted, with place; window edges', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    cal('dentist', at('2026-12-03', '09:30'), at('2026-12-03', '10:30'), { title: 'Dentist', location: 'Clinic', allDay: false }),
    cal('early', at('2026-12-03', '08:00'), at('2026-12-03', '08:30'), { title: 'Early', allDay: false }),
    cal('late', at('2026-12-09', '23:30'), at('2026-12-10', '00:30'), { title: 'Late', allDay: false }),
    cal('midnight', at('2026-12-10', '00:00'), at('2026-12-10', '01:00'), { title: 'Midnight', allDay: false }),
    cal('tonight', at('2026-12-02', '22:00'), at('2026-12-03', '02:00'), { title: 'Tonight', allDay: false }),
    cal('cross', at('2026-12-05', '23:00'), at('2026-12-06', '01:00'), { title: 'Cross', allDay: false }),
    { source: 'wakatime', kind: 'coding', startAt: at('2026-12-04', '10:00'), endAt: at('2026-12-04', '11:00'), externalId: 'w', data: { project: 'x' } },
  ])
  const v = await buildUpcoming(db, D, EMPTY)
  expect(titles(v, '2026-12-03')).toEqual(['Early', 'Dentist'])
  expect(v.days[0]!.events[1]).toEqual({ start: at('2026-12-03', '09:30').toISOString(), end: at('2026-12-03', '10:30').toISOString(), allDay: false, title: 'Dentist', location: 'Clinic' })
  expect(titles(v, '2026-12-04')).toEqual([])
  expect(titles(v, '2026-12-05')).toEqual(['Cross'])
  expect(titles(v, '2026-12-06')).toEqual([])
  expect(titles(v, '2026-12-09')).toEqual(['Late'])
  expect(v.days.flatMap(d => d.events).map(e => e.title)).not.toContain('Midnight')
  expect(v.days.flatMap(d => d.events).map(e => e.title)).not.toContain('Tonight')
})

test('an all-day event shows on every day it covers, before timed ones', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    cal('trip', startOfLocalDay('2026-12-03'), startOfLocalDay('2026-12-05'), { title: 'Trip', allDay: true }),
    cal('early', at('2026-12-03', '08:00'), at('2026-12-03', '08:30'), { title: 'Early', allDay: false }),
    cal('past', startOfLocalDay('2026-12-02'), startOfLocalDay('2026-12-03'), { title: 'Today only', allDay: true }),
  ])
  const v = await buildUpcoming(db, D, EMPTY)
  expect(titles(v, '2026-12-03')).toEqual(['Trip', 'Early'])
  expect(titles(v, '2026-12-04')).toEqual(['Trip'])
  expect(titles(v, '2026-12-05')).toEqual([])
  expect(v.days[0]!.events[0]).toMatchObject({ allDay: true, end: null, location: null })
})

test('untitled events read as (no title)', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [cal('blank', at('2026-12-04', '12:00'), null, { title: '  ', allDay: false })])
  const v = await buildUpcoming(db, D, EMPTY)
  expect(v.days[1]!.events).toEqual([{ start: at('2026-12-04', '12:00').toISOString(), end: null, allDay: false, title: '(no title)', location: null }])
})

test('planned workouts by weekday with routine names', async () => {
  // Fixture plan: Mon Push, Wed Pull, Sun Push + Pull. 2026-12-03 is a Thursday.
  const v = await buildUpcoming(await createTestDb(), D, PLAN)
  expect(v.days.map(d => d.workout)).toEqual([null, null, null, { names: ['Push', 'Pull'] }, { names: ['Push'] }, null, { names: ['Pull'] }])
  expect(v.perWeek).toBeNull()
})

test('a rotation plan gives N a week and no per-day workouts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'og-rot-'))
  await writeFile(join(dir, 'state-x.json'), JSON.stringify({ routines: [{ id: 'a' }, { id: 'b' }], week: {}, rotation: { sequence: ['a', 'rest', 'b', 'rest'] } }))
  const v = await buildUpcoming(await createTestDb(), D, dir)
  expect(v.perWeek).toBe(4)
  expect(v.days.every(d => d.workout === null)).toBe(true)
})

test('a timed event of a day or more shows as all-day on every day it covers, even one already running', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    cal('conf', at('2026-12-01', '14:00'), at('2026-12-05', '11:00'), { title: 'Conference', allDay: false }),
    cal('trip', at('2026-12-07', '14:00'), at('2026-12-10', '11:00'), { title: 'Trip', allDay: false, location: 'Coast' }),
    cal('early', at('2026-12-03', '08:00'), at('2026-12-03', '08:30'), { title: 'Early', allDay: false }),
  ])
  const v = await buildUpcoming(db, D, EMPTY)
  expect(titles(v, '2026-12-03')).toEqual(['Conference', 'Early'])
  expect(titles(v, '2026-12-04')).toEqual(['Conference'])
  expect(titles(v, '2026-12-05')).toEqual(['Conference'])
  expect(titles(v, '2026-12-06')).toEqual([])
  expect(titles(v, '2026-12-07')).toEqual(['Trip'])
  expect(titles(v, '2026-12-09')).toEqual(['Trip'])
  expect(v.days[0]!.events[0]).toMatchObject({ allDay: true, end: null })
  expect(v.days[4]!.events[0]).toMatchObject({ allDay: true, end: null, location: 'Coast' })
})
