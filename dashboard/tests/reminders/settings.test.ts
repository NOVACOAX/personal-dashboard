import type { Db } from '../../server/db/client'
import { DEFAULT_REMINDER_SETTINGS, getReminderSettings, pausedToday, saveReminderSettings } from '../../server/reminders/settings'
import { setSetting } from '../../server/settings/store'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))
beforeEach(async () => { db = await createTestDb() })

test('defaults when unset', async () => {
  const st = await getReminderSettings(db)
  expect(st).toEqual(DEFAULT_REMINDER_SETTINGS)
  expect(st.nights[1]).toEqual({ bed: '00:00', wake: '09:00', stopWork: '23:00' })
  expect(st.water).toEqual({ on: true, gapMin: 90, snoozeMin: 30 })
  expect(st.walk).toEqual({ on: true, sittingMin: 50, snoozeMin: 20 })
  expect(st.doom).toEqual({ on: true, warnMin: 40 })
  expect(st.reading).toEqual({ on: true, at: '21:00' })
  expect(st.stopWork).toEqual({ on: true })
  expect(st.sleep).toEqual({ on: true, windDownMin: 30, afterBedMin: 30 })
  expect(st.eyeBreaks).toEqual({ on: true, everyMin: 20, resetAwayMin: 5 })
  expect(st.earlyStartLeadMin).toBe(60)
})

test('invalid stored value falls back to defaults', async () => {
  await setSetting(db, 'reminders.settings', { water: { on: 'yes' } })
  expect(await getReminderSettings(db)).toEqual(DEFAULT_REMINDER_SETTINGS)
})

test('a stored value missing newer fields gets their defaults', async () => {
  await setSetting(db, 'reminders.settings', { water: { on: false, gapMin: 120, snoozeMin: 30 } })
  const st = await getReminderSettings(db)
  expect(st.water).toEqual({ on: false, gapMin: 120, snoozeMin: 30 })
  expect(st.walk).toEqual(DEFAULT_REMINDER_SETTINGS.walk)
})

test('save then get round-trips', async () => {
  const next = { ...DEFAULT_REMINDER_SETTINGS, reading: { on: false, at: '20:30' } }
  await saveReminderSettings(db, next)
  expect(await getReminderSettings(db)).toEqual(next)
})

test('PUT rejects bed \'25:00\' with 400', async () => {
  const bad = { ...DEFAULT_REMINDER_SETTINGS, nights: { ...DEFAULT_REMINDER_SETTINGS.nights, 3: { bed: '25:00', wake: '09:00', stopWork: '23:00' } } }
  expect(await statusOf(callRoute('../../server/api/reminders/settings.put.ts', { params: {}, body: bad }))).toBe(400)
  const ok = await callRoute<{ settings: unknown }>('../../server/api/reminders/settings.put.ts', { params: {}, body: { ...DEFAULT_REMINDER_SETTINGS, earlyStartLeadMin: 45 } })
  expect(ok.settings).toMatchObject({ earlyStartLeadMin: 45 })
  const got = await callRoute<{ settings: { earlyStartLeadMin: number }, paused: boolean }>('../../server/api/reminders/settings.get.ts', { params: {} })
  expect(got).toMatchObject({ settings: { earlyStartLeadMin: 45 }, paused: false })
})

test('pause today, then the next day not paused', async () => {
  vi.useFakeTimers({ now: new Date('2026-12-01T20:00:00+03:00'), toFake: ['Date'] })
  try {
    await callRoute('../../server/api/reminders/pause.post.ts', { params: {}, body: { paused: true } })
    expect(await pausedToday(db, new Date('2026-12-01T23:59:00+03:00'))).toBe(true)
    expect(await pausedToday(db, new Date('2026-12-02T00:01:00+03:00'))).toBe(false)
    await callRoute('../../server/api/reminders/pause.post.ts', { params: {}, body: { paused: false } })
    expect(await pausedToday(db, new Date('2026-12-01T23:59:00+03:00'))).toBe(false)
  } finally { vi.useRealTimers() }
})
