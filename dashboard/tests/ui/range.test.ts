import { clampRange, initialRange, loadSavedRanges, rangeDates, rangeFromQuery, rangeKey, rangeLabel, rangePhrase, landingQuery, sameRange, withKey, withRange } from '../../app/utils/range'
import { isRangeFor } from '../../shared/ranges'

const today = '2026-11-21'

describe('rangeFromQuery', () => {
  test('a preset the page offers', () => {
    expect(rangeFromQuery({ range: '7d' }, 'music', today)).toEqual({ preset: '7d' })
    expect(rangeFromQuery({ range: 'year' }, 'music', today)).toEqual({ preset: 'year' })
    expect(rangeFromQuery({ range: 'all' }, 'places', today)).toEqual({ preset: 'all' })
    expect(rangeFromQuery({ range: '180d' }, 'codingInsights', today)).toEqual({ preset: '180d' })
  })

  test('a preset the page does not offer, junk or nothing is no range (null)', () => {
    expect(rangeFromQuery({ range: 'all' }, 'music', today)).toBeNull()
    expect(rangeFromQuery({}, 'music', today)).toBeNull()
    expect(rangeFromQuery({ range: 'nonsense' }, 'music', today)).toBeNull()
    expect(rangeFromQuery({ from: '2026-13-40', to: '2026-11-01' }, 'music', today)).toBeNull()
    expect(rangeFromQuery({ from: ['2026-11-01'], to: '2026-11-02' }, 'music', today)).toBeNull()
  })

  test("Insights' old ?range=year link reads as 12 months", () => {
    expect(rangeFromQuery({ range: 'year' }, 'codingInsights', today)).toEqual({ preset: '365d' })
  })

  test('?from&to wins over ?range', () => {
    expect(rangeFromQuery({ from: '2026-11-03', to: '2026-11-19', range: '7d' }, 'music', today)).toEqual({ from: '2026-11-03', to: '2026-11-19' })
  })

  test('only one of from/to falls back to ?range', () => {
    expect(rangeFromQuery({ range: '7d', from: '2026-11-03' }, 'music', today)).toEqual({ preset: '7d' })
  })

  test('swapped dates are put in order', () => {
    expect(rangeFromQuery({ from: '2026-11-19', to: '2026-11-03' }, 'music', today)).toEqual({ from: '2026-11-03', to: '2026-11-19' })
  })

  test('a range ending after today ends today; wholly in the future is today', () => {
    expect(rangeFromQuery({ from: '2026-11-15', to: '2026-12-25' }, 'music', today)).toEqual({ from: '2026-11-15', to: today })
    expect(rangeFromQuery({ from: '2027-01-01', to: '2027-01-05' }, 'music', today)).toEqual({ from: today, to: today })
  })

  test('more than 400 days keeps the end and moves the start', () => {
    expect(rangeFromQuery({ from: '2024-01-01', to: '2026-11-21' }, 'music', today)).toEqual({ from: '2025-10-18', to: '2026-11-21' })
  })
})

describe('withRange', () => {
  test("keeps the page's other choices and replaces the range", () => {
    expect(withRange({ source: 'spotify', range: '7d' }, { from: '2026-11-03', to: '2026-11-19' })).toEqual({ source: 'spotify', from: '2026-11-03', to: '2026-11-19' })
  })

  test('custom → preset drops from/to', () => {
    expect(withRange({ from: 'a', to: 'b', device: 'mac' }, { preset: '7d' })).toEqual({ device: 'mac', range: '7d' })
  })

  test("the page's default is written too, so Back to it never lands on a bare address", () => {
    expect(withRange({ from: 'a', to: 'b', device: 'mac' }, { preset: '30d' })).toEqual({ device: 'mac', range: '30d' })
    expect(withRange({ range: '30d' }, { preset: '7d' })).toEqual({ range: '7d' })
  })

  test('round trip', () => {
    for (const r of [{ preset: 'today' }, { preset: 'year' }, { preset: '30d' }, { from: '2026-10-28', to: '2026-11-03' }] as const) {
      expect(rangeFromQuery(withRange({}, r), 'music', today)).toEqual(r)
    }
  })
})

