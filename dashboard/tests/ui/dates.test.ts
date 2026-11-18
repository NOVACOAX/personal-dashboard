import { dayBounds, fmtDayMonth, fmtLongDate, fmtMonthYear, fmtShortDate, isDateString, localDateOf, shiftDate, todayLocal } from '../../app/utils/dates'

test('todayLocal reads the Nairobi calendar, whatever the browser zone is', () => {
  expect(todayLocal(new Date('2026-11-18T20:59:00Z'))).toBe('2026-11-18')
  expect(todayLocal(new Date('2026-11-18T21:00:00Z'))).toBe('2026-11-19')
})

test('shiftDate moves whole days across month and year ends', () => {
  expect(shiftDate('2026-11-18', -1)).toBe('2026-11-17')
  expect(shiftDate('2026-11-30', 1)).toBe('2026-12-01')
  expect(shiftDate('2026-01-01', -1)).toBe('2025-12-31')
})

test('dayBounds are Nairobi midnights as ISO instants', () => {
  expect(dayBounds('2026-11-18')).toEqual({ from: '2026-11-17T21:00:00.000Z', to: '2026-11-18T21:00:00.000Z' })
})

test('isDateString accepts real dates only', () => {
  expect(isDateString('2026-11-18')).toBe(true)
  expect(isDateString('2026-02-30')).toBe(false)
  expect(isDateString('18-11-2026')).toBe(false)
  expect(isDateString(undefined)).toBe(false)
})

test('date labels', () => {
  expect(fmtLongDate('2026-11-18')).toBe('Wednesday, 18 November')
  expect(fmtShortDate('2026-11-18')).toBe('Wed 18 Nov')
})

test('localDateOf gives the Nairobi date of an instant', () => {
  expect(localDateOf('2026-11-17T21:30:00Z')).toBe('2026-11-18')
})

test('month and day-month names', () => {
  expect(fmtMonthYear('2026-11-18')).toBe('November 2026')
  expect(fmtDayMonth('2026-11-09')).toBe('9 November')
})
