import { SOURCE_KEYS, anchorQuery, parseSources, parseTimelineQuery, sourcesQuery, stepAnchor } from '../../app/utils/timelineQuery'

const TODAY = '2026-11-18'

test('no query is today', () => {
  expect(parseTimelineQuery({}, TODAY)).toEqual({ zoom: 'day', from: TODAY, to: TODAY, date: TODAY })
})

test('?date is that day', () => {
  expect(parseTimelineQuery({ date: '2026-11-14' }, TODAY)).toEqual({ zoom: 'day', from: '2026-11-14', to: '2026-11-14', date: '2026-11-14' })
})

test('week snaps to Monday', () => {
  const r = parseTimelineQuery({ week: '2026-11-12' }, TODAY)
  expect(r).toMatchObject({ zoom: 'week', from: '2026-11-09', to: '2026-11-15' })
  // a Sunday belongs to the week that ends on it, a Monday starts its own
  expect(parseTimelineQuery({ week: '2026-11-15' }, TODAY)).toMatchObject({ from: '2026-11-09', to: '2026-11-15' })
  expect(parseTimelineQuery({ week: '2026-11-16' }, TODAY)).toMatchObject({ from: '2026-11-16', to: '2026-11-22' })
})

test('week crosses a month and a year end', () => {
  expect(parseTimelineQuery({ week: '2026-12-31' }, TODAY)).toMatchObject({ from: '2026-12-28', to: '2027-01-03' })
})

test('month covers the whole month', () => {
  expect(parseTimelineQuery({ month: '2026-02' }, TODAY)).toMatchObject({ zoom: 'month', from: '2026-02-01', to: '2026-02-28' })
  expect(parseTimelineQuery({ month: '2028-02' }, TODAY)).toMatchObject({ from: '2028-02-01', to: '2028-02-29' })
  expect(parseTimelineQuery({ month: '2026-12' }, TODAY)).toMatchObject({ from: '2026-12-01', to: '2026-12-31' })
})

test('the anchor date: today when it is inside the period, else the first day', () => {
  expect(parseTimelineQuery({ month: '2026-11' }, TODAY).date).toBe(TODAY)
  expect(parseTimelineQuery({ month: '2026-02' }, TODAY).date).toBe('2026-02-01')
  expect(parseTimelineQuery({ week: '2026-11-12' }, TODAY).date).toBe('2026-11-12')
  // a full date as the month keeps that day as the anchor
  expect(parseTimelineQuery({ month: '2026-02-14' }, TODAY)).toMatchObject({ from: '2026-02-01', to: '2026-02-28', date: '2026-02-14' })
})

test('invalid values fall back to today', () => {
  for (const q of [{ date: 'nope' }, { date: '2026-02-30' }, { week: 'x' }, { month: '2026-13' }, { month: '2026-00' }, { month: '' }]) {
    expect(parseTimelineQuery(q, TODAY)).toEqual({ zoom: 'day', from: TODAY, to: TODAY, date: TODAY })
  }
})

test('the browser time zone never matters', () => {
  const was = process.env.TZ
  process.env.TZ = 'Pacific/Kiritimati'
  try {
    expect(parseTimelineQuery({ week: '2026-11-12' }, TODAY)).toMatchObject({ from: '2026-11-09', to: '2026-11-15' })
    expect(parseTimelineQuery({ month: '2026-03' }, TODAY)).toMatchObject({ from: '2026-03-01', to: '2026-03-31' })
  } finally {
    process.env.TZ = was
  }
})

test('stepAnchor moves a day, a week or a month', () => {
  expect(stepAnchor('day', '2026-11-18', -1)).toBe('2026-11-17')
  expect(stepAnchor('week', '2026-11-18', 1)).toBe('2026-11-25')
  expect(stepAnchor('month', '2026-11-18', -1)).toBe('2026-10-18')
  expect(stepAnchor('month', '2026-12-31', 1)).toBe('2027-01-31')
  expect(stepAnchor('month', '2026-03-31', -1)).toBe('2026-02-28') // clamped to the shorter month
  expect(stepAnchor('month', '2026-01-15', -1)).toBe('2025-12-15')
})

test('anchorQuery writes the zoom and date, and leaves today as the bare page', () => {
  expect(anchorQuery('day', '2026-11-14', TODAY)).toEqual({ date: '2026-11-14' })
  expect(anchorQuery('day', TODAY, TODAY)).toEqual({})
  expect(anchorQuery('week', '2026-11-12', TODAY)).toEqual({ week: '2026-11-09' })
  expect(anchorQuery('month', '2026-11-12', TODAY)).toEqual({ month: '2026-11-12' })
})

test('source chips: absent means all, empty means none, unknown keys are ignored', () => {
  expect(parseSources(undefined)).toEqual(SOURCE_KEYS)
  expect(parseSources('')).toEqual([])
  expect(parseSources('coding,music')).toEqual(['coding', 'music'])
  expect(parseSources('music,coding,bogus')).toEqual(['coding', 'music']) // in lane order
  expect(parseSources('bogus')).toEqual(SOURCE_KEYS)
})

test('sourcesQuery leaves the parameter out when every source is on', () => {
  expect(sourcesQuery(SOURCE_KEYS)).toBeUndefined()
  expect(sourcesQuery(['coding', 'music'])).toBe('coding,music')
  expect(sourcesQuery([])).toBe('')
})
