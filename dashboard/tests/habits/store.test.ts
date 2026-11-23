import { beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from '../helpers/db'
import type { Db } from '../../server/db/client'
import { habitGoal } from '../../server/db/schema'
import { setSetting } from '../../server/settings/store'
import { ensureBuiltins, goalOn, listHabits, once, setGoal } from '../../server/habits/store'

let db: Db
beforeEach(async () => { db = await createTestDb() })

describe('habit store', () => {
  it('creates the built-in habits once', async () => {
    await ensureBuiltins(db); await ensureBuiltins(db)
    expect((await listHabits(db)).map(h => h.key).sort()).toEqual(['doom', 'plants', 'reading', 'steps', 'water'])
  })

  it('built-ins get the spec\'s default goals', async () => {
    await ensureBuiltins(db)
    const goals = Object.fromEntries((await listHabits(db)).map(h => [h.key, goalOn(h.goals, '2026-11-23')]))
    expect(goals).toEqual({ water: 2000, plants: 1, steps: 8000, reading: 20, doom: 60 })
  })

  it('the doom goal starts at the existing limit', async () => {
    await setSetting(db, 'screentime.doomLimitMin', 45); await ensureBuiltins(db)
    const doom = (await listHabits(db)).find(h => h.key === 'doom')!
    expect(goalOn(doom.goals, '2026-11-23')).toBe(45)
  })

  it('a goal applies from its day on', () => {
    const g = [{ fromDate: '2000-01-01', target: 2000 }, { fromDate: '2026-11-23', target: 2500 }]
    expect(goalOn(g, '2026-11-22')).toBe(2000); expect(goalOn(g, '2026-11-23')).toBe(2500); expect(goalOn(g, '2026-12-01')).toBe(2500)
  })

  it('goals given out of order still pick the latest one on or before the day', () => {
    const g = [{ fromDate: '2026-11-23', target: 2500 }, { fromDate: '2000-01-01', target: 2000 }]
    expect(goalOn(g, '2026-11-22')).toBe(2000); expect(goalOn(g, '2026-11-24')).toBe(2500)
  })

  it('changing a goal twice on one day keeps one row', async () => {
    await ensureBuiltins(db)
    const water = (await listHabits(db)).find(h => h.key === 'water')!
    await setGoal(db, water.id, 2500, '2026-11-23'); await setGoal(db, water.id, 3000, '2026-11-23')
    const rows = await db.select().from(habitGoal).where(eq(habitGoal.habitId, water.id))
    expect(rows.map(r => [r.fromDate, r.target]).sort()).toEqual([['2000-01-01', 2000], ['2026-11-23', 3000]])
  })

  it('once() runs an action once per client id', async () => {
    let n = 0; const f = async () => ({ n: ++n })
    expect(await once(db, 'c1', 'test', f)).toEqual({ n: 1 })
    expect(await once(db, 'c1', 'test', f)).toEqual({ n: 1 })
    expect(n).toBe(1)
  })

  it('once() without a client id just runs', async () => {
    let n = 0; const f = async () => ++n
    await once(db, undefined, 'test', f); await once(db, undefined, 'test', f)
    expect(n).toBe(2)
  })

  it('once() does not store a failed action, so a retry runs again', async () => {
    let n = 0
    await expect(once(db, 'c2', 'test', async () => { n++; throw new Error('boom') })).rejects.toThrow('boom')
    expect(await once(db, 'c2', 'test', async () => ++n)).toBe(2)
  })
})
