import { beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '../../server/db/client'
import { upsertEvents } from '../../server/events/store'
import { setSourceConfig } from '../../server/lib/sourceConfig'
import { listHabits } from '../../server/habits/store'
import { dayValues } from '../../server/habits/values'
import { buildHabitCards, buildHistory } from '../../server/habits/view'
import { createTestDb } from '../helpers/db'

let db: Db
beforeEach(async () => {
  db = await createTestDb()
})

const connect = () => setSourceConfig(db, 'chirp', { baseUrl: 'http://chirp.test', apiKey: 'cjk_a.b.c' })
let n = 0
/** A Chirp entry as the reader stores it: Nairobi wall clock in, UTC out. */
const entry = (local: string, firstLine: string, fromDashboard = false) => upsertEvents(db, [{
  source: 'chirp', kind: 'entry', externalId: String(++n), startAt: new Date(`${local}+03:00`), endAt: null,
  data: { firstLine, mood: 4, fromDashboard },
}])
const journal = async () => (await listHabits(db)).find(h => h.key === 'journal')

describe('Journaling habit', () => {
  it('appears only once Chirp is connected, once, and goes while Chirp is disconnected', async () => {
    expect((await buildHabitCards(db, '2026-12-22')).some(c => c.key === 'journal')).toBe(false)
    expect(await journal()).toBeUndefined()
    await connect()
    await buildHabitCards(db, '2026-12-22')
    const cards = await buildHabitCards(db, '2026-12-22')
    const mine = cards.filter(c => c.key === 'journal')
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ kind: 'journal', name: 'Journaling', icon: 'edit_note', goal: { target: 1, unit: 'times' } })
    expect((await listHabits(db)).filter(h => h.key === 'journal')).toHaveLength(1)
    await setSourceConfig(db, 'chirp', null)
    expect((await buildHabitCards(db, '2026-12-22')).some(c => c.key === 'journal')).toBe(false)
  })

  it('counts entries by their Nairobi day; entries sent from the dashboard do not count', async () => {
    await connect()
    await buildHabitCards(db, '2026-12-22')
    await entry('2026-12-20T23:30:00', 'Late one')
    await entry('2026-12-21T00:10:00', 'Just after midnight')
    await entry('2026-12-21T09:00:00', 'Book note', true)
    await entry('2026-12-22T08:00:00', 'Morning')
    await entry('2026-12-22T21:00:00', 'Evening')
    const v = await dayValues(db, (await journal())!, '2026-12-20', '2026-12-22')
    expect([...v].map(([d, x]) => [d, x.value])).toEqual([['2026-12-20', 1], ['2026-12-21', 1], ['2026-12-22', 2]])
  })

  it('today is Done when written, Not yet today otherwise; the streak counts days in a row; history lists first lines', async () => {
    await connect()
    await buildHabitCards(db, '2026-12-22')
    let card = (await buildHabitCards(db, '2026-12-22')).find(c => c.key === 'journal')!
    expect(card.status).toBe('open')
    expect(card.progressText).toBe('Not yet today')
    await entry('2026-12-20T07:05:00', 'Two days back')
    await entry('2026-12-21T22:15:00', 'Yesterday')
    await entry('2026-12-22T06:45:00', 'Today, first')
    await entry('2026-12-22T12:00:00', 'Today, second')
    await entry('2026-12-22T13:00:00', 'From a book', true)
    card = (await buildHabitCards(db, '2026-12-22')).find(c => c.key === 'journal')!
    expect(card).toMatchObject({ value: 2, status: 'met', progressText: 'Done' })
    expect(card.streak.current).toBe(3)
    const hist = await buildHistory(db, (await journal())!, '2026-12-10', '2026-12-22', '2026-12-22')
    // Days before the first entry are not judged: they aren't missed days.
    expect(hist.days.map(d => d.date)).toEqual(['2026-12-20', '2026-12-21', '2026-12-22'])
    expect(hist.details).toEqual({
      '2026-12-20': ['07:05 · Two days back'],
      '2026-12-21': ['22:15 · Yesterday'],
      '2026-12-22': ['06:45 · Today, first', '12:00 · Today, second'],
    })
  })
})
