import { createTestDb } from '../helpers/db'
import { createDeviceToken } from '../../server/auth/tokens'
import { authorize } from '../../server/auth/request'

const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`

test('Basic auth with a device token as password is accepted, wrong one rejected', async () => {
  const db = await createTestDb()
  const { token } = await createDeviceToken(db, 'iphone')
  expect(await authorize(db, basic('mine', token))).toMatchObject({ device: { name: 'iphone' } })
  expect(await authorize(db, basic('mine', 'pd_wrong'))).toBe('invalid')
  expect(await authorize(db, `Bearer ${token}`)).toMatchObject({ device: { name: 'iphone' } })
  expect(await authorize(db, 'Bearer pd_wrong')).toBe('invalid')
  expect(await authorize(db, undefined)).toBe('session-needed')
  expect(await authorize(db, 'Basic !!!notbase64')).toBe('invalid')
})
