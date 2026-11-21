import { createTestDb } from '../helpers/db'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { buildWorkouts, weightSeries } from '../../server/insights/workouts'

let n = 0
type Set = { done: boolean; w: number; r: number }
const workout = (at: string, min: number, exercises: { name: string; category: string; sets: Set[] }[], o: { prs?: number; name?: string } = {}): NewEvent => {
  const start = new Date(at)
  const all = exercises.flatMap(e => e.sets)
  return {
    source: 'opengym', kind: 'workout', startAt: start, endAt: new Date(start.getTime() + min * 60_000), externalId: `w:${n++}`,
    data: {
      name: o.name ?? 'Push day', unit: 'kg', durationSec: min * 60, setsDone: all.filter(s => s.done).length, setsPlanned: all.length,
      volume: all.filter(s => s.done).reduce((v, s) => v + s.w * s.r, 0), prs: o.prs ?? 0,
      exercises: exercises.map(e => ({ id: e.name, name: e.name, category: e.category, sets: e.sets.map(s => ({ ...s, sec: 0, min: 0, speed: 0 })) })),
    },
  }
}
const weighIn = (at: string, weight: number): NewEvent => ({ source: 'opengym', kind: 'weigh-in', startAt: new Date(at), externalId: `b:${n++}`, data: { weight, unit: 'kg' } })

test('volume sums weight times reps over done sets', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [workout('2026-11-10T06:00:00Z', 50, [
    { name: 'Bench press', category: 'Chest', sets: [{ done: true, w: 60, r: 5 }, { done: true, w: 60, r: 5 }, { done: false, w: 100, r: 5 }] },
    { name: 'Dips', category: 'Chest', sets: [{ done: true, w: 0, r: 10 }] },
  ], { prs: 2 })])
  const s = await buildWorkouts(db, '2026-11-01', '2026-11-30')
  expect(s.tiles.volumeKg.value).toBe(600)
  expect(s.tiles.workouts.value).toBe(1)
  expect(s.tiles.minutes.value).toBe(50)
  expect(s.tiles.prs.value).toBe(2)
  expect(s.muscles).toEqual([{ category: 'Chest', sets: 3 }])
  expect(s.recent[0]).toMatchObject({ name: 'Push day', exercises: ['Bench press', 'Dips'], setsDone: 3, setsPlanned: 4, minutes: 50, volume: 600, prs: 2 })
  expect(s.trainingDays.find(d => d.date === '2026-11-10')).toEqual({ date: '2026-11-10', volume: 600 })
})

test('seven-day weight average skips days without weigh-ins', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [weighIn('2026-11-01T05:00:00Z', 70), weighIn('2026-11-03T05:00:00Z', 72), weighIn('2026-11-10T05:00:00Z', 74)])
  const w = await weightSeries(db, '2026-11-01', '2026-11-12')
  expect(w.points.map(p => p.weight)).toEqual([70, 72, 74])
  const avg = Object.fromEntries(w.avg7.map(a => [a.date, a.weight]))
  expect(avg['2026-11-01']).toBe(70)
  expect(avg['2026-11-02']).toBe(70)
  expect(avg['2026-11-03']).toBe(71)
  expect(avg['2026-11-09']).toBe(72)
  expect(avg['2026-11-10']).toBe(74)
  expect(w.avg7).toHaveLength(12)
  const s = await buildWorkouts(db, '2026-11-04', '2026-11-12')
  expect(s.tiles.weight.value).toEqual({ latest: 74, change: 2 })
})

test('best set compares with the period before', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    workout('2026-11-10T06:00:00Z', 50, [{ name: 'Bench press', category: 'Chest', sets: [{ done: true, w: 70, r: 5 }, { done: true, w: 70, r: 3 }, { done: false, w: 80, r: 5 }] }]),
    workout('2026-11-12T06:00:00Z', 30, [{ name: 'Pull-ups', category: 'Back', sets: [{ done: true, w: 0, r: 8 }] }]),
    workout('2026-10-10T06:00:00Z', 50, [{ name: 'Bench press', category: 'Chest', sets: [{ done: true, w: 62.5, r: 5 }] }]),
  ])
  const s = await buildWorkouts(db, '2026-11-01', '2026-11-30')
  expect(s.best).toEqual([
    { exercise: 'Bench press', best: '70 kg × 5', then: '62.5 kg × 5' },
    { exercise: 'Pull-ups', best: 'body × 8', then: null },
  ])
  expect(s.tiles.workouts).toEqual({ value: 2, previous: 1 })
})

test('training days cover the range, but at least the 13 weeks ending on its last day', async () => {
  const db = await createTestDb()
  const week = await buildWorkouts(db, '2026-11-15', '2026-11-21')
  expect(week.trainingDays).toHaveLength(91)
  expect(week.trainingDays.at(-1)!.date).toBe('2026-11-21')
  const long = await buildWorkouts(db, '2026-05-06', '2026-11-21')
  expect(long.trainingDays).toHaveLength(200)
  expect(long.trainingDays[0]!.date).toBe('2026-05-06')
})
