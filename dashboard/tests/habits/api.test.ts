import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '../../server/db/client'
import { habitLog, healthBucket } from '../../server/db/schema'
import { upsertEvents } from '../../server/events/store'
import { getSetting } from '../../server/settings/store'
import { addDays, localDate } from '../../server/lib/dates'
import type { HabitCard, HabitHistory, HabitsToday, PlantRow } from '../../shared/types/habits'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

const R = '../../server/api'
const D = '2026-11-23'
const at = (hm: string, date = D) => `${date}T${hm}:00+03:00`
const get = <T>(path: string, query: Record<string, string> = {}, params: Record<string, string> = {}) => callRoute<T>(`${R}${path}`, { params, query })
const send = <T = unknown>(path: string, body: unknown, params: Record<string, string> = {}) => callRoute<T>(`${R}${path}`, { params, body })
const today = (date = D) => get<HabitsToday>('/habits/today.get.ts', { date })
const card = (v: HabitsToday, key: string) => v.habits.find(h => h.key === key)!
// Plants are added now, so their tests look at the real today.
const T = localDate(new Date())
const glass = (clientId: string, hm = '09:00', date = D) => ({ clientId, habitKey: 'water', at: at(hm, date), utcOffsetMin: 180 })

beforeEach(async () => {
  db = await createTestDb()
  process.env.OPENGYM_DIR = 'tests/fixtures/opengym/empty'
})
afterEach(() => { delete process.env.OPENGYM_DIR })

