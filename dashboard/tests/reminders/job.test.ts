import { eq } from 'drizzle-orm'
import type { Db } from '../../server/db/client'
import { deviceToken, presence, reminder, setting } from '../../server/db/schema'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { addLog } from '../../server/habits/logs'
import { ensureBuiltins } from '../../server/habits/store'
import { runJob } from '../../server/jobs/runner'
import { verifyAction } from '../../server/reminders/actions'
import { setDeviceKind } from '../../server/reminders/devices'
import { remindersJob } from '../../server/reminders/job'
import type { NtfyMessage } from '../../server/reminders/ntfy'
import { setSetting } from '../../server/settings/store'
import { createTestDb } from '../helpers/db'

let db: Db
const sent: NtfyMessage[] = []
let fail: Error | null = null
vi.mock('../../server/reminders/ntfy', async (orig) => {
  const real = await orig<typeof import('../../server/reminders/ntfy')>()
  return { ...real, publish: async (_c: unknown, msg: NtfyMessage) => { if (fail) throw fail; sent.push(msg); return { id: `n${sent.length}` } } }
})

const KEY = Buffer.alloc(32, 9)
const T = (hm: string, date = '2026-12-01') => new Date(`${date}T${hm}:00+03:00`)
const NOW = T('14:00')
const run = (now = NOW) => runJob(db, remindersJob, { now: () => now })
const app = (id: string, platform: 'ios' | 'android' | 'macos', s: string, e: string): NewEvent =>
  ({ source: 'screentime', kind: 'app', startAt: T(s), endAt: T(e), externalId: id, data: { platform, bundleId: 'com.x' } })

let iphone: number, android: number, mac: number
let topics: Record<string, string>
beforeEach(async () => {
  sent.length = 0
  fail = null
  vi.stubEnv('NTFY_URL', 'http://ntfy:80')
  vi.stubEnv('NTFY_TOKEN', 'tk_x')
  vi.stubEnv('REMINDER_KEY', KEY.toString('base64'))
  vi.stubEnv('APP_URLS', 'https://dash.example:10000')
  db = await createTestDb()
  await ensureBuiltins(db)
  const rows = await db.insert(deviceToken).values([{ name: 'iPhone', tokenHash: 'a' }, { name: 'Android', tokenHash: 'b' }, { name: 'MacBook', tokenHash: 'c' }]).returning()
  ;[iphone, android, mac] = rows.map(r => r.id) as [number, number, number]
  await setDeviceKind(db, iphone, 'iphone')
  await setDeviceKind(db, android, 'android')
  const { listReminderDevices } = await import('../../server/reminders/devices')
  topics = Object.fromEntries((await listReminderDevices(db)).filter(d => d.topic).map(d => [d.kind ?? d.name, d.topic!]))
  // Both phones' steps are known up to now unless a test says otherwise.
  await setSetting(db, 'app.devices', { p1: { name: 'iPhone', platform: 'ios', lastHealthAt: NOW.toISOString() }, p2: { name: 'Android', platform: 'android', lastHealthAt: NOW.toISOString() } })
})
afterEach(() => vi.unstubAllEnvs())

test('behind on water with the iPhone used 2 min ago → one publish to the iPhone topic with +1 glass and Snooze buttons whose URLs verify', async () => {
  await upsertEvents(db, [app('i1', 'ios', '13:30', '13:58')])
  const res = await run()
  expect(res.ok).toBe(true)
  expect(res.stats).toMatchObject({ due: ['water'], sent: 'water', device: 'iphone' })
  expect(sent).toHaveLength(1)
  const msg = sent[0]!
  expect(msg).toMatchObject({ topic: topics.iphone, title: 'Water', message: '0 of 8 glasses today.', priority: 3 })
  const [row] = await db.select().from(reminder)
  expect(row).toMatchObject({ kind: 'water', deviceTokenId: iphone, topic: topics.iphone, outcome: null })
  expect(row!.data).toMatchObject({ glasses: 0, goal: 8, snoozeMin: 30 })
  const [glass, snooze] = msg.actions!
  expect(glass).toMatchObject({ action: 'http', label: '+1 glass', method: 'POST', clear: true })
  expect(snooze).toMatchObject({ action: 'http', label: 'Snooze 30 min', method: 'POST', clear: true })
  for (const [b, a] of [[glass, 'glass'], [snooze, 'snooze']] as const) {
    const u = new URL(b!.url)
    expect(u.origin + u.pathname).toBe('https://dash.example:10000/api/reminders/act')
    expect(u.searchParams.get('a')).toBe(a)
    expect(verifyAction(KEY, row!.id, a, u.searchParams.get('s')!)).toBe(true)
  }
})