describe('landingQuery (what a page writes into its address on landing)', () => {
  test('an address that already has a range is left alone', () => {
    expect(landingQuery({ range: '7d' }, { music: { preset: 'year' } }, 'music', today)).toBeNull()
    expect(landingQuery({ from: '2026-11-03', to: '2026-11-19' }, {}, 'music', today)).toBeNull()
  })

  test('a bare address gets the saved range', () => {
    expect(landingQuery({ source: 'spotify' }, { music: { preset: 'year' } }, 'music', today)).toEqual({ source: 'spotify', range: 'year' })
  })

  test('a bare address with nothing saved gets the default, written out', () => {
    expect(landingQuery({}, {}, 'music', today)).toEqual({ range: '30d' })
    expect(landingQuery({}, { places: { preset: '7d' } }, 'places', today)).toEqual({ range: '7d' })
  })

  test('a preset the page does not offer counts as no range', () => {
    expect(landingQuery({ range: 'all' }, {}, 'music', today)).toEqual({ range: '30d' })
  })
})

describe('rangeDates', () => {
  test('presets', () => {
    expect(rangeDates({ preset: 'today' }, today)).toEqual({ from: today, to: today, days: 1 })
    expect(rangeDates({ preset: '7d' }, today)).toEqual({ from: '2026-11-15', to: today, days: 7 })
    expect(rangeDates({ preset: '30d' }, today)).toEqual({ from: '2026-10-23', to: today, days: 30 })
    expect(rangeDates({ preset: 'year' }, today)).toEqual({ from: '2026-01-01', to: today, days: 325 })
    expect(rangeDates({ preset: '180d' }, today)).toEqual({ from: '2026-05-26', to: today, days: 180 })
    expect(rangeDates({ preset: '365d' }, today)).toEqual({ from: '2025-11-22', to: today, days: 365 })
  })

  test('all: from the first day given, else 400 days', () => {
    expect(rangeDates({ preset: 'all' }, today, '2026-10-01')).toEqual({ from: '2026-10-01', to: today, days: 52 })
    expect(rangeDates({ preset: 'all' }, today, null).days).toBe(400)
    expect(rangeDates({ preset: 'all' }, today, '2020-01-01').days).toBe(400)
  })

  test('a custom range counts both ends', () => {
    expect(rangeDates({ from: '2026-10-28', to: '2026-11-03' }, today)).toEqual({ from: '2026-10-28', to: '2026-11-03', days: 7 })
    expect(rangeDates({ from: '2026-11-19', to: '2026-11-19' }, today).days).toBe(1)
  })
})

describe('rangeLabel', () => {
  test('presets use their label', () => {
    expect(rangeLabel({ preset: 'today' })).toBe('Today')
    expect(rangeLabel({ preset: '7d' })).toBe('7 days')
    expect(rangeLabel({ preset: 'year' })).toBe('This year')
    expect(rangeLabel({ preset: '365d' })).toBe('12 months')
    expect(rangeLabel({ preset: 'all' })).toBe('All')
  })

  test('within a month', () => { expect(rangeLabel({ from: '2026-11-03', to: '2026-11-19' })).toBe('3 – 19 Nov 2026') })
  test('across months', () => { expect(rangeLabel({ from: '2026-10-28', to: '2026-11-03' })).toBe('28 Oct – 3 Nov 2026') })
  test('across years', () => { expect(rangeLabel({ from: '2025-12-28', to: '2026-01-03' })).toBe('28 Dec 2025 – 3 Jan 2026') })
  test('one day', () => { expect(rangeLabel({ from: '2026-11-19', to: '2026-11-19' })).toBe('19 Nov 2026') })
})

describe('rangePhrase', () => {
  test('presets', () => {
    expect(rangePhrase({ preset: '30d' })).toBe('the last 30 days')
    expect(rangePhrase({ preset: '180d' })).toBe('the last 6 months')
    expect(rangePhrase({ preset: 'all' })).toBe('all time')
    expect(rangePhrase({ preset: 'all' }, '2026-01-28')).toBe('since 28 Jan 2026')
  })

  test('custom ranges', () => {
    expect(rangePhrase({ from: '2026-11-19', to: '2026-11-19' })).toBe('on 19 Nov 2026')
    expect(rangePhrase({ from: '2026-11-03', to: '2026-11-19' })).toBe('from 3 to 19 Nov 2026')
    expect(rangePhrase({ from: '2026-10-28', to: '2026-11-03' })).toBe('from 28 Oct to 3 Nov 2026')
    expect(rangePhrase({ from: '2025-12-28', to: '2026-01-03' })).toBe('from 28 Dec 2025 to 3 Jan 2026')
  })
})

