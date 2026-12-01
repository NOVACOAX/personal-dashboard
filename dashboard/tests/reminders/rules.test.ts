import { nightPlan } from '../../server/reminders/night'
import { type RuleContext, RULES, ago, rules } from '../../server/reminders/rules'
import { DEFAULT_REMINDER_SETTINGS as S } from '../../server/reminders/settings'

// Tue 2026-12-01, wake 09:00 / bed Wed 00:00 (defaults). Today's wake (Monday's night) is Tue 09:00.
const T = (hm: string, date = '2026-12-01') => new Date(`${date}T${hm}:00+03:00`)
const base = (now: Date, o: Partial<RuleContext> = {}): RuleContext => ({
  now,
  settings: S,
  night: nightPlan(S, '2026-12-01', null),
  dayStart: T('09:00'),
  water: { glasses: 8, goal: 8, lastAt: null },
  sitting: null,
  doom: { minutes: 0, limitMin: 60 },
  reading: { minutes: 30, goalMin: 20, now: false },
  codingLastAt: null,
  anyUseWithin5Min: false,
  sentToday: [],
  quietEventNow: null,
  paused: false,
  ...o,
})
const sent = (kind: RuleContext['sentToday'][number]['kind'], hm: string, o: Partial<RuleContext['sentToday'][number]> = {}) =>
  ({ kind, sentAt: T(hm), outcome: null, snoozeUntil: null, ...o })

test('ago: 90 → 1 h 30 min, 120 → 2 h, 45 → 45 min', () => {
  expect(ago(90)).toBe('1 h 30 min')
  expect(ago(120)).toBe('2 h')
  expect(ago(45)).toBe('45 min')
  expect(ago(0)).toBe('0 min')
})

test('every rule is in RULES', () => {
  expect(RULES).toHaveLength(8)
})

describe('water', () => {
  test('at 13:00 with 1 of 8, last 10:30 → fires', () => {
    const d = rules.water(base(T('13:00'), { water: { glasses: 1, goal: 8, lastAt: T('10:30') } }))!
    expect(d).toMatchObject({ kind: 'water', title: 'Water', message: '1 of 8 glasses, last one 2 h 30 min ago.', buttons: ['glass', 'snooze'], snoozeMin: 30 })
    expect(d.data).toMatchObject({ glasses: 1, goal: 8 })
  })
  test('none yet today', () => {
    expect(rules.water(base(T('13:00'), { water: { glasses: 0, goal: 8, lastAt: null } }))!.message).toBe('0 of 8 glasses today.')
  })
  test('on pace → null', () => {
    // 13:00: 4 of the 14 h pace span gone → 2 expected.
    expect(rules.water(base(T('13:00'), { water: { glasses: 2, goal: 8, lastAt: T('10:00') } }))).toBeNull()
  })
  test('goal met → null', () => {
    expect(rules.water(base(T('22:00'), { water: { glasses: 8, goal: 8, lastAt: T('12:00') } }))).toBeNull()
  })
  test('behind but last glass 60 min ago → null', () => {
    expect(rules.water(base(T('16:00'), { water: { glasses: 1, goal: 8, lastAt: T('15:00') } }))).toBeNull()
  })
  test('none today, under 90 min after wake → null', () => {
    expect(rules.water(base(T('10:20'), { water: { glasses: 0, goal: 8, lastAt: null } }))).toBeNull()
  })
})

describe('walk', () => {
  test('55 min confirmed → "Sitting 55 min. Time for a walk?"', () => {
    const d = rules.walk(base(T('14:00'), { sitting: { since: T('13:05'), minutes: 55, confirmed: true } }))!
    expect(d).toMatchObject({ kind: 'walk', title: 'Walk', message: 'Sitting 55 min. Time for a walk?', buttons: ['snooze'], snoozeMin: 20 })
  })
  test('(RF 1) 70 min unconfirmed → null', () => {
    expect(rules.walk(base(T('14:00'), { sitting: { since: T('12:50'), minutes: 70, confirmed: false } }))).toBeNull()
  })
  test('45 min → null', () => {
    expect(rules.walk(base(T('14:00'), { sitting: { since: T('13:15'), minutes: 45, confirmed: true } }))).toBeNull()
  })
})

describe('doom', () => {
  test('doom 41 → doom40', () => {
    const c = base(T('15:00'), { doom: { minutes: 41, limitMin: 60 } })
    expect(rules.doom40(c)).toMatchObject({ kind: 'doom40', message: 'Doom-scrolling 41 min today.', buttons: [] })
    expect(rules.doomLimit(c)).toBeNull()
  })
  test('doom 61 with doom40 sent → doomLimit', () => {
    const c = base(T('15:00'), { doom: { minutes: 61, limitMin: 60 }, sentToday: [sent('doom40', '13:00')] })
    expect(rules.doomLimit(c)).toMatchObject({ kind: 'doomLimit', message: 'Doom-scrolling 1 h today, your limit.' })
    expect(rules.doom40(c)).toBeNull()
  })
  test('doom 65 with neither sent → only doomLimit', () => {
    const c = base(T('15:00'), { doom: { minutes: 65, limitMin: 60 } })
    expect(rules.doom40(c)).toBeNull()
    expect(rules.doomLimit(c)).not.toBeNull()
  })
  test('once a day each', () => {
    expect(rules.doomLimit(base(T('15:00'), { doom: { minutes: 90, limitMin: 60 }, sentToday: [sent('doomLimit', '12:00')] }))).toBeNull()
    expect(rules.doom40(base(T('15:00'), { doom: { minutes: 50, limitMin: 60 }, sentToday: [sent('doom40', '12:00')] }))).toBeNull()
  })
})

