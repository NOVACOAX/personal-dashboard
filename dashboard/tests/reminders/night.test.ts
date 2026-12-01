import { DEFAULT_REMINDER_SETTINGS, type ReminderSettings } from '../../server/reminders/settings'
import { inQuietHours, nightAt, nightPlan } from '../../server/reminders/night'

// Mon 2026-11-30, Tue 2026-12-01, Thu 2026-12-03, Fri 2026-12-04 (Nairobi, UTC+3).
const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+03:00`)
const MON = '2026-11-30'
const TUE = '2026-12-01'
const s = DEFAULT_REMINDER_SETTINGS
const withNights = (over: Partial<ReminderSettings['nights']>): ReminderSettings => ({ ...s, nights: { ...s.nights, ...over } })

test("defaults: Monday's night is Tue 00:00–09:00, stop work Mon 23:00, wind-down Mon 23:30, after-bed Tue 00:30", () => {
  const p = nightPlan(s, MON, null)
  expect(p).toEqual({
    evening: MON, bed: at(TUE, '00:00'), wake: at(TUE, '09:00'), stopWork: at(MON, '23:00'),
    windDown: at(MON, '23:30'), afterBed: at(TUE, '00:30'), early: null,
  })
})

test('(RF 2) nightAt at Tue 00:10 is Monday\'s night and in quiet hours', () => {
  const plans = [nightPlan(s, MON, null), nightPlan(s, TUE, null)]
  const n = nightAt(plans, at(TUE, '00:10'))
  expect(n.evening).toBe(MON)
  expect(inQuietHours(n, at(TUE, '00:10'))).toBe(true)
  expect(n.windDown).toEqual(at(MON, '23:30'))
  expect(nightPlan(s, TUE, null).windDown).toEqual(at(TUE, '23:30'))
})

test('(RF 2) nightAt at Tue 12:00 is Tuesday\'s night and not quiet', () => {
  const plans = [nightPlan(s, MON, null), nightPlan(s, TUE, null)]
  const n = nightAt(plans, at(TUE, '12:00'))
  expect(n.evening).toBe(TUE)
  expect(inQuietHours(n, at(TUE, '12:00'))).toBe(false)
  expect(inQuietHours(n, at(TUE, '23:59'))).toBe(false)
  expect(inQuietHours(n, at('2026-12-02', '08:59'))).toBe(true)
  expect(inQuietHours(n, at('2026-12-02', '09:00'))).toBe(false)
})

test('bed 23:30 is on the evening\'s date', () => {
  const p = nightPlan(withNights({ 1: { bed: '23:30', wake: '07:30', stopWork: '22:00' } }), MON, null)
  expect(p.bed).toEqual(at(MON, '23:30'))
  expect(p.wake).toEqual(at(TUE, '07:30'))
  expect(p.stopWork).toEqual(at(MON, '22:00'))
})

test('per-weekday: Friday bed 01:00 differs from Thursday\'s', () => {
  const st = withNights({ 5: { bed: '01:00', wake: '10:00', stopWork: '23:30' } })
  expect(nightPlan(st, '2026-12-03', null).bed).toEqual(at('2026-12-04', '00:00'))
  expect(nightPlan(st, '2026-12-04', null).bed).toEqual(at('2026-12-05', '01:00'))
  expect(nightPlan(st, '2026-12-04', null).wake).toEqual(at('2026-12-05', '10:00'))
})

test('08:00 Dentist moves bed to 23:00, wake to 07:00, stop work to 22:00, and early names it', () => {
  const ev = { start: at(TUE, '08:00'), title: 'Dentist' }
  const p = nightPlan(s, MON, ev)
  expect(p).toEqual({
    evening: MON, bed: at(MON, '23:00'), wake: at(TUE, '07:00'), stopWork: at(MON, '22:00'),
    windDown: at(MON, '22:30'), afterBed: at(MON, '23:30'), early: ev,
  })
})

test('10:00 event changes nothing', () => {
  expect(nightPlan(s, MON, { start: at(TUE, '10:00'), title: 'Late' })).toEqual(nightPlan(s, MON, null))
})

test('the lead never makes wake later than normal', () => {
  const late = nightPlan(s, MON, { start: at(TUE, '09:30'), title: 'Gym' })
  expect(late.wake).toEqual(at(TUE, '08:30'))
  expect(late.bed).toEqual(at(TUE, '00:00')) // a late event never moves bed later
  const close = nightPlan(s, MON, { start: at(TUE, '08:59'), title: 'Call' })
  expect(close.wake).toEqual(at(TUE, '07:59'))
  expect(close.bed).toEqual(at(MON, '23:59'))
  expect(nightPlan({ ...s, earlyStartLeadMin: 0 }, MON, { start: at(TUE, '08:00'), title: 'x' }).wake).toEqual(at(TUE, '08:00'))
})
