import { gate } from '../../server/reminders/gate'
import { nightPlan } from '../../server/reminders/night'
import type { Due, ReminderKind, RuleContext } from '../../server/reminders/rules'
import { DEFAULT_REMINDER_SETTINGS as S } from '../../server/reminders/settings'

const T = (hm: string, date = '2026-12-01') => new Date(`${date}T${hm}:00+03:00`)
const ctx = (now: Date, o: Partial<RuleContext> = {}): RuleContext => ({
  now, settings: S, night: nightPlan(S, '2026-12-01', null), dayStart: T('09:00'),
  water: { glasses: 0, goal: 8, lastAt: null }, sitting: null, doom: { minutes: 0, limitMin: 60 },
  reading: { minutes: 0, goalMin: 20, now: false }, codingLastAt: null, anyUseWithin5Min: true,
  sentToday: [], quietEventNow: null, paused: false, ...o,
})
const due = (kind: ReminderKind): Due => ({ kind, title: 't', message: 'm', buttons: [], data: {} })
const sent = (kind: ReminderKind, at: Date, o: Partial<RuleContext['sentToday'][number]> = {}) => ({ kind, sentAt: at, outcome: null, snoozeUntil: null, ...o })

test('paused blocks all', () => {
  for (const k of ['water', 'afterBed', 'windDown'] as const) expect(gate(due(k), ctx(T('14:00'), { paused: true }))).toEqual({ send: false, reason: 'paused' })
})

test('quiet hours block water but pass afterBed', () => {
  const c = ctx(T('00:40', '2026-12-02'))
  expect(gate(due('water'), c)).toEqual({ send: false, reason: 'quiet hours' })
  expect(gate(due('stopWork'), c)).toEqual({ send: false, reason: 'quiet hours' })
  expect(gate(due('afterBed'), c)).toEqual({ send: true })
})

test('quiet event holds walk, passes reading', () => {
  const c = ctx(T('21:10'), { quietEventNow: { title: 'Dinner', end: T('22:00') } })
  for (const k of ['water', 'walk', 'doom40', 'doomLimit'] as const) expect(gate(due(k), c)).toEqual({ send: false, reason: 'quiet event' })
  expect(gate(due('reading'), c)).toEqual({ send: true })
  expect(gate(due('stopWork'), c)).toEqual({ send: true })
})

test('snoozed until 14:30 holds walk at 14:20, passes at 14:31', () => {
  const s = [sent('walk', T('13:30'), { outcome: 'snoozed', snoozeUntil: T('14:30') })]
  expect(gate(due('walk'), ctx(T('14:20'), { sentToday: s }))).toEqual({ send: false, reason: 'snoozed' })
  expect(gate(due('walk'), ctx(T('14:31'), { sentToday: s }))).toEqual({ send: true })
})

test('second water within 60 min blocked', () => {
  const s = [sent('water', T('13:30'))]
  expect(gate(due('water'), ctx(T('14:20'), { sentToday: s }))).toEqual({ send: false, reason: 'once an hour' })
  expect(gate(due('water'), ctx(T('14:30'), { sentToday: s }))).toEqual({ send: true })
  expect(gate(due('walk'), ctx(T('14:20'), { sentToday: s }))).toEqual({ send: true })
})

test('two ignored water → next needs 120 min', () => {
  const s = [sent('water', T('11:00'), { outcome: 'ignored' }), sent('water', T('13:00'), { outcome: 'ignored' })]
  expect(gate(due('water'), ctx(T('14:30'), { sentToday: s }))).toEqual({ send: false, reason: 'backing off' })
  expect(gate(due('water'), ctx(T('15:00'), { sentToday: s }))).toEqual({ send: true })
})

test('back-off counts only ignored ones back to back, capped at 180 min', () => {
  const acted = [sent('water', T('10:00'), { outcome: 'ignored' }), sent('water', T('11:00'), { outcome: 'acted' }), sent('water', T('13:00'), { outcome: 'ignored' })]
  expect(gate(due('water'), ctx(T('14:00'), { sentToday: acted }))).toEqual({ send: true })
  const many = [10, 11, 12, 13, 14].map(h => sent('water', T(`${h}:00`), { outcome: 'ignored' }))
  expect(gate(due('water'), ctx(T('16:59'), { sentToday: many }))).toEqual({ send: false, reason: 'backing off' })
  expect(gate(due('water'), ctx(T('17:00'), { sentToday: many }))).toEqual({ send: true })
})

test('the stop-work follow-up 30 min later is not held by once an hour', () => {
  expect(gate(due('stopWork'), ctx(T('23:31'), { sentToday: [sent('stopWork', T('23:00'))] }))).toEqual({ send: true })
})

test('off switch blocks', () => {
  const off = { ...S, water: { ...S.water, on: false }, doom: { ...S.doom, on: false }, sleep: { ...S.sleep, on: false } }
  expect(gate(due('water'), ctx(T('14:00'), { settings: off }))).toEqual({ send: false, reason: 'off' })
  expect(gate(due('doomLimit'), ctx(T('14:00'), { settings: off }))).toEqual({ send: false, reason: 'off' })
  expect(gate(due('windDown'), ctx(T('23:30'), { settings: off }))).toEqual({ send: false, reason: 'off' })
  expect(gate(due('walk'), ctx(T('14:00'), { settings: off }))).toEqual({ send: true })
})

describe('review fixes', () => {
  test('a snooze ends when it says: walk snoozed 13:31 for 20 min goes again at 13:51', () => {
    const s = [sent('walk', T('13:30'), { outcome: 'snoozed', snoozeUntil: T('13:51') })]
    expect(gate(due('walk'), ctx(T('13:50'), { sentToday: s }))).toEqual({ send: false, reason: 'snoozed' })
    expect(gate(due('walk'), ctx(T('13:51'), { sentToday: s }))).toEqual({ send: true })
  })
  test('a failed send is retried after 10 min, not an hour', () => {
    const s = [sent('water', T('13:30'), { outcome: 'failed' })]
    expect(gate(due('water'), ctx(T('13:35'), { sentToday: s }))).toEqual({ send: false, reason: 'retry wait' })
    expect(gate(due('water'), ctx(T('13:40'), { sentToday: s }))).toEqual({ send: true })
  })
})
