import { actionUrl, signAction, verifyAction } from '../../server/reminders/actions'

const key = Buffer.alloc(32, 9)
const other = Buffer.alloc(32, 8)

test('sign then verify is true', () => {
  expect(verifyAction(key, 42, 'test', signAction(key, 42, 'test'))).toBe(true)
})

test('verify is false for another id, another action, another key or a changed signature', () => {
  const sig = signAction(key, 42, 'test')
  expect(verifyAction(key, 43, 'test', sig)).toBe(false)
  expect(verifyAction(other, 42, 'test', sig)).toBe(false)
  const flipped = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1)
  expect(verifyAction(key, 42, 'test', flipped)).toBe(false)
})

test('verify is false for an empty or short signature and for an unknown action', () => {
  const sig = signAction(key, 42, 'test')
  expect(verifyAction(key, 42, 'test', '')).toBe(false)
  expect(verifyAction(key, 42, 'test', sig.slice(0, 10))).toBe(false)
  expect(verifyAction(key, 42, 'glass', sig)).toBe(false)
})

test('signatures are base64url', () => {
  expect(signAction(key, 42, 'test')).toMatch(/^[A-Za-z0-9_-]{43}$/)
})

test('actionUrl carries the id, action and signature', () => {
  const url = new URL(actionUrl('https://dash.example:10000', key, 42, 'test'))
  expect(url.origin + url.pathname).toBe('https://dash.example:10000/api/reminders/act')
  expect(url.searchParams.get('r')).toBe('42')
  expect(url.searchParams.get('a')).toBe('test')
  expect(verifyAction(key, 42, 'test', url.searchParams.get('s')!)).toBe(true)
})