describe('rangeKey', () => {
  test('a preset changes key at midnight', () => {
    expect(rangeKey({ preset: 'today' }, '2026-11-21')).not.toBe(rangeKey({ preset: 'today' }, '2026-11-22'))
    expect(rangeKey({ preset: '7d' }, today)).toBe('7d@2026-11-21')
  })

  test('a custom range on the same days as a preset has its own key', () => {
    expect(rangeKey({ preset: '7d' }, today)).not.toBe(rangeKey({ from: '2026-11-15', to: '2026-11-21' }, today))
    expect(rangeKey({ from: '2026-11-03', to: '2026-11-19' }, today)).toBe('2026-11-03..2026-11-19')
  })
})

describe('isRangeFor', () => {
  test('presets the page offers', () => {
    expect(isRangeFor('music', { preset: '7d' })).toBe(true)
    expect(isRangeFor('music', { preset: 'all' })).toBe(false)
    expect(isRangeFor('places', { preset: 'all' })).toBe(true)
    expect(isRangeFor('codingInsights', { preset: 'year' })).toBe(false)
    expect(isRangeFor('habits', { preset: '365d' })).toBe(true)
    expect(isRangeFor('habits', { preset: 'today' })).toBe(false)
  })

  test('custom ranges: real dates, in order, at most 400 days', () => {
    expect(isRangeFor('music', { from: '2026-11-03', to: '2026-11-19' })).toBe(true)
    expect(isRangeFor('music', { from: '2025-01-01', to: '2026-11-21' })).toBe(false)
    expect(isRangeFor('music', { from: '2026-11-19', to: '2026-11-03' })).toBe(false)
    expect(isRangeFor('music', { from: '2026-02-30', to: '2026-03-03' })).toBe(false)
  })

  test('junk', () => {
    expect(isRangeFor('music', 'junk')).toBe(false)
    expect(isRangeFor('music', null)).toBe(false)
    expect(isRangeFor('music', { from: 1, to: 2 })).toBe(false)
  })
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

describe('initialRange (address, then saved, then default)', () => {
  test('the address wins over the saved range', () => {
    expect(initialRange({ range: '7d' }, { music: { preset: 'year' } }, 'music', today)).toEqual({ range: { preset: '7d' }, from: 'address' })
  })

  test('no range in the address: the saved one', () => {
    expect(initialRange({}, { music: { preset: 'year' } }, 'music', today)).toEqual({ range: { preset: 'year' }, from: 'saved' })
  })

  test('a saved range the page cannot show is the default', () => {
    expect(initialRange({}, { music: { preset: 'all' } }, 'music', today)).toEqual({ range: { preset: '30d' }, from: 'default' })
    expect(initialRange({}, { music: 'junk' } as never, 'music', today)).toEqual({ range: { preset: '30d' }, from: 'default' })
  })

  test('a saved custom range ends by today', () => {
    expect(initialRange({}, { places: { from: '2026-11-03', to: '2026-12-01' } }, 'places', '2026-11-21').range).toEqual({ from: '2026-11-03', to: '2026-11-21' })
  })

  test("other query keys aren't a range", () => {
    expect(initialRange({ source: 'spotify' }, {}, 'music', today)).toEqual({ range: { preset: '30d' }, from: 'default' })
  })
})

describe('loadSavedRanges', () => {
  test('a failed call is nothing saved', async () => {
    expect(await loadSavedRanges(() => Promise.reject(new Error('401')))).toEqual({})
  })

  test('a call that hangs gives up after the timeout', async () => {
    const t = Date.now()
    expect(await loadSavedRanges(() => new Promise(() => {}), 50)).toEqual({})
    expect(Date.now() - t).toBeLessThan(1000)
  })

  test('an answer that is not a map is nothing saved', async () => {
    expect(await loadSavedRanges(async () => 'junk')).toEqual({})
    expect(await loadSavedRanges(async () => null)).toEqual({})
    expect(await loadSavedRanges(async () => [1])).toEqual({})
  })

  test('the saved map', async () => {
    expect(await loadSavedRanges(async () => ({ music: { preset: '7d' } }))).toEqual({ music: { preset: '7d' } })
  })
})

describe('withKey (another choice on the page)', () => {
  test('keeps the range and the other keys', () => {
    expect(withKey({ from: '2026-11-03', to: '2026-11-19', show: 'reading' }, 'source', 'spotify', 'all')).toEqual({ from: '2026-11-03', to: '2026-11-19', show: 'reading', source: 'spotify' })
  })

  test('its default is left out', () => {
    expect(withKey({ range: '7d', source: 'spotify' }, 'source', 'all', 'all')).toEqual({ range: '7d' })
  })
})
