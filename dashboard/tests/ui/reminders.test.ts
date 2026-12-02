import { lastTestLine, type RecentReminder } from '../../app/utils/reminders'

const r = (o: Partial<RecentReminder>): RecentReminder => ({
  id: 1, kind: 'test', deviceTokenId: 7, title: 'Test reminder', sentAt: '2026-11-30T11:05:00Z', outcome: null, outcomeAt: null, error: null, ...o,
})

test('no test sent to this device yet', () => {
  expect(lastTestLine([r({ deviceTokenId: 8 })], 7)).toBeNull()
  expect(lastTestLine([], 7)).toBeNull()
})

test('sent, tapped and failed, in Nairobi time', () => {
  expect(lastTestLine([r({})], 7)).toEqual({ text: 'Sent 14:05', tone: 'plain' })
  expect(lastTestLine([r({ outcome: 'acted', outcomeAt: '2026-11-30T11:06:30Z' })], 7)).toEqual({ text: 'Tapped 14:06', tone: 'good' })
  expect(lastTestLine([r({ outcome: 'failed', error: 'ntfy unreachable' })], 7)).toEqual({ text: 'Failed: ntfy unreachable', tone: 'bad' })
  expect(lastTestLine([r({ outcome: 'failed' })], 7)).toEqual({ text: 'Failed', tone: 'bad' })
})

test('the newest test for the device wins; other kinds are ignored', () => {
  const list = [r({ id: 3, kind: 'overnight', sentAt: '2026-11-30T12:00:00Z' }), r({ id: 2, sentAt: '2026-11-30T11:30:00Z' }), r({ id: 1, outcome: 'acted', outcomeAt: '2026-11-30T11:06:00Z' })]
  expect(lastTestLine(list, 7)).toEqual({ text: 'Sent 14:30', tone: 'plain' })
})

describe('Settings › Reminders helpers (build 2)', async () => {
  const { outcomeLabel, sameEveryNight, settingsErrors, NIGHT_NAMES } = await import('../../app/utils/reminders')

  test('outcome labels', () => {
    expect(['acted', 'snoozed', 'ignored', 'cleared', 'failed', null].map(o => outcomeLabel(o as never))).toEqual(['Tapped', 'Snoozed', 'Ignored', 'Cleared', 'Failed', 'Sent'])
  })

  test('same every night copies Monday to every night', () => {
    const n = (bed: string) => ({ bed, wake: '09:00', stopWork: '23:00' })
    const nights = { 1: n('23:30'), 2: n('00:00'), 3: n('00:00'), 4: n('00:00'), 5: n('01:00'), 6: n('01:00'), 7: n('00:00') }
    const out = sameEveryNight(nights)
    expect(Object.values(out).map(x => x.bed)).toEqual(Array(7).fill('23:30'))
    out[2].bed = '22:00'
    expect(out[3].bed).toBe('23:30')
  })

  test('night names', () => {
    expect(NIGHT_NAMES).toEqual(['Monday night', 'Tuesday night', 'Wednesday night', 'Thursday night', 'Friday night', 'Saturday night', 'Sunday night'])
  })

  test('settings errors by field, from the 400 message', () => {
    expect(settingsErrors('Bad reminder settings: nights.3.bed: Use HH:MM, 00:00 to 23:59; water.gapMin: Too small: expected number to be >=15'))
      .toEqual({ 'nights.3.bed': 'Use HH:MM, 00:00 to 23:59', 'water.gapMin': 'Too small: expected number to be >=15' })
    expect(settingsErrors('Something else')).toEqual({})
  })
})

describe('the Mac row says whether Hearth is listening (build 3)', async () => {
  const { listeningLine } = await import('../../app/utils/reminders')
  const NOW = new Date('2026-12-02T11:06:00Z') // 14:06 Nairobi
  const d = (o: Partial<{ kind: 'mac' | 'iphone' | 'android' | null, lastPingAt: string | null, listening: boolean | null }>) =>
    ({ kind: 'mac' as const, lastPingAt: null, listening: null, ...o })

  test('listening: a ping under 2 min old that says listening', () => {
    expect(listeningLine(d({ lastPingAt: '2026-12-02T11:05:00Z', listening: true }), NOW)).toEqual({ text: 'Listening · 14:05', tone: 'good' })
  })
  test('not listening: the newest ping says false, or is old', () => {
    expect(listeningLine(d({ lastPingAt: '2026-12-02T11:05:00Z', listening: false }), NOW)).toEqual({ text: 'Not listening · last heard 14:05', tone: 'bad' })
    expect(listeningLine(d({ lastPingAt: '2026-12-02T10:10:00Z', listening: true }), NOW)).toEqual({ text: 'Not listening · last heard 13:10', tone: 'bad' })
  })
  test('never pinged; phones get no line', () => {
    expect(listeningLine(d({}), NOW)).toEqual({ text: "Hearth hasn't checked in", tone: 'plain' })
    expect(listeningLine(d({ kind: 'iphone', lastPingAt: '2026-12-02T11:05:00Z' }), NOW)).toBeNull()
  })
})
