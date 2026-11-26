import type { HabitCard, HabitsToday } from '../../shared/types/habits'
import { LogBody, UndoBody } from '../../server/habits/params'
import { logBody, quickAction, tapAndRefresh, undoBody, undoTarget } from '../../app/utils/habitTaps'

const card = (o: Partial<HabitCard> = {}): HabitCard => ({
  id: 3, key: 'water', kind: 'water', name: 'Water', icon: 'water_drop', schedule: { type: 'daily' }, goal: { target: 2000, unit: 'ml' },
  value: 500, status: 'open', progressText: '2 of 8 glasses', streak: { current: 1, best: 2, unit: 'days' },
  week: ['met', 'open', 'notDue', 'notDue', 'notDue', 'notDue', 'notDue'], todayLogIds: [], ...o,
})
const today = (value: number): HabitsToday => ({ date: '2026-11-26', habits: [card({ value })], plants: [], glassMl: 250, timer: null })

test('quick actions: a glass for water, Water all for plants, a tick for own habits, none for data habits', () => {
  expect(quickAction(card())).toEqual({ kind: 'glass', label: '1 glass', undoable: true })
  expect(quickAction(card({ key: 'plants', kind: 'plants' }))).toEqual({ kind: 'waterAll', label: 'Water all', undoable: false })
  expect(quickAction(card({ key: null, kind: 'custom' }))).toEqual({ kind: 'tick', label: 'Done', undoable: true })
  for (const k of ['steps', 'reading', 'doom', 'workouts'] as const) expect(quickAction(card({ key: k, kind: k })).kind).toBeNull()
})

test('every log body is one the dashboard accepts', () => {
  const water = logBody(card(), 'glass')
  expect(LogBody.parse(water)).toMatchObject({ habitKey: 'water' })
  expect(water).not.toHaveProperty('habitId')
  expect(LogBody.parse(logBody(card({ key: 'plants', kind: 'plants' }), 'waterAll'))).toMatchObject({ habitKey: 'plants' })
  expect(logBody(card({ key: 'plants', kind: 'plants' }), 'waterAll')).not.toHaveProperty('plantIds')
  expect(LogBody.parse(logBody(card({ key: 'plants', kind: 'plants' }), 'watered', 9))).toMatchObject({ habitKey: 'plants', plantIds: [9] })
  expect(LogBody.parse(logBody(card({ id: 12, key: null, kind: 'custom' }), 'tick'))).toMatchObject({ habitId: 12 })
  expect(Math.abs(Date.parse(water.at) - Date.now())).toBeLessThan(5000)
  expect(water.utcOffsetMin).toBe(-new Date().getTimezoneOffset())
})

test('every tap carries a fresh client id', () => {
  const a = logBody(card(), 'glass')
  const b = logBody(card(), 'glass')
  expect(a.clientId).not.toBe(b.clientId)
  expect(a.clientId).toMatch(/^[0-9a-f-]{36}$/)
})

test('Undo takes off the newest of today\'s logs, even one made on the phone; none left, nothing to undo', () => {
  expect(undoTarget(card())).toBeNull()
  expect(undoBody(card())).toBeNull()
  expect(undoTarget(card({ todayLogIds: ['web-1', 'phone-2'] }))).toBe('phone-2')
  const u = undoBody(card({ todayLogIds: ['web-1', 'phone-2'] }))!
  expect(UndoBody.parse(u)).toMatchObject({ target: 'phone-2' })
  expect(u.clientId).not.toBe('phone-2')
})

test('after a tap the view is the dashboard\'s new answer, fetched after the post, never a local +1', async () => {
  const calls: string[] = []
  // The phone tapped a glass too: the dashboard has 1,000 ml, where adding locally would give 750.
  const next = await tapAndRefresh(
    async (path) => { calls.push(`post ${path}`) },
    async () => { calls.push('get'); return today(1000) },
    '/api/habits/logs', logBody(card(), 'glass'),
  )
  expect(calls).toEqual(['post /api/habits/logs', 'get'])
  expect(next.habits[0]!.value).toBe(1000)
})

test('a failed tap still refreshes, then throws', async () => {
  const calls: string[] = []
  await expect(tapAndRefresh(
    async () => { calls.push('post'); throw new Error('offline') },
    async () => { calls.push('get'); return today(0) },
    '/api/habits/logs', logBody(card(), 'glass'),
  )).rejects.toThrow('offline')
  expect(calls).toEqual(['post', 'get'])
})

test('an answer to an older request never replaces a newer one (a slow minute refresh lands after a tap\'s)', async () => {
  const { newestWins } = await import('../../app/utils/habitTaps')
  const order = newestWins()
  const refresh = order.begin() // the minute refresh starts first …
  const afterTap = order.begin() // … the tap's refetch starts later
  expect(order.accept(afterTap)).toBe(true) // and answers first: 4 glasses
  expect(order.accept(refresh)).toBe(false) // the slow refresh's 3 glasses is dropped
  const next = order.begin()
  expect(order.accept(next)).toBe(true)
})