test('two due at once → only the higher priority is sent', async () => {
  await upsertEvents(db, [app('i1', 'ios', '12:30', '13:58')])
  const res = await run()
  expect(res.stats).toMatchObject({ due: ['water', 'walk'], sent: 'walk', device: 'iphone' })
  expect(sent).toHaveLength(1)
  expect(sent[0]!.message).toBe('Sitting 1 h 30 min. Time for a walk?')
  expect(sent[0]!.actions!.map(a => a.label)).toEqual(['Snooze 20 min'])
})

test('a second run in the same hour sends the next one due, not the same again', async () => {
  await upsertEvents(db, [app('i1', 'ios', '12:30', '13:58')])
  await run()
  const res = await run(T('14:01'))
  expect(res.stats).toMatchObject({ sent: 'water' })
  expect((res.stats as { held: Record<string, string> }).held.walk).toBe('once an hour')
})

test('(RF 5) Mac active, no Mac device → goes to the phone', async () => {
  await upsertEvents(db, [app('m1', 'macos', '13:30', '14:00'), app('a1', 'android', '13:00', '13:20')])
  const res = await run()
  expect(res.stats).toMatchObject({ sent: 'water', device: 'android' })
  expect(sent[0]!.topic).toBe(topics.android)
})

test('(RF 5) a Mac device with a topic but no kind gets nothing', async () => {
  const { ensureTopic } = await import('../../server/reminders/devices')
  const macTopic = await ensureTopic(db, mac)
  await upsertEvents(db, [app('m1', 'macos', '13:30', '14:00'), app('i1', 'ios', '13:00', '13:20')])
  await run()
  expect(sent.map(m => m.topic)).toEqual([topics.iphone])
  expect(sent[0]!.topic).not.toBe(macTopic)
})

test('the job routes past a Mac whose newest ping says listening: false', async () => {
  const { ensureTopic } = await import('../../server/reminders/devices')
  const { reminderDevice } = await import('../../server/db/schema')
  await setDeviceKind(db, mac, 'mac')
  const macTopic = await ensureTopic(db, mac)
  await db.update(reminderDevice).set({ ntfyUser: 'dev-x' }).where(eq(reminderDevice.deviceTokenId, mac))
  await upsertEvents(db, [app('i1', 'ios', '13:00', '13:20')])
  await db.insert(presence).values([
    { deviceTokenId: mac, at: T('13:59'), idleSec: 5, video: false, listening: true },
    { deviceTokenId: mac, at: new Date(NOW.getTime() - 20_000), idleSec: 5, video: false, listening: false },
  ])
  const res = await run()
  expect(res.stats).toMatchObject({ sent: 'water', device: 'iphone' })
  expect(sent.map(m => m.topic)).toEqual([topics.iphone])

  await db.delete(reminder)
  sent.length = 0
  await db.insert(presence).values({ deviceTokenId: mac, at: new Date(NOW.getTime() - 5_000), idleSec: 5, video: false, listening: true })
  const again = await run()
  expect(again.stats).toMatchObject({ sent: 'water', device: 'mac' })
  expect(sent.map(m => m.topic)).toEqual([macTopic])
})

test('(RF 4) nothing used for an hour → no publish, stats say no device', async () => {
  await upsertEvents(db, [app('i1', 'ios', '12:00', '13:00')])
  const res = await run()
  expect(res.ok).toBe(true)
  expect(sent).toHaveLength(0)
  expect(res.stats).toMatchObject({ due: ['water'], held: { water: 'no device' } })
  expect(await db.select().from(reminder)).toHaveLength(0)
})

test('(RF 1) stale Android steps: no walk, water still goes', async () => {
  await setSetting(db, 'app.devices', { p2: { name: 'Android', platform: 'android', lastHealthAt: T('12:55').toISOString() } })
  await upsertEvents(db, [app('a1', 'android', '13:00', '14:00')])
  const res = await run()
  expect(res.stats).toMatchObject({ due: ['water'], sent: 'water', device: 'android' })
})

test('ntfy down → row failed, job ok', async () => {
  const { NtfyError } = await import('../../server/reminders/ntfy')
  fail = new NtfyError('ntfy unreachable')
  await upsertEvents(db, [app('i1', 'ios', '13:30', '13:58')])
  const res = await run()
  expect(res.ok).toBe(true)
  expect(res.stats).toMatchObject({ sent: 'water', failed: 'ntfy unreachable' })
  const [row] = await db.select().from(reminder)
  expect(row!.outcome).toBe('failed')
})

