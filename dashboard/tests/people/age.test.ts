import { ageOf } from '../../server/people/age'

test('from a full birthday, in Nairobi time, the day before and on the birthday', () => {
  const birthday = { year: 1990, month: 3, day: 12 }
  // 11 Mar 23:30 in Nairobi is 20:30 UTC.
  expect(ageOf({ birthday }, new Date('2026-03-11T20:30:00Z'))).toEqual({ age: 35, approx: false })
  // 12 Mar 00:30 in Nairobi is still 11 Mar in UTC.
  expect(ageOf({ birthday }, new Date('2026-03-11T21:30:00Z'))).toEqual({ age: 36, approx: false })
})

test('birthday without a year and no typed age: null', () => {
  expect(ageOf({ birthday: { month: 3, day: 12 } }, new Date('2026-12-04T09:00:00Z'))).toBeNull()
  expect(ageOf({}, new Date('2026-12-04T09:00:00Z'))).toBeNull()
})

test('typed 34 on 2026-03-10T14:00+03:00 is 34 until 2027-03-10T14:00+03:00, then 35, approx', () => {
  const typed = { ageTyped: 34, ageTypedAt: new Date('2026-03-10T14:00:00+03:00') }
  expect(ageOf(typed, new Date('2026-03-10T14:00:00+03:00'))).toEqual({ age: 34, approx: true })
  expect(ageOf(typed, new Date('2027-03-10T13:59:59+03:00'))).toEqual({ age: 34, approx: true })
  expect(ageOf(typed, new Date('2027-03-10T14:00:00+03:00'))).toEqual({ age: 35, approx: true })
  expect(ageOf(typed, new Date('2030-03-10T14:00:00+03:00'))).toEqual({ age: 38, approx: true })
})

test('a typed age also counts with a birthday that has no year', () => {
  const typed = { birthday: { month: 3, day: 12 }, ageTyped: 34, ageTypedAt: new Date('2026-03-10T14:00:00+03:00') }
  expect(ageOf(typed, new Date('2026-12-04T09:00:00Z'))).toEqual({ age: 34, approx: true })
})

test('typed on 29 Feb 2028 goes up on 1 Mar 2029', () => {
  const typed = { ageTyped: 40, ageTypedAt: new Date('2028-02-29T10:00:00+03:00') }
  expect(ageOf(typed, new Date('2029-02-28T23:59:00+03:00'))).toEqual({ age: 40, approx: true })
  expect(ageOf(typed, new Date('2029-03-01T10:00:00+03:00'))).toEqual({ age: 41, approx: true })
  // In a leap year the anniversary is 29 Feb again.
  expect(ageOf(typed, new Date('2032-02-29T10:00:00+03:00'))).toEqual({ age: 44, approx: true })
  expect(ageOf(typed, new Date('2032-02-29T09:59:00+03:00'))).toEqual({ age: 43, approx: true })
})

test('a born-on-29-Feb birthday is reached on 1 Mar in other years', () => {
  const birthday = { year: 2000, month: 2, day: 29 }
  expect(ageOf({ birthday }, new Date('2026-02-28T12:00:00+03:00'))).toEqual({ age: 25, approx: false })
  expect(ageOf({ birthday }, new Date('2026-03-01T12:00:00+03:00'))).toEqual({ age: 26, approx: false })
})

test('a full birthday replaces a typed age', () => {
  expect(ageOf({ birthday: { year: 1990, month: 3, day: 12 }, ageTyped: 20, ageTypedAt: new Date('2026-01-01T00:00:00Z') }, new Date('2026-12-04T09:00:00Z')))
    .toEqual({ age: 36, approx: false })
})
