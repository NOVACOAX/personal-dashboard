import { describe, expect, it } from 'vitest'
import { dayStatus, judge, plantsDay, streak, weekStreak } from '../../server/habits/engine'
import type { DayStatus } from '../../shared/types/habits'

const vals = (o: Record<string, number>, extra: { due?: boolean; hasData?: boolean } = {}) =>
  new Map(Object.entries(o).map(([d, value]) => [d, { value, due: extra.due ?? true, hasData: extra.hasData ?? true }]))
const days = (...s: DayStatus[]) => s.map((status, i) => ({ date: `2026-11-${String(10 + i).padStart(2, '0')}`, status }))

describe('dayStatus', () => {
  it('an at-least goal is met at the goal, open today, missed on a past day', () => {
    expect(dayStatus('water', { value: 2000, goal: 2000, due: true, isToday: false, hasData: true })).toBe('met')
    expect(dayStatus('water', { value: 1000, goal: 2000, due: true, isToday: true, hasData: true })).toBe('open')
    expect(dayStatus('water', { value: 1000, goal: 2000, due: true, isToday: false, hasData: true })).toBe('missed')
  })
  it('doom: under the limit is met, over is missed, today over is missed at once', () => {
    expect(dayStatus('doom', { value: 50, goal: 60, due: true, isToday: false, hasData: true })).toBe('met')
    expect(dayStatus('doom', { value: 70, goal: 60, due: true, isToday: false, hasData: true })).toBe('missed')
    expect(dayStatus('doom', { value: 61, goal: 60, due: true, isToday: true, hasData: true })).toBe('missed')
    expect(dayStatus('doom', { value: 30, goal: 60, due: true, isToday: true, hasData: true })).toBe('open')
  })
  it('doom: a past day with no screen time data is notDue', () => {
    expect(dayStatus('doom', { value: 0, goal: 60, due: true, isToday: false, hasData: false })).toBe('notDue')
  })
  it('a day the schedule does not cover is notDue unless met', () => {
    expect(dayStatus('custom', { value: 0, goal: 1, due: false, isToday: false, hasData: true })).toBe('notDue')
    expect(dayStatus('custom', { value: 1, goal: 1, due: false, isToday: false, hasData: true })).toBe('met')
    expect(dayStatus('workouts', { value: 0, goal: 1, due: false, isToday: true, hasData: true })).toBe('notDue')
  })
})

describe('judge and streak', () => {
  const goals = [{ fromDate: '2000-01-01', target: 2000 }, { fromDate: '2026-11-23', target: 2500 }]
  it('a raised goal never breaks an earlier streak', () => {
    const d = judge('water', { type: 'daily' }, goals, vals({ '2026-11-20': 2000, '2026-11-21': 2000, '2026-11-22': 2000 }), '2026-11-20', '2026-11-22', '2026-11-23')
    expect(d.map(x => x.goal)).toEqual([2000, 2000, 2000])
    expect(streak(d).current).toBe(3)
  })
  it('a goal raised today judges today on the new goal and keeps yesterday', () => {
    const d = judge('water', { type: 'daily' }, goals, vals({ '2026-11-22': 2000, '2026-11-23': 2000 }), '2026-11-22', '2026-11-23', '2026-11-23')
    expect(d).toEqual([
      { date: '2026-11-22', value: 2000, goal: 2000, status: 'met' },
      { date: '2026-11-23', value: 2000, goal: 2500, status: 'open' },
    ])
    expect(streak(d).current).toBe(1)
  })
  it('days with no value count as 0', () => {
    const d = judge('water', { type: 'daily' }, goals, vals({}), '2026-11-21', '2026-11-21', '2026-11-23')
    expect(d[0]).toEqual({ date: '2026-11-21', value: 0, goal: 2000, status: 'missed' })
  })
  it('own habits on chosen weekdays are not due on the others', () => {
    // 23 Nov 2026 is a Monday
    const d = judge('custom', { type: 'weekdays', days: [1, 3, 5] }, [{ fromDate: '2000-01-01', target: 1 }], vals({ '2026-11-23': 1 }), '2026-11-22', '2026-11-24', '2026-11-25')
    expect(d.map(x => x.status)).toEqual(['notDue', 'met', 'notDue'])
  })
  it('today not yet done keeps the streak', () => {
    expect(streak(days('met', 'met', 'open'))).toEqual({ current: 2, best: 2, unit: 'days' })
  })
  it('rest days neither count nor break', () => {
    expect(streak(days('met', 'notDue', 'met')).current).toBe(2)
  })
  it('a missed day breaks the streak and best remembers the longest run', () => {
    expect(streak(days('met', 'met', 'met', 'missed', 'met'))).toEqual({ current: 1, best: 3, unit: 'days' })
  })
  it('today missed (doom over the limit) ends the current streak', () => {
    expect(streak(days('met', 'met', 'missed')).current).toBe(0)
  })
  it('plants count days with nothing overdue', () => {
    expect(streak(days('met', 'notDue', 'notDue', 'open'), { countNotDue: true }).current).toBe(3)
  })
})

