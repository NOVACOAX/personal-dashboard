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