describe('habits API', () => {
  it('lists the built-in habits for today in order', async () => {
    expect((await today()).habits.map(h => h.key)).toEqual(['water', 'plants', 'steps', 'reading', 'doom'])
  })

  it('a replayed glass counts once', async () => {
    await send('/habits/logs/index.post.ts', glass('c1')); await send('/habits/logs/index.post.ts', glass('c1'))
    expect(card(await today(), 'water').value).toBe(250)
    expect(card(await today(), 'water').todayLogIds).toEqual(['c1'])
  })

  it('a glass tapped at 23:50 counts on that day, and the next day starts at 0', async () => {
    await send('/habits/logs/index.post.ts', glass('late', '23:50', '2026-11-22'))
    expect(card(await today('2026-11-22'), 'water').value).toBe(250)
    expect(card(await today('2026-11-23'), 'water').value).toBe(0)
  })

  it('undo, replayed, takes one glass off', async () => {
    for (const c of ['c1', 'c2', 'c3']) await send('/habits/logs/index.post.ts', glass(c))
    await send('/habits/logs/undo.post.ts', { clientId: 'u1', target: 'c2' })
    await send('/habits/logs/undo.post.ts', { clientId: 'u1', target: 'c2' })
    const w = card(await today(), 'water')
    expect(w.value).toBe(500)
    expect(w.todayLogIds).toEqual(['c1', 'c3'])
  })

  it('undo of an unknown log answers ok', async () => {
    expect(await send('/habits/logs/undo.post.ts', { clientId: 'u9', target: 'nope' })).toEqual({ ok: true, missing: true })
  })

  it('a glass uses the glass size set with the water goal', async () => {
    const water = card(await today(), 'water')
    await send('/habits/[id]/goal.put.ts', { clientId: 'g1', target: 2000, glassMl: 500 }, { id: String(water.id) })
    await send('/habits/logs/index.post.ts', glass('c1'))
    const v = await today()
    expect(v.glassMl).toBe(500)
    expect(card(v, 'water').progressText).toBe('1 of 4 glasses')
  })

  it('water all logs each due plant once and a replay adds nothing', async () => {
    const basil = await send<PlantRow>('/plants/index.post.ts', { clientId: 'p1', name: 'Basil', everyDays: 2 })
    const fern = await send<PlantRow>('/plants/index.post.ts', { clientId: 'p2', name: 'Fern', everyDays: 3 })
    expect((await get<PlantRow[]>('/plants/index.get.ts')).map(p => p.name)).toEqual(['Basil', 'Fern'])
    const before = await today(T)
    expect(card(before, 'plants').progressText).toBe('2 plants due')
    await send('/habits/logs/index.post.ts', { clientId: 'w1', habitKey: 'plants', at: new Date().toISOString(), utcOffsetMin: 180 })
    await send('/habits/logs/index.post.ts', { clientId: 'w1', habitKey: 'plants', at: new Date().toISOString(), utcOffsetMin: 180 })
    const rows = await db.select().from(habitLog).where(eq(habitLog.clientId, 'w1'))
    expect(rows.map(r => r.plantId).sort()).toEqual([basil.id, fern.id].sort())
  })

  it('a plant watered by itself is no longer due', async () => {
    const basil = await send<PlantRow>('/plants/index.post.ts', { clientId: 'p1', name: 'Basil', everyDays: 2 })
    await send('/habits/logs/index.post.ts', { clientId: 'w1', habitKey: 'plants', at: new Date().toISOString(), utcOffsetMin: 180, plantIds: [basil.id] })
    const v = await today(T)
    expect(v.plants).toEqual([{ id: basil.id, name: 'Basil', everyDays: 2, lastWatered: T, dueInDays: 2 }])
    expect(card(v, 'plants')).toMatchObject({ status: 'met', progressText: 'All watered' })
  })

  it('a doom goal change updates the web limit, and the web limit updates the goal', async () => {
    const doom = card(await today(T), 'doom')
    await send('/habits/[id]/goal.put.ts', { clientId: 'g1', target: 45 }, { id: String(doom.id) })
    expect(await getSetting(db, 'screentime.doomLimitMin')).toBe(45)
    expect(card(await today(T), 'doom').goal).toEqual({ target: 45, unit: 'min' })
    await send('/settings/doom-list.put.ts', { list: [], limitMin: 90 })
    expect(card(await today(T), 'doom').goal.target).toBe(90)
  })

  it('a goal raised today keeps yesterday on its old goal and its streak', async () => {
    const [d2, d1] = [addDays(T, -2), addDays(T, -1)]
    for (const d of [d2, d1]) for (let i = 0; i < 8; i++) await send('/habits/logs/index.post.ts', glass(`${d}-${i}`, '09:00', d))
    const water = card(await today(T), 'water')
    await send('/habits/[id]/goal.put.ts', { clientId: 'g1', target: 2500, fromDate: T }, { id: String(water.id) })
    const h = await get<HabitHistory>('/habits/[id]/history.get.ts', { from: d2, to: T, date: T }, { id: String(water.id) })
    expect(h.days).toEqual([
      { date: d2, value: 2000, goal: 2000, status: 'met' },
      { date: d1, value: 2000, goal: 2000, status: 'met' },
      { date: T, value: 0, goal: 2500, status: 'open' },
    ])
    expect(h.streak.current).toBe(2)
  })

  it('a planless workouts habit is not listed; a plan brings it in', async () => {
    expect((await today()).habits.some(h => h.key === 'workouts')).toBe(false)
    process.env.OPENGYM_DIR = 'tests/fixtures/opengym/plan'
    const w = card(await today(), 'workouts')
    expect(w.schedule).toEqual({ type: 'weekdays', days: [1, 3, 7] })
    process.env.OPENGYM_DIR = 'tests/fixtures/opengym/empty'
    expect((await today()).habits.some(h => h.key === 'workouts')).toBe(false)
  })

  it('progress text reads as the mockups', async () => {
    for (let i = 0; i < 5; i++) await send('/habits/logs/index.post.ts', glass(`g${i}`))
    await db.insert(healthBucket).values({ deviceId: 'phone', metric: 'steps', startAt: new Date(at('09:00')), bucketSec: 60, value: 6214 })
    await upsertEvents(db, [
      { source: 'screentime', kind: 'app', startAt: new Date(at('10:00')), endAt: new Date(at('10:42')), externalId: 'ig', data: { platform: 'android', bundleId: 'com.instagram.android' } },
      { source: 'book', kind: 'reading', startAt: new Date(at('20:00')), endAt: new Date(at('20:12')), externalId: 'timer:x', data: { title: 'Piranesi' } },
    ])
    const v = await today()
    expect(card(v, 'water').progressText).toBe('5 of 8 glasses')
    expect(card(v, 'steps').progressText).toBe('6,214 of 8,000')
    expect(card(v, 'doom').progressText).toBe('42m of 1h')
    expect(card(v, 'reading').progressText).toBe('12 of 20 min')
    expect(card(v, 'plants').progressText).toBe('No plants yet')
  })

  it('steps are judged from the first day with step data: earlier days are left out, never missed', async () => {
    const steps = (date: string) => ({ deviceId: 'phone', metric: 'steps', startAt: new Date(at('09:00', date)), bucketSec: 60, value: 9000 })
    await db.insert(healthBucket).values([steps(addDays(D, -2)), steps(addDays(D, -1))])
    const id = card(await today(), 'steps').id
    const h = await get<HabitHistory>('/habits/[id]/history.get.ts', { from: addDays(D, -5), to: D, date: D }, { id: String(id) })
    expect(h.days.map(d => [d.date, d.status])).toEqual([[addDays(D, -2), 'met'], [addDays(D, -1), 'met'], [D, 'open']])
    expect(h.streak).toMatchObject({ current: 2, best: 2 })
  })

  it('with no step data at all, steps are judged from today only', async () => {
    const id = card(await today(), 'steps').id
    const h = await get<HabitHistory>('/habits/[id]/history.get.ts', { from: addDays(D, -5), to: D, date: D }, { id: String(id) })
    expect(h.days.map(d => d.date)).toEqual([D])
  })

  it('own habits: create, replay, tick, edit and archive', async () => {
    const body = { clientId: 'h1', name: 'Stretch', icon: 'self_improvement', schedule: { type: 'weekdays', days: [1, 3, 5] } }
    const a = await send<HabitCard>('/habits/index.post.ts', body)
    const b = await send<HabitCard>('/habits/index.post.ts', body)
    expect(b.id).toBe(a.id)
    expect((await get<HabitCard[]>('/habits/index.get.ts', { date: D })).filter(h => h.kind === 'custom')).toHaveLength(1)
    expect(card(await today(), 'water').id).not.toBe(a.id)
    const stretch = () => today().then(v => v.habits.find(h => h.id === a.id)!)
    expect(await stretch()).toMatchObject({ status: 'open', progressText: 'Mon, Wed, Fri', goal: { target: 1, unit: 'times' } })
    await send('/habits/logs/index.post.ts', { clientId: 't1', habitId: a.id, at: at('07:00'), utcOffsetMin: 180 })
    expect(await stretch()).toMatchObject({ status: 'met', progressText: 'Done', todayLogIds: ['t1'] })
    await send('/habits/[id]/index.patch.ts', { name: 'Stretching', schedule: { type: 'daily' } }, { id: String(a.id) })
    expect(await stretch()).toMatchObject({ name: 'Stretching', schedule: { type: 'daily' } })
    await callRoute(`${R}/habits/[id]/index.delete.ts`, { params: { id: String(a.id) } })
    expect((await today()).habits.some(h => h.id === a.id)).toBe(false)
  })

  it('an N-a-week habit counts the week', async () => {
    const a = await send<HabitCard>('/habits/index.post.ts', { clientId: 'h2', name: 'Swahili', icon: 'language', schedule: { type: 'perWeek', n: 3 } })
    await send('/habits/logs/index.post.ts', { clientId: 't1', habitId: a.id, at: at('07:00'), utcOffsetMin: 180 })
    const h = (await today()).habits.find(x => x.id === a.id)!
    expect(h).toMatchObject({ progressText: '1 of 3 this week', goal: { target: 3, unit: 'times' }, streak: { unit: 'weeks' } })
  })

  it('built-in habits cannot be deleted', async () => {
    const water = card(await today(), 'water')
    expect(await statusOf(callRoute(`${R}/habits/[id]/index.delete.ts`, { params: { id: String(water.id) } }))).toBe(400)
  })

  it('logging a habit that is counted from data is refused', async () => {
    const steps = card(await today(), 'steps')
    expect(await statusOf(send('/habits/logs/index.post.ts', { clientId: 'x', habitId: steps.id, at: at('09:00'), utcOffsetMin: 180 }))).toBe(400)
  })

  it('plants: rename, change days and archive', async () => {
    const p = await send<PlantRow>('/plants/index.post.ts', { clientId: 'p1', name: 'Basil', everyDays: 2 })
    expect(await send<PlantRow>('/plants/index.post.ts', { clientId: 'p1', name: 'Basil', everyDays: 2 })).toMatchObject({ id: p.id })
    expect(p).toMatchObject({ lastWatered: null, dueInDays: 0 })
    await send('/plants/[id].patch.ts', { name: 'Thai basil', everyDays: 3 }, { id: String(p.id) })
    expect(await get<PlantRow[]>('/plants/index.get.ts')).toMatchObject([{ name: 'Thai basil', everyDays: 3 }])
    await callRoute(`${R}/plants/[id].delete.ts`, { params: { id: String(p.id) } })
    expect(await get<PlantRow[]>('/plants/index.get.ts')).toEqual([])
  })
})

