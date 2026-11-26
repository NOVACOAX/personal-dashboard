import type { HabitCard, PlantRow } from '../../shared/types/habits'
import { OWN_HABIT_ICONS, habitColor, habitIconName, metOfDue, ringFill, scheduleWords, streakWords } from '../../app/utils/habitLook'

const card = (o: Partial<HabitCard> = {}): HabitCard => ({
  id: 1, key: 'water', kind: 'water', name: 'Water', icon: 'water_drop', schedule: { type: 'daily' }, goal: { target: 2000, unit: 'ml' },
  value: 500, status: 'open', progressText: '', streak: { current: 1, best: 2, unit: 'days' }, week: [], todayLogIds: [], ...o,
})
const plant = (dueInDays: number): PlantRow => ({ id: dueInDays + 10, name: 'p', everyDays: 3, lastWatered: null, dueInDays })

test('colours are the dashboard tokens, own habits the brand colour', () => {
  expect(habitColor(card())).toBe('var(--c-water)')
  expect(habitColor(card({ kind: 'plants' }))).toBe('var(--c-plant)')
  expect(habitColor(card({ kind: 'steps' }))).toBe('var(--c-steps)')
  expect(habitColor(card({ kind: 'reading' }))).toBe('var(--c-read)')
  expect(habitColor(card({ kind: 'doom' }))).toBe('var(--c-doom)')
  expect(habitColor(card({ kind: 'workouts' }))).toBe('var(--c-workout)')
  expect(habitColor(card({ kind: 'custom' }))).toBe('var(--brand)')
})

test('the twelve own-habit icons are Hearth\'s, each with a web icon; unknown names get a fallback', () => {
  expect(OWN_HABIT_ICONS).toEqual(['self_improvement', 'edit_note', 'language', 'bedtime', 'medication', 'piano', 'sports_tennis', 'cleaning_services', 'call', 'spa', 'brush', 'star'])
  expect(habitIconName('water_drop')).toBe('Droplet')
  expect(habitIconName('self_improvement')).toBe('PersonStanding')
  expect(habitIconName('nonsense')).toBe('CircleCheck')
})

test('the ring fills with today\'s value against the goal; met is full; plants by plants not due', () => {
  expect(ringFill(card({ value: 500 }), [])).toBe(0.25)
  expect(ringFill(card({ value: 3000 }), [])).toBe(1)
  expect(ringFill(card({ status: 'met', value: 0 }), [])).toBe(1)
  expect(ringFill(card({ kind: 'plants', status: 'open' }), [plant(0), plant(2), plant(-1)])).toBeCloseTo(1 / 3)
  expect(ringFill(card({ kind: 'plants', status: 'open' }), [])).toBe(0)
  expect(ringFill(card({ goal: { target: 0, unit: 'times' } }), [])).toBe(0)
})

test('streak and schedule words as Hearth writes them', () => {
  expect(streakWords({ current: 1, best: 4, unit: 'days' })).toBe('1 day')
  expect(streakWords({ current: 3, best: 4, unit: 'weeks' })).toBe('3 weeks')
  expect(scheduleWords({ type: 'daily' })).toBe('Every day')
  expect(scheduleWords({ type: 'weekdays', days: [1, 3, 5] })).toBe('Mon, Wed, Fri')
  expect(scheduleWords({ type: 'perWeek', n: 1 })).toBe('1 time a week')
})

test('met of due counts the dashboard\'s statuses only', () => {
  expect(metOfDue([{ status: 'met' }, { status: 'missed' }, { status: 'notDue' }, { status: 'open' }, { status: 'met' }])).toEqual({ met: 2, due: 3 })
})

test('plant lines read as Hearth\'s', async () => {
  const { dueWords, wateredWords } = await import('../../app/utils/habitLook')
  expect(wateredWords(null, '2026-11-26')).toBe('Not watered yet')
  expect(wateredWords('2026-11-26', '2026-11-26')).toBe('watered today')
  expect(wateredWords('2026-11-25', '2026-11-26')).toBe('watered yesterday')
  expect(wateredWords('2026-11-23', '2026-11-26')).toBe('watered Mon')
  expect(wateredWords('2026-11-12', '2026-11-26')).toBe('watered 12 Nov')
  expect([0, 1, 3, -1, -2].map(dueWords)).toEqual(['Due today', 'Tomorrow', 'In 3 days', '1 day late', '2 days late'])
})
