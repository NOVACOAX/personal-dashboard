import type { HabitDay } from '../../shared/types/habits'
import { calendarList, calendarMode, calendarMonths, calendarWeeks, dayValueText } from '../../app/utils/habitCalendar'

const d = (date: string, status: HabitDay['status'] = 'met', value = 2000, goal = 2000): HabitDay => ({ date, value, goal, status })

test('weeks run Monday to Sunday; a range starting on a Wednesday leaves two empty cells first', () => {
  // 2026-11-04 is a Wednesday, 2026-11-15 a Sunday
  const weeks = calendarWeeks([d('2026-11-04'), d('2026-11-05', 'missed', 500)], '2026-11-04', '2026-11-15')
  expect(weeks.map(w => w.weekStart)).toEqual(['2026-11-02', '2026-11-09'])
  expect(weeks[0]!.cells.slice(0, 3)).toEqual([null, null, { date: '2026-11-04', status: 'met', value: 2000, goal: 2000 }])
  expect(weeks[0]!.cells[3]).toEqual({ date: '2026-11-05', status: 'missed', value: 500, goal: 2000 })
  expect(weeks[1]!.cells).toHaveLength(7)
})

test('a day in the range the history lacks is "none", never missed', () => {
  const weeks = calendarWeeks([d('2026-11-10')], '2026-11-09', '2026-11-11')
  expect(weeks[0]!.cells.slice(0, 3).map(c => c?.status)).toEqual(['none', 'met', 'none'])
  expect(weeks[0]!.cells.slice(3)).toEqual([null, null, null, null])
})

test('over 183 days the calendar shows months', () => {
  expect(calendarMode('2026-05-28', '2026-11-26')).toBe('weeks') // 183 days
  expect(calendarMode('2026-05-27', '2026-11-26')).toBe('months') // 184
  expect(calendarMode('2025-11-27', '2026-11-26')).toBe('months')
})

test('month rows: newest month first, 31 cells, outside the range or month null', () => {
  const rows = calendarMonths([d('2026-10-31'), d('2026-11-02', 'missed')], '2026-10-30', '2026-11-02')
  expect(rows.map(r => r.month)).toEqual(['2026-11', '2026-10'])
  expect(rows[0]!.cells).toHaveLength(31)
  expect(rows[0]!.cells.slice(0, 3).map(c => c?.status ?? null)).toEqual(['none', 'missed', null])
  expect(rows[1]!.cells.slice(28).map(c => c?.status ?? null)).toEqual([null, 'none', 'met'])
})

test('the list is newest first, with that day\'s goal and details', () => {
  const list = calendarList([d('2026-11-24', 'met', 2250), d('2026-11-25', 'open', 1250, 2500)], { '2026-11-24': ['09:12 · 250 ml'] }, 'water')
  expect(list).toEqual([
    { date: '2026-11-25', status: 'open', text: '1,250 of 2,500 ml', lines: [] },
    { date: '2026-11-24', status: 'met', text: '2,250 of 2,000 ml', lines: ['09:12 · 250 ml'] },
  ])
})

test('day values read as Hearth writes them', () => {
  expect(dayValueText('steps', d('x', 'met', 8123, 8000))).toBe('8,123 of 8,000')
  expect(dayValueText('reading', d('x', 'met', 21.6, 20))).toBe('22 of 20 min')
  expect(dayValueText('doom', d('x', 'met', 75, 60))).toBe('1h 15m of 1h')
  expect(dayValueText('doom', d('x', 'met', 42, 60))).toBe('42m of 1h')
  expect(dayValueText('journal', d('x', 'met', 2, 1))).toBe('2 entries')
  expect(dayValueText('journal', d('x', 'met', 1, 1))).toBe('1 entry')
  expect(dayValueText('journal', d('x', 'missed', 0, 1))).toBe('—')
  expect(dayValueText('plants', d('x', 'met', 2, 1))).toBe('Watered 2 plants')
  expect(dayValueText('plants', d('x', 'met', 1, 1))).toBe('Watered 1 plant')
  expect(dayValueText('plants', d('x', 'missed', 0, 1))).toBe('—')
  expect(dayValueText('custom', d('x', 'met', 1, 1))).toBe('Done')
  expect(dayValueText('workouts', d('x', 'notDue', 0, 0))).toBe('—')
})

test('month rows never build an impossible date (Safari parses "2026-02-30" as NaN and toISOString throws)', () => {
  const parse = Date.parse
  const spy = vi.spyOn(Date, 'parse').mockImplementation((s: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
    if (m && Number(m[3]) > new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate()) return Number.NaN
    return parse(s)
  })
  try {
    const rows = calendarMonths([], '2025-11-27', '2026-11-26')
    expect(rows).toHaveLength(13)
    expect(rows.find(r => r.month === '2026-02')!.cells.filter(c => c !== null)).toHaveLength(28)
    expect(rows.find(r => r.month === '2026-04')!.cells.filter(c => c !== null)).toHaveLength(30)
  } finally { spy.mockRestore() }
})

describe('the habit calendar card: a cell per day, per week over 3 months, per month over 6', () => {
  test('up to 92 days, one cell per day with the dashboard\'s status', async () => {
    const { overviewCells } = await import('../../app/utils/habitCalendar')
    const o = overviewCells([d('2026-11-25', 'missed'), d('2026-11-26', 'open')], '2026-11-24', '2026-11-26')
    expect(o.unit).toBe('day')
    expect(o.cells.map(c => [c.from, c.status, c.met, c.due])).toEqual([['2026-11-24', 'none', 0, 0], ['2026-11-25', 'missed', 0, 1], ['2026-11-26', 'open', 0, 0]])
  })
  test('93 to 183 days: Monday weeks clipped to the range, with days met of days due', async () => {
    const { overviewCells } = await import('../../app/utils/habitCalendar')
    // 2026-08-26 (a Wednesday) … 2026-11-26: 93 days
    const o = overviewCells([d('2026-08-26'), d('2026-08-27', 'missed'), d('2026-08-31', 'notDue')], '2026-08-26', '2026-11-26')
    expect(o.unit).toBe('week')
    expect(o.cells[0]).toEqual({ from: '2026-08-26', to: '2026-08-30', status: 'share', met: 1, due: 2 })
    expect(o.cells[1]).toMatchObject({ from: '2026-08-31', to: '2026-09-06', status: 'notDue', met: 0, due: 0 })
    expect(o.cells[2]).toMatchObject({ status: 'none' })
    expect(o.cells.at(-1)).toMatchObject({ from: '2026-11-23', to: '2026-11-26' })
  })
  test('over 183 days: a cell per month', async () => {
    const { overviewCells } = await import('../../app/utils/habitCalendar')
    const o = overviewCells([d('2026-11-02'), d('2026-11-03')], '2025-11-27', '2026-11-26')
    expect(o.unit).toBe('month')
    expect(o.cells).toHaveLength(13)
    expect(o.cells[0]).toMatchObject({ from: '2025-11-27', to: '2025-11-30', status: 'none' })
    expect(o.cells.at(-1)).toEqual({ from: '2026-11-01', to: '2026-11-26', status: 'share', met: 2, due: 2 })
  })
})