describe('habits API after review', () => {
  it('an undo that arrives before its glass still takes the glass off', async () => {
    await send('/habits/logs/undo.post.ts', { clientId: 'u1', target: 'c1' })
    await send('/habits/logs/index.post.ts', glass('c1'))
    await send('/habits/logs/index.post.ts', glass('c2'))
    expect(card(await today(), 'water').value).toBe(250)
    expect(card(await today(), 'water').todayLogIds).toEqual(['c2'])
  })

  it('an own habit switched from N a week to chosen days needs one tick a day again', async () => {
    const a = await send<HabitCard>('/habits/index.post.ts', { clientId: 'h3', name: 'Stretch', icon: 'self_improvement', schedule: { type: 'perWeek', n: 3 } })
    await send('/habits/[id]/index.patch.ts', { schedule: { type: 'weekdays', days: [1, 3, 5] } }, { id: String(a.id) })
    await send('/habits/logs/index.post.ts', { clientId: 't1', habitId: a.id, at: new Date().toISOString(), utcOffsetMin: 180 })
    expect((await today(T)).habits.find(h => h.id === a.id)).toMatchObject({ goal: { target: 1 }, status: 'met', progressText: 'Done' })
  })

  it('a goal change queued offline and sent days later counts from the day it arrives', async () => {
    const water = card(await today(), 'water')
    const t = localDate(new Date())
    const old = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10)
    await send('/habits/[id]/goal.put.ts', { clientId: 'g9', target: 2500, fromDate: old }, { id: String(water.id) })
    expect(card(await today(t), 'water').goal.target).toBe(2500)
    expect(await statusOf(send('/habits/[id]/goal.put.ts', { target: 2500, fromDate: '2099-01-01' }, { id: String(water.id) }))).toBe(400)
  })
})

