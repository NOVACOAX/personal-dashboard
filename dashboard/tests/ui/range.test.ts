import { clampRange, rangeDates, rangeFromQuery, rangeLabel, rangeToQuery, sameRange } from '../../app/utils/range'

const today = '2026-11-20'
const fallback = { preset: '30d' } as const

describe('rangeFromQuery', () => {
  test('a preset in ?range', () => {
    expect(rangeFromQuery({ range: '7d' }, fallback, today)).toEqual({ preset: '7d' })
    expect(rangeFromQuery({ range: 'year' }, fallback, today)).toEqual({ preset: 'year' })
  })

  test('junk or nothing is the fallback', () => {
    expect(rangeFromQuery({ range: 'nonsense' }, fallback, today)).toEqual(fallback)
    expect(rangeFromQuery({}, { preset: '7d' }, today)).toEqual({ preset: '7d' })
    expect(rangeFromQuery({ from: '2026-13-40', to: '2026-11-01' }, fallback, today)).toEqual(fallback)
    expect(rangeFromQuery({ from: ['2026-11-01'], to: '2026-11-02' }, fallback, today)).toEqual(fallback)
  })

  test('?from&to wins over ?range', () => {
    expect(rangeFromQuery({ range: '7d', from: '2026-11-03', to: '2026-11-19' }, fallback, today)).toEqual({ from: '2026-11-03', to: '2026-11-19' })
  })

  test('only one of from/to falls back to ?range', () => {
    expect(rangeFromQuery({ range: '7d', from: '2026-11-03' }, fallback, today)).toEqual({ preset: '7d' })
  })

  test('swapped dates are put in order', () => {
    expect(rangeFromQuery({ from: '2026-11-19', to: '2026-11-03' }, fallback, today)).toEqual({ from: '2026-11-03', to: '2026-11-19' })
  })

  test('a range ending after today ends today', () => {
    expect(rangeFromQuery({ from: '2026-11-15', to: '2026-12-25' }, fallback, today)).toEqual({ from: '2026-11-15', to: today })
  })

  test('a range wholly in the future is today', () => {
    expect(rangeFromQuery({ from: '2027-01-01', to: '2027-01-05' }, fallback, today)).toEqual({ from: today, to: today })
  })

  test('more than 400 days keeps the end and moves the start', () => {
    expect(rangeFromQuery({ from: '2024-01-01', to: '2026-11-20' }, fallback, today)).toEqual({ from: '2025-10-17', to: '2026-11-20' })
    expect(rangeDates(rangeFromQuery({ from: '2020-01-01', to: '2026-11-20' }, fallback, today), today).days).toBe(400)
  })
})

describe('rangeToQuery', () => {
  test('presets go in ?range; the default is left out', () => {
    expect(rangeToQuery({ preset: '7d' })).toEqual({ range: '7d' })
    expect(rangeToQuery({ preset: '30d' })).toEqual({})
  })

  test('a page with another default leaves out that one instead', () => {
    expect(rangeToQuery({ preset: '7d' }, { preset: '7d' })).toEqual({})
    expect(rangeToQuery({ preset: '30d' }, { preset: '7d' })).toEqual({ range: '30d' })
  })

  test('a custom range goes in ?from&to', () => {
    expect(rangeToQuery({ from: '2026-11-03', to: '2026-11-19' })).toEqual({ from: '2026-11-03', to: '2026-11-19' })
  })

  test('round trip', () => {
    for (const r of [{ preset: 'today' }, { preset: 'year' }, { from: '2026-10-28', to: '2026-11-03' }] as const) {
      expect(rangeFromQuery(rangeToQuery(r), fallback, today)).toEqual(r)
    }
  })
})

describe('rangeDates', () => {
  test('presets', () => {
    expect(rangeDates({ preset: 'today' }, today)).toEqual({ from: today, to: today, days: 1 })
    expect(rangeDates({ preset: '7d' }, today)).toEqual({ from: '2026-11-14', to: today, days: 7 })
    expect(rangeDates({ preset: '30d' }, today)).toEqual({ from: '2026-10-22', to: today, days: 30 })
    expect(rangeDates({ preset: 'year' }, today)).toEqual({ from: '2026-01-01', to: today, days: 324 })
  })

  test('a custom range counts both ends', () => {
    expect(rangeDates({ from: '2026-10-28', to: '2026-11-03' }, today)).toEqual({ from: '2026-10-28', to: '2026-11-03', days: 7 })
    expect(rangeDates({ from: '2026-11-19', to: '2026-11-19' }, today).days).toBe(1)
  })
})

describe('rangeLabel', () => {
  test('presets use their label', () => {
    expect(rangeLabel({ preset: 'today' }, today)).toBe('Today')
    expect(rangeLabel({ preset: '7d' }, today)).toBe('7 days')
    expect(rangeLabel({ preset: 'year' }, today)).toBe('This year')
  })

  test('within a month', () => { expect(rangeLabel({ from: '2026-11-03', to: '2026-11-19' }, today)).toBe('3 – 19 Nov 2026') })
  test('across months', () => { expect(rangeLabel({ from: '2026-10-28', to: '2026-11-03' }, today)).toBe('28 Oct – 3 Nov 2026') })
  test('across years', () => { expect(rangeLabel({ from: '2025-12-28', to: '2026-01-03' }, today)).toBe('28 Dec 2025 – 3 Jan 2026') })
  test('one day', () => { expect(rangeLabel({ from: '2026-11-19', to: '2026-11-19' }, today)).toBe('19 Nov 2026') })
})

describe('clampRange (the calendar’s Apply)', () => {
  test('one day, either order, future end, too long', () => {
    expect(clampRange('2026-11-10', '2026-11-10', today)).toEqual({ from: '2026-11-10', to: '2026-11-10' })
    expect(clampRange('2026-11-10', '2026-11-01', today)).toEqual({ from: '2026-11-01', to: '2026-11-10' })
    expect(clampRange('2026-11-15', '2026-12-25', today)).toEqual({ from: '2026-11-15', to: today })
    expect(clampRange('2024-01-01', '2026-11-19', today)).toEqual({ from: '2025-10-16', to: '2026-11-19' })
  })
})

describe('sameRange', () => {
  test('presets by name, custom ranges by dates, never across kinds', () => {
    expect(sameRange({ preset: '7d' }, { preset: '7d' })).toBe(true)
    expect(sameRange({ preset: '7d' }, { preset: '30d' })).toBe(false)
    expect(sameRange({ from: '2026-11-01', to: '2026-11-02' }, { from: '2026-11-01', to: '2026-11-02' })).toBe(true)
    expect(sameRange({ from: '2026-11-01', to: '2026-11-02' }, { from: '2026-11-01', to: '2026-11-03' })).toBe(false)
    expect(sameRange({ preset: 'today' }, { from: today, to: today })).toBe(false)
  })
})