test('water reminder, glass logged in Hearth 10 min later → cleared', async () => {
  const [r] = await db.insert(reminder).values({ kind: 'water', deviceTokenId: iphone, topic: 't', title: 'Water', message: 'm', sentAt: T('13:00') }).returning()
  await addLog(db, { habitKey: 'water', clientId: 'hearth-1', at: T('13:10').toISOString() })
  await run(T('13:20'))
  const [row] = await db.select().from(reminder).where(eq(reminder.id, r!.id))
  expect(row!.outcome).toBe('cleared')
})

test('walk reminder, sitting spell restarted after it → cleared', async () => {
  const [r] = await db.insert(reminder).values({ kind: 'walk', deviceTokenId: iphone, topic: 't', title: 'Walk', message: 'm', sentAt: T('13:00') }).returning()
  await upsertEvents(db, [app('m1', 'macos', '11:00', '12:59'), app('m2', 'macos', '13:15', '13:40')])
  await run(T('13:40'))
  expect((await db.select().from(reminder).where(eq(reminder.id, r!.id)))[0]!.outcome).toBe('cleared')
})

test('untouched for 61 min → ignored', async () => {
  const [r] = await db.insert(reminder).values({ kind: 'walk', deviceTokenId: iphone, topic: 't', title: 'Walk', message: 'm', sentAt: T('12:59') }).returning()
  const [t] = await db.insert(reminder).values({ kind: 'test', deviceTokenId: iphone, topic: 't', title: 'Test', message: 'm', sentAt: T('12:00') }).returning()
  await run()
  expect((await db.select().from(reminder).where(eq(reminder.id, r!.id)))[0]!.outcome).toBe('ignored')
  expect((await db.select().from(reminder).where(eq(reminder.id, t!.id)))[0]!.outcome).toBeNull()
})

test('paused today → nothing sent, stats say paused', async () => {
  await setSetting(db, 'reminders.pausedOn', '2026-12-01')
  await upsertEvents(db, [app('i1', 'ios', '13:30', '13:58')])
  const res = await run()
  expect(sent).toHaveLength(0)
  expect(res.stats).toMatchObject({ held: { water: 'paused' } })
})

test('prune keeps 1-day-old presence, drops 3-day-old', async () => {
  const at3 = T('03:00')
  await db.insert(presence).values([
    { deviceTokenId: iphone, at: new Date(at3.getTime() - 86_400_000), idleSec: 0, video: false },
    { deviceTokenId: iphone, at: new Date(at3.getTime() - 3 * 86_400_000), idleSec: 0, video: false },
  ])
  await db.insert(reminder).values([
    { kind: 'water', topic: 't', title: 'old', message: 'm', sentAt: new Date(at3.getTime() - 366 * 86_400_000), outcome: 'ignored' },
    { kind: 'water', topic: 't', title: 'young', message: 'm', sentAt: new Date(at3.getTime() - 300 * 86_400_000), outcome: 'ignored' },
  ])
  await run(at3)
  expect(await db.select().from(presence)).toHaveLength(1)
  expect((await db.select().from(reminder)).map(r => r.title)).toEqual(['young'])
  // Once a day: a second run that day prunes nothing more.
  await db.insert(presence).values({ deviceTokenId: iphone, at: new Date(at3.getTime() - 3 * 86_400_000), idleSec: 0, video: false })
  await run(T('03:01'))
  expect(await db.select().from(presence)).toHaveLength(2)
})

test('not set up → notSetUp, nothing read', async () => {
  vi.stubEnv('NTFY_TOKEN', '')
  const res = await run()
  expect(res).toMatchObject({ ok: true, stats: { notSetUp: true } })
})

test('quiet hours: only afterBed, with use in the last 5 min', async () => {
  await upsertEvents(db, [app('i1', 'ios', '00:20', '00:39', ), ].map(e => ({ ...e, startAt: T('00:20', '2026-12-02'), endAt: T('00:39', '2026-12-02') })))
  const res = await run(T('00:40', '2026-12-02'))
  expect(res.stats).toMatchObject({ sent: 'afterBed', device: 'iphone' })
  expect(sent[0]!.message).toBe("It's 00:40. Time to sleep.")
  void setting
})

test('steps uploaded just now may still miss the last minutes: phone use up to the upload is not confirmed', async () => {
  await setSetting(db, 'app.devices', { p2: { name: 'Android', platform: 'android', lastHealthAt: NOW.toISOString() } })
  await upsertEvents(db, [app('a1', 'android', '12:30', '13:59')])
  const res = await run()
  expect((res.stats as { due: string[] }).due).not.toContain('walk')
})
