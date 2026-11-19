import { countDelta, fmtMinSec, pageRangeDates, pageRangeOf, pointsDelta, rankMove } from '../../app/utils/pageRange'

test('ranges default to 30 days and end today', () => {
  expect(pageRangeOf(undefined)).toBe('30d')
  expect(pageRangeOf('all')).toBe('30d')
  expect(pageRangeDates('30d', '2026-11-19')).toEqual({ from: '2026-10-21', to: '2026-11-19', days: 30 })
  expect(pageRangeDates('today', '2026-11-19')).toEqual({ from: '2026-11-19', to: '2026-11-19', days: 1 })
  expect(pageRangeDates('year', '2026-11-19')).toMatchObject({ from: '2026-01-01', days: 323 })
})

test('rank movement, points and counts', () => {
  expect(rankMove(1, 3)).toEqual({ text: '▲ 2', cls: 'up' })
  expect(rankMove(3, 1)).toEqual({ text: '▼ 2', cls: 'down' })
  expect(rankMove(2, null)).toEqual({ text: 'new', cls: 'up' })
  expect(rankMove(2, 2)).toEqual({ text: '–', cls: 'flat' })
  expect(pointsDelta(14, 17, 'less')).toEqual({ text: '▼ 3 pts', cls: 'up' })
  expect(countDelta(1412, 1406, 'more')).toEqual({ text: '▲ 6', cls: 'up' })
  expect(fmtMinSec(3.85)).toBe('3:51')
})