describe('plantsDay', () => {
  const basil = { id: 1, everyDays: 2, addedOn: '2026-11-01' }
  const monstera = { id: 2, everyDays: 7, addedOn: '2026-11-01' }
  it('plants: overdue at the end of a day misses it; nothing due keeps the streak', () => {
    const logs = [{ plantId: 1, date: '2026-11-20' }, { plantId: 2, date: '2026-11-20' }]
    expect(plantsDay([basil, monstera], logs, '2026-11-21', '2026-11-23')).toEqual({ status: 'notDue', due: [] })
    expect(plantsDay([basil, monstera], logs, '2026-11-22', '2026-11-23')).toEqual({ status: 'missed', due: [{ plantId: 1, daysLate: 0 }] })
    expect(plantsDay([basil, monstera], logs, '2026-11-23', '2026-11-23')).toEqual({ status: 'open', due: [{ plantId: 1, daysLate: 1 }] })
  })
  it('a day a plant was watered is met', () => {
    const logs = [{ plantId: 1, date: '2026-11-20' }, { plantId: 2, date: '2026-11-20' }, { plantId: 1, date: '2026-11-22' }]
    expect(plantsDay([basil, monstera], logs, '2026-11-22', '2026-11-23')).toEqual({ status: 'met', due: [] })
  })
  it('a new plant is due the day it is added', () => {
    expect(plantsDay([{ id: 3, everyDays: 3, addedOn: '2026-11-23' }], [], '2026-11-23', '2026-11-23').due).toEqual([{ plantId: 3, daysLate: 0 }])
    expect(plantsDay([{ id: 3, everyDays: 3, addedOn: '2026-11-23' }], [], '2026-11-22', '2026-11-23')).toEqual({ status: 'notDue', due: [] })
  })
  it('no plants at all is notDue', () => {
    expect(plantsDay([], [], '2026-11-23', '2026-11-23')).toEqual({ status: 'notDue', due: [] })
  })
})

describe('weekStreak', () => {
  it('per-week habit: 3 of 3 this week is met; the current week never breaks', () => {
    expect(weekStreak([
      { weekStart: '2026-11-02', count: 3, n: 3, current: false },
      { weekStart: '2026-11-09', count: 1, n: 3, current: false },
      { weekStart: '2026-11-16', count: 3, n: 3, current: false },
      { weekStart: '2026-11-23', count: 1, n: 3, current: true },
    ])).toEqual({ current: 1, best: 1, unit: 'weeks' })
    expect(weekStreak([
      { weekStart: '2026-11-16', count: 4, n: 3, current: false },
      { weekStart: '2026-11-23', count: 3, n: 3, current: true },
    ])).toEqual({ current: 2, best: 2, unit: 'weeks' })
  })
})
