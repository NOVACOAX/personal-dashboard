import { readPlanDetail, weekRoutineNames } from '../../server/habits/opengymPlan'

test('routine names by weekday, 1 = Mon … 7 = Sun, deleted routines dropped', async () => {
  expect(await readPlanDetail('tests/fixtures/opengym/plan')).toEqual({
    plan: { weekdays: [1, 3, 7] },
    names: { 1: ['Push'], 3: ['Pull'], 7: ['Push', 'Pull'] },
  })
})

test('an unnamed routine reads as Workout', () => {
  expect(weekRoutineNames({ routines: [{ id: 'a' }], week: { 2: 'a' } })).toEqual({ 2: ['Workout'] })
})

test('no plan, or no openGym folder', async () => {
  expect(await readPlanDetail('tests/fixtures/opengym/empty')).toEqual({ plan: null, names: {} })
  expect(await readPlanDetail('tests/fixtures/opengym/nowhere')).toEqual({ plan: null, names: {} })
})

test('a rotation plan has no weekday names', () => {
  expect(weekRoutineNames({ routines: [{ id: 'a' }], week: {}, rotation: ['a', 'rest'] })).toEqual({})
})

test('a routine name that is not text reads as Workout and keeps the plan', async () => {
  expect(weekRoutineNames({ routines: [{ id: 'a', name: 5 as unknown as string }], week: { 1: 'a' } })).toEqual({ 1: ['Workout'] })
})
