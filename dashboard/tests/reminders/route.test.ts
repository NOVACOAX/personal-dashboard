import type { ReminderDevice } from '../../server/reminders/devices'
import { pickDevice } from '../../server/reminders/route'

const NOW = new Date('2026-12-01T14:00:00+03:00')
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000)
const dev = (id: number, kind: ReminderDevice['kind'], topic: string | null = `pd-${id}`, lastUsedAt: string | null = null, subscribed = true): ReminderDevice =>
  ({ deviceTokenId: id, name: `d${id}`, topic, kind, lastUsedAt, subscribed })
const MAC = dev(1, 'mac')
const IPHONE = dev(2, 'iphone')
const ANDROID = dev(3, 'android')
const all = [MAC, IPHONE, ANDROID]

test('Mac used 1 min ago → Mac', () => {
  expect(pickDevice({ mac: ago(1), iphone: ago(0) }, all, NOW, true)).toBe(MAC)
})

test('a Mac in use but not listening gets nothing; the phone used last does', () => {
  expect(pickDevice({ mac: ago(0.5), iphone: ago(4), android: ago(9) }, all, NOW, false)).toBe(IPHONE)
  expect(pickDevice({ mac: ago(0.5), iphone: ago(4), android: ago(9) }, all, NOW, true)).toBe(MAC)
})

test('Mac used 3 min ago → the phone used last', () => {
  expect(pickDevice({ mac: ago(3), android: ago(10) }, all, NOW, true)).toBe(ANDROID)
})

test('(RF 5) Mac used 1 min ago but has no device → the phone used last', () => {
  expect(pickDevice({ mac: ago(1), android: ago(30), iphone: ago(40) }, [IPHONE, ANDROID], NOW, true)).toBe(ANDROID)
  expect(pickDevice({ mac: ago(1), android: ago(30) }, [dev(1, null), IPHONE, ANDROID], NOW, true)).toBe(ANDROID)
  expect(pickDevice({ mac: ago(1), android: ago(30) }, [dev(1, 'mac', null), IPHONE, ANDROID], NOW, true)).toBe(ANDROID)
})

test('(RF 5) a phone without a topic is skipped for the next', () => {
  expect(pickDevice({ iphone: ago(2), android: ago(30) }, [dev(2, 'iphone', null), ANDROID], NOW, true)).toBe(ANDROID)
})

test('TV newest → the phone used last', () => {
  expect(pickDevice({ tv: ago(0), iphone: ago(25), android: ago(50) }, all, NOW, true)).toBe(IPHONE)
})

test('(RF 4) nothing for 46 min → null', () => {
  expect(pickDevice({ mac: ago(46), iphone: ago(50) }, all, NOW, true)).toBeNull()
  expect(pickDevice({}, all, NOW, true)).toBeNull()
})

test('iPhone 5 min ago, Android 20 min ago → iPhone', () => {
  expect(pickDevice({ iphone: ago(5), android: ago(20) }, all, NOW, true)).toBe(IPHONE)
})

test('Mac only, no phone use known: the phone device whose token was used last', () => {
  const ip = dev(2, 'iphone', 'pd-2', '2026-12-01T09:00:00Z')
  const an = dev(3, 'android', 'pd-3', '2026-12-01T10:00:00Z')
  expect(pickDevice({ mac: ago(1) }, [ip, an], NOW, true)).toBe(an)
})

test('no device usable → null', () => {
  expect(pickDevice({ iphone: ago(1) }, [dev(2, null), dev(3, 'android', null)], NOW, true)).toBeNull()
})

test('a Mac that has never fetched its ntfy login (Hearth not listening yet) gets nothing', () => {
  expect(pickDevice({ mac: ago(1), android: ago(30) }, [dev(1, 'mac', 'pd-1', null, false), IPHONE, ANDROID], NOW, true)).toBe(ANDROID)
})
