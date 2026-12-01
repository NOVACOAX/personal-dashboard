import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { UPCOMING_LIMIT, upcomingDayLabel, upcomingRows } from '../../app/utils/upcoming'
import type { UpcomingDay, UpcomingEvent } from '../../shared/types/upcoming'

const iso = (hm: string) => new Date(`2026-12-03T${hm}:00+03:00`).toISOString()
const ev = (hm: string, title: string, extra: Partial<UpcomingEvent> = {}): UpcomingEvent =>
  ({ start: iso(hm), end: null, allDay: false, title, location: null, ...extra })
const day5: UpcomingDay = { date: '2026-12-03', workout: null, events: ['08:00', '09:00', '10:00', '11:00', '12:00'].map((t, i) => ev(t, `E${i}`)) }

test('five events collapse to three with two hidden; expanded shows all', () => {
  expect(UPCOMING_LIMIT).toBe(3)
  const closed = upcomingRows(day5, false)
  expect(closed.lines.map(l => l.title)).toEqual(['E0', 'E1', 'E2'])
  expect(closed.hidden).toBe(2)
  const open = upcomingRows(day5, true)
  expect(open.lines).toHaveLength(5)
  expect(open.hidden).toBe(0)
})

test('three events or fewer hide nothing', () => {
  expect(upcomingRows({ ...day5, events: day5.events.slice(0, 3) }, false).hidden).toBe(0)
})

test('the workout comes first and does not count against the limit', () => {
  const r = upcomingRows({ ...day5, workout: { names: ['Push', 'Pull'] } }, false)
  expect(r.lines[0]).toEqual({ kind: 'workout', when: '', title: 'Push + Pull', sub: '' })
  expect(r.lines).toHaveLength(4)
  expect(r.hidden).toBe(2)
  expect(upcomingRows({ ...day5, events: [], workout: { names: [] } }, false).lines).toEqual([{ kind: 'workout', when: '', title: 'Workout', sub: '' }])
})

test('when and sub: all day, duration, place', () => {
  const r = upcomingRows({ date: '2026-12-03', workout: null, events: [
    ev('00:00', 'Trip', { allDay: true }),
    ev('09:30', 'Call', { end: iso('10:30') }),
    ev('14:00', 'Dentist', { end: iso('15:00'), location: 'Clinic' }),
    ev('18:00', 'Open-ended'),
  ] }, true)
  expect(r.lines).toEqual([
    { kind: 'event', when: 'All day', title: 'Trip', sub: '' },
    { kind: 'event', when: '09:30', title: 'Call', sub: '1 h 0 m' },
    { kind: 'event', when: '14:00', title: 'Dentist', sub: 'Clinic' },
    { kind: 'event', when: '18:00', title: 'Open-ended', sub: '' },
  ])
})

test('upcomingDayLabel', () => {
  expect(upcomingDayLabel('2026-12-03')).toEqual({ weekday: 'Thu', day: 3 })
  expect(upcomingDayLabel('2026-12-07')).toEqual({ weekday: 'Mon', day: 7 })
})

test('Coming up does not link to a future Today page (its tiles compare an empty day with the averages)', () => {
  const src = readFileSync(resolve(__dirname, '../../app/components/today/UpcomingCard.vue'), 'utf8')
  expect(src).not.toMatch(/<NuxtLink/)
})
