import { beforeEach, describe, expect, it } from 'vitest'
import { createTestDb } from '../helpers/db'
import type { Db } from '../../server/db/client'
import { habitLog, healthBucket } from '../../server/db/schema'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { buildToday } from '../../server/insights/today'
import { buildReadingSummary } from '../../server/insights/reading'
import { dailySteps } from '../../server/health/steps'
import { type HabitRow, ensureBuiltins, listHabits } from '../../server/habits/store'
import { dayValues, ensureWorkouts } from '../../server/habits/values'
import { readPlan } from '../../server/habits/opengymPlan'

let db: Db
let byKey: Record<string, HabitRow>
beforeEach(async () => {
  db = await createTestDb()
  await ensureBuiltins(db)
  byKey = Object.fromEntries((await listHabits(db)).map(h => [h.key!, h]))
})
const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+03:00`)
const log = (clientId: string, habitId: number, when: Date, amount = 1, undoneAt: Date | null = null) =>
  db.insert(habitLog).values({ clientId, habitId, at: when, utcOffsetMin: 180, amount, undoneAt })

describe('dayValues', () => {
  it('a glass tapped at 23:50 counts on that day even when it arrives after midnight', async () => {
    await log('g1', byKey.water!.id, new Date('2026-11-22T20:50:00Z'), 250)
    const v = await dayValues(db, byKey.water!, '2026-11-22', '2026-11-23')
    expect(v.get('2026-11-22')!.value).toBe(250)
    expect(v.get('2026-11-23')!.value).toBe(0)
  })

  it('undone logs do not count', async () => {
    await log('g1', byKey.water!.id, at('2026-11-23', '09:00'), 250)
    await log('g2', byKey.water!.id, at('2026-11-23', '10:00'), 250, at('2026-11-23', '10:01'))
    expect((await dayValues(db, byKey.water!, '2026-11-23', '2026-11-23')).get('2026-11-23')!.value).toBe(250)
  })

  it('own habits count their ticks and are due on their days', async () => {
    const { habit } = await import('../../server/db/schema')
    const [h] = await db.insert(habit).values({ kind: 'custom', name: 'Stretch', icon: 'self_improvement', schedule: { type: 'weekdays', days: [1, 3, 5] } }).returning()
    const row = (await listHabits(db)).find(x => x.id === h!.id)!
    await log('t1', h!.id, at('2026-11-23', '07:00'))
    const v = await dayValues(db, row, '2026-11-22', '2026-11-23')
    expect(v.get('2026-11-22')).toEqual({ value: 0, due: false, hasData: true })
    expect(v.get('2026-11-23')).toEqual({ value: 1, due: true, hasData: true })
  })

  it('steps equal the Today steps', async () => {
    await db.insert(healthBucket).values([
      { deviceId: 'phone', metric: 'steps', startAt: at('2026-11-23', '09:00'), bucketSec: 60, value: 120 },
      { deviceId: 'other', metric: 'steps', startAt: at('2026-11-23', '09:00'), bucketSec: 60, value: 80 },
      { deviceId: 'phone', metric: 'steps', startAt: at('2026-11-23', '09:01'), bucketSec: 60, value: 30 },
    ])
    const v = await dayValues(db, byKey.steps!, '2026-11-23', '2026-11-23')
    expect(v.get('2026-11-23')!.value).toBe((await dailySteps(db, '2026-11-23', '2026-11-23'))[0]!.steps)
    expect(v.get('2026-11-23')!.value).toBe(150)
  })

  it('reading minutes equal the Reading page for the day, Kavita and paper together', async () => {
    await upsertEvents(db, [
      { source: 'kavita', kind: 'reading', startAt: at('2026-11-23', '08:00'), endAt: at('2026-11-23', '08:30'), externalId: 'k1', data: { durationSec: 900, seriesName: 'Dune' } },
      { source: 'book', kind: 'reading', startAt: at('2026-11-23', '20:00'), endAt: at('2026-11-23', '20:12'), externalId: 'timer:x', data: { title: 'Piranesi', medium: 'physical' } },
    ])
    const v = await dayValues(db, byKey.reading!, '2026-11-23', '2026-11-23')
    const day = (await buildReadingSummary(db, '2026-11-23', '2026-11-23')).byDate[0]!
    expect(v.get('2026-11-23')!.value).toBe(day.kavitaMin + day.physicalMin)
    expect(v.get('2026-11-23')!.value).toBe(27)
  })

  it('doom minutes equal the Today tile for the same day', async () => {
    const D = '2026-11-18'
    const ev = (id: string, s: Date, e: Date, data: Record<string, unknown>, source = 'screentime', kind = 'app'): NewEvent => ({ source, kind, startAt: s, endAt: e, externalId: id, data })
    await upsertEvents(db, [
      ev('ig', at(D, '09:00'), at(D, '09:20'), { platform: 'ios', bundleId: 'com.burbn.instagram' }),
      ev('ig-android', at(D, '10:00'), at(D, '10:07'), { platform: 'android', bundleId: 'com.instagram.android' }),
      // Crosses midnight into D: only the part after midnight counts on D.
      ev('late', at('2026-11-17', '23:50'), at(D, '00:15'), { platform: 'ios', bundleId: 'com.zhiliaoapp.musically' }),
      ev('mac-ig', at(D, '12:00'), at(D, '12:30'), { platform: 'macos', bundleId: 'com.burbn.instagram' }),
      ev('x', at(D, '13:00'), at(D, '13:17'), { domain: 'www.x.com' }, 'web', 'visit'),
      ev('gh', at(D, '14:00'), at(D, '14:40'), { domain: 'github.com' }, 'web', 'visit'),
    ])
    const v = await dayValues(db, byKey.doom!, '2026-11-16', D)
    const today = await buildToday(db, D, at(D, '18:00'))
    expect(v.get(D)!.value).toBe(today.tiles.find(t => t.key === 'doom')!.minutes)
    expect(v.get(D)!.value).toBe(59)
    expect(v.get('2026-11-17')).toEqual({ value: 10, due: true, hasData: true })
    expect(v.get('2026-11-16')).toEqual({ value: 0, due: true, hasData: false })
  })

  it('doom: an event ending exactly at midnight belongs to the day before only', async () => {
    await upsertEvents(db, [{ source: 'screentime', kind: 'app', startAt: at('2026-11-17', '23:00'), endAt: at('2026-11-18', '00:00'), externalId: 'm', data: { platform: 'ios', bundleId: 'com.burbn.instagram' } }])
    const v = await dayValues(db, byKey.doom!, '2026-11-17', '2026-11-18')
    expect(v.get('2026-11-17')).toEqual({ value: 60, due: true, hasData: true })
    expect(v.get('2026-11-18')).toEqual({ value: 0, due: true, hasData: false })
  })

  it('workouts are due on plan days only and met by an openGym workout that day', async () => {
    const plan = await readPlan('tests/fixtures/opengym/plan')
    await ensureWorkouts(db, plan)
    const workouts = (await listHabits(db)).find(h => h.key === 'workouts')!
    await upsertEvents(db, [{ source: 'opengym', kind: 'workout', startAt: at('2026-11-23', '07:00'), endAt: at('2026-11-23', '08:00'), externalId: 'w:1', data: {} }])
    const v = await dayValues(db, workouts, '2026-11-22', '2026-11-24', { plan })
    expect(v.get('2026-11-22')).toMatchObject({ value: 0, due: true }) // Sunday: push + pull
    expect(v.get('2026-11-23')).toMatchObject({ value: 1, due: true }) // Monday
    expect(v.get('2026-11-24')).toMatchObject({ value: 0, due: false }) // Tuesday: rest
  })
})

describe('openGym plan', () => {
  it('reads the weekday plan as 1=Mon…7=Sun, dropping routines that no longer exist', async () => {
    expect(await readPlan('tests/fixtures/opengym/plan')).toEqual({ weekdays: [1, 3, 7] })
  })
  it('no openGym plan → no workouts habit', async () => {
    const plan = await readPlan('tests/fixtures/opengym/empty')
    expect(plan).toBeNull()
    await ensureWorkouts(db, plan)
    expect((await listHabits(db)).some(h => h.key === 'workouts')).toBe(false)
  })
  it('a missing openGym folder is no plan', async () => {
    expect(await readPlan('tests/fixtures/opengym/nowhere')).toBeNull()
  })
  it('a rotation with no weekdays becomes N a week', async () => {
    const { parsePlan } = await import('../../server/habits/opengymPlan')
    expect(parsePlan({ routines: [{ id: 'a' }, { id: 'b' }], week: {}, scheduleMode: 'rotation', rotation: { sequence: ['a', 'rest', 'b', 'rest'] } })).toEqual({ perWeek: 4 })
    expect(parsePlan({ routines: [{ id: 'a' }], week: {}, scheduleMode: 'rotation', rotation: ['a', 'a', 'a', 'a', 'a', 'a', 'a', 'a'] })).toEqual({ perWeek: 7 })
  })
})
