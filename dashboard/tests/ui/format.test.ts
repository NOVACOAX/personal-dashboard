import { delta, fmtClock, fmtMinutes } from '../../app/utils/format'
test('fmtMinutes', () => {
  expect(fmtMinutes(252)).toBe('4 h 12 m'); expect(fmtMinutes(48)).toBe('48 m'); expect(fmtMinutes(0)).toBe('0 m')
})
test('fmtMinutes rounds to whole minutes and keeps the h/m spacing at the edges', () => {
  expect(fmtMinutes(47.6)).toBe('48 m'); expect(fmtMinutes(60)).toBe('1 h 0 m'); expect(fmtMinutes(125.4)).toBe('2 h 5 m')
})
test('fmtClock reads Nairobi time', () => { expect(fmtClock('2026-11-18T06:05:00Z')).toBe('09:05') })
test('delta colours by the better direction', () => {
  expect(delta(252, 208, 'more')).toEqual({ text: '▲ 21%', cls: 'up' })
  expect(delta(48, 60, 'less')).toEqual({ text: '▼ 20%', cls: 'up' })
  expect(delta(70, 62, 'less')).toEqual({ text: '▲ 13%', cls: 'down' })
  expect(delta(10, 0, 'more')).toEqual({ text: '–', cls: 'flat' })
  expect(delta(167, 155, 'neutral').cls).toBe('flat')
})
test('delta edge cases: no change, neutral keeps the arrow', () => {
  expect(delta(100, 100, 'more')).toEqual({ text: '0%', cls: 'flat' })
  expect(delta(1004, 1000, 'more')).toEqual({ text: '0%', cls: 'flat' })
  expect(delta(167, 155, 'neutral')).toEqual({ text: '▲ 8%', cls: 'flat' })
  expect(delta(40, 60, 'more')).toEqual({ text: '▼ 33%', cls: 'down' })
})