describe('what happened on a day (the calendar dialog)', () => {
  const hist = (id: number, date = T) => get<HabitHistory>('/habits/[id]/history.get.ts', { from: date, to: date, date }, { id: String(id) })

  it('water lists each glass with its time and size', async () => {
    await send('/habits/logs/index.post.ts', glass('g1', '09:12', T))
    await send('/habits/logs/index.post.ts', glass('g2', '13:05', T))
    await send('/habits/logs/undo.post.ts', { target: 'g2' })
    const water = card(await today(T), 'water')
    expect((await hist(water.id)).details).toEqual({ [T]: ['09:12 · 250 ml'] })
  })

  it('plants list the plants watered that day', async () => {
    const basil = await send<PlantRow>('/plants/index.post.ts', { clientId: 'p1', name: 'Basil', everyDays: 2 })
    await send<PlantRow>('/plants/index.post.ts', { clientId: 'p2', name: 'Fern', everyDays: 3 })
    await send('/habits/logs/index.post.ts', { clientId: 'w1', habitKey: 'plants', at: new Date().toISOString(), utcOffsetMin: 180, plantIds: [basil.id] })
    const plants = card(await today(T), 'plants')
    expect((await hist(plants.id)).details).toEqual({ [T]: ['Basil'] })
  })

  it('reading lists the books read and doom the apps', async () => {
    await upsertEvents(db, [
      { source: 'book', kind: 'reading', startAt: new Date(at('08:00', T)), endAt: new Date(at('08:42', T)), externalId: 'timer:a', data: { title: 'The Overstory' } },
      { source: 'screentime', kind: 'app', startAt: new Date(at('10:00', T)), endAt: new Date(at('10:30', T)), externalId: 'ig', data: { platform: 'android', bundleId: 'com.instagram.android' } },
    ])
    const v = await today(T)
    expect((await hist(card(v, 'reading').id)).details).toEqual({ [T]: ['The Overstory · 42 min'] })
    expect((await hist(card(v, 'doom').id)).details).toEqual({ [T]: ['Instagram · 30m'] })
  })
})