describe('reading', () => {
  const r = (now: Date, o: Partial<RuleContext> = {}) => rules.reading(base(now, { reading: { minutes: 12, goalMin: 20, now: false }, ...o }))
  test('21:05, 12 of 20, not reading → fires', () => {
    expect(r(T('21:05'))).toMatchObject({ kind: 'reading', title: 'Reading', message: '12 of 20 min read today.', buttons: [] })
  })
  test('before 21:00 → null', () => { expect(r(T('20:55'))).toBeNull() })
  test('reading now → null', () => { expect(r(T('21:05'), { reading: { minutes: 12, goalMin: 20, now: true } })).toBeNull() })
  test('goal met → null', () => { expect(r(T('21:05'), { reading: { minutes: 20, goalMin: 20, now: false } })).toBeNull() })
  test('second at least 60 min after the first', () => {
    expect(r(T('21:50'), { sentToday: [sent('reading', '21:00')] })).toBeNull()
    expect(r(T('22:00'), { sentToday: [sent('reading', '21:00')] })).not.toBeNull()
  })
  test('third time → null', () => {
    expect(r(T('23:00'), { sentToday: [sent('reading', '21:00'), sent('reading', '22:00')] })).toBeNull()
  })
  test('not from wind-down on', () => { expect(r(T('23:30'))).toBeNull() })
})

describe('stopWork', () => {
  test('23:01 coding 5 min ago → fires', () => {
    expect(rules.stopWork(base(T('23:01'), { codingLastAt: T('22:56') }))).toMatchObject({ kind: 'stopWork', title: 'Stop work', message: "It's 23:00. Time to wrap up.", buttons: [] })
  })
  test('coding 40 min ago → null', () => {
    expect(rules.stopWork(base(T('23:01'), { codingLastAt: T('22:21') }))).toBeNull()
  })
  test('before stop work → null', () => {
    expect(rules.stopWork(base(T('22:59'), { codingLastAt: T('22:58') }))).toBeNull()
  })
  test('follow-up at 23:31, not at 23:20, never a third', () => {
    const one = [sent('stopWork', '23:00')]
    expect(rules.stopWork(base(T('23:20'), { codingLastAt: T('23:19'), sentToday: one }))).toBeNull()
    expect(rules.stopWork(base(T('23:31'), { codingLastAt: T('23:30'), sentToday: one }))!.message).toBe("It's 23:31. Time to wrap up.")
    expect(rules.stopWork(base(T('23:59'), { codingLastAt: T('23:58'), sentToday: [...one, sent('stopWork', '23:31')] }))).toBeNull()
  })
  test('uses the shifted time', () => {
    const night = nightPlan(S, '2026-12-01', { start: T('08:00', '2026-12-02'), title: 'Dentist' })
    expect(rules.stopWork(base(T('22:01'), { night, codingLastAt: T('22:00') }))!.message).toBe("It's 22:00. Time to wrap up.")
  })
})

describe('sleep', () => {
  test('windDown at 23:30, once, before bed', () => {
    expect(rules.windDown(base(T('23:30')))).toMatchObject({ kind: 'windDown', title: 'Wind down', message: 'Bed at 00:00. Time to wind down.' })
    expect(rules.windDown(base(T('23:29')))).toBeNull()
    expect(rules.windDown(base(T('23:40'), { sentToday: [sent('windDown', '23:30')] }))).toBeNull()
    expect(rules.windDown(base(T('00:05', '2026-12-02')))).toBeNull()
  })
  test('windDown with early names the event', () => {
    const night = nightPlan(S, '2026-12-01', { start: T('08:00', '2026-12-02'), title: 'Dentist' })
    expect(rules.windDown(base(T('22:30'), { night }))!.message).toBe('Bed at 23:00. Early start: 08:00 Dentist.')
  })
  test('afterBed only with use in the last 5 min', () => {
    const now = T('00:31', '2026-12-02')
    expect(rules.afterBed(base(now, { anyUseWithin5Min: false }))).toBeNull()
    expect(rules.afterBed(base(now, { anyUseWithin5Min: true }))).toMatchObject({ kind: 'afterBed', title: 'Sleep', message: "It's 00:31. Time to sleep." })
    expect(rules.afterBed(base(T('00:20', '2026-12-02'), { anyUseWithin5Min: true }))).toBeNull()
    expect(rules.afterBed(base(now, { anyUseWithin5Min: true, sentToday: [sent('afterBed', '00:30', { sentAt: T('00:30', '2026-12-02') })] }))).toBeNull()
  })
})

describe('review fixes', () => {
  test('no doom reminder without a doom limit (habit archived)', () => {
    expect(rules.doomLimit(base(T('09:30'), { doom: { minutes: 0, limitMin: 0 } }))).toBeNull()
    expect(rules.doom40(base(T('15:00'), { doom: { minutes: 50, limitMin: 0 } }))).toBeNull()
  })
  test('a failed send does not use up a once-a-day reminder', () => {
    expect(rules.windDown(base(T('23:35'), { sentToday: [sent('windDown', '23:30', { outcome: 'failed' })] }))).not.toBeNull()
    expect(rules.reading(base(T('21:10'), { reading: { minutes: 0, goalMin: 20, now: false }, sentToday: [sent('reading', '21:00', { outcome: 'failed' })] }))).not.toBeNull()
  })
})
