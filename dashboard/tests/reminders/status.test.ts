import type { Db } from '../../server/db/client'
import { calendarQuiet, deviceToken, reminder } from '../../server/db/schema'
import { upsertEvents } from '../../server/events/store'
import { setSetting } from '../../server/settings/store'
import { createTestDb } from '../helpers/db'
import { callRoute } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

const T = (hm: string, date = '2026-12-01') => new Date(`${date}T${hm}:00+03:00`)
type Status = { quiet: boolean, reason: string | null, until: string | null, eyeBreaks: { on: boolean, everyMin: number, resetAwayMin: number } }
const status = async (now: Date) => {
  vi.setSystemTime(now)
  return callRoute<Status>('../../server/api/reminders/status.get.ts', { params: {}, context: { device: { id: 1, name: 'Mac' } } })
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  db = await createTestDb()
})
afterEach(() => vi.useRealTimers())

test('normal → quiet false', async () => {
  expect(await status(T('14:00'))).toEqual({ quiet: false, reason: null, until: null, eyeBreaks: { on: true, everyMin: 20, resetAwayMin: 5 } })
})

test('quiet hours → quiet true, reason quiet hours, until = wake', async () => {
  expect(await status(T('00:30', '2026-12-02'))).toMatchObject({ quiet: true, reason: 'quiet hours', until: T('09:00', '2026-12-02').toISOString() })
})

test('paused → reason paused, until tomorrow', async () => {
  await setSetting(db, 'reminders.pausedOn', '2026-12-01')
  expect(await status(T('14:00'))).toMatchObject({ quiet: true, reason: 'paused', until: T('00:00', '2026-12-02').toISOString() })
})

test('quiet event → reason quiet event, until its end', async () => {
  await upsertEvents(db, [{ source: 'calendar', kind: 'calendar', startAt: T('13:30'), endAt: T('15:00'), externalId: 'c:e1',
    data: { title: 'Meeting', allDay: false, own: true, response: 'accepted', status: 'confirmed', seriesId: null } }])
  await db.insert(calendarQuiet).values({ key: 'event:c:e1' })
  expect(await status(T('14:00'))).toMatchObject({ quiet: true, reason: 'quiet event', until: T('15:00').toISOString() })
  expect(await status(T('15:00'))).toMatchObject({ quiet: false })
})

test('eye-break settings come from Settings', async () => {
  const { DEFAULT_REMINDER_SETTINGS } = await import('../../server/reminders/settings')
  await setSetting(db, 'reminders.settings', { ...DEFAULT_REMINDER_SETTINGS, eyeBreaks: { on: false, everyMin: 30, resetAwayMin: 10 } })
  expect((await status(T('14:00'))).eyeBreaks).toEqual({ on: false, everyMin: 30, resetAwayMin: 10 })
})

test('history: last 7 days, newest first, tests left out, with the device name', async () => {
  vi.setSystemTime(T('14:00'))
  const [d] = await db.insert(deviceToken).values({ name: 'iPhone', tokenHash: 'h' }).returning()
  await db.insert(reminder).values([
    { kind: 'water', deviceTokenId: d!.id, topic: 't', title: 'Water', message: '1 of 8', sentAt: T('10:00'), outcome: 'acted', outcomeAt: T('10:01') },
    { kind: 'walk', deviceTokenId: d!.id, topic: 't', title: 'Walk', message: 'Sitting', sentAt: T('12:00') },
    { kind: 'test', deviceTokenId: d!.id, topic: 't', title: 'Test', message: 'm', sentAt: T('13:00') },
    { kind: 'water', deviceTokenId: d!.id, topic: 't', title: 'Old', message: 'm', sentAt: T('10:00', '2026-11-20') },
  ])
  const { reminders } = await callRoute<{ reminders: Record<string, unknown>[] }>('../../server/api/reminders/history.get.ts', { params: {}, query: { days: '7' } })
  expect(reminders.map(r => r.title)).toEqual(['Walk', 'Water'])
  expect(reminders[1]).toEqual({ id: expect.any(Number), kind: 'water', device: 'iPhone', title: 'Water', message: '1 of 8', sentAt: T('10:00').toISOString(), outcome: 'acted', outcomeAt: T('10:01').toISOString() })
})
