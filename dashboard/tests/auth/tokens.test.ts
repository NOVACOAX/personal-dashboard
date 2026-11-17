import { createTestDb } from '../helpers/db'
import { createDeviceToken, revokeDeviceToken, verifyDeviceToken } from '../../server/auth/tokens'
import { deviceToken } from '../../server/db/schema'
import { passwordMatches } from '../../server/auth/password'

test('token verifies, stores only hash, and stops working when revoked', async () => {
  const db = await createTestDb()
  const { id, token } = await createDeviceToken(db, 'mac-helper')
  expect(token).toMatch(/^pd_[A-Za-z0-9_-]{43}$/)
  const [row] = await db.select().from(deviceToken)
  expect(row.tokenHash).not.toContain(token)
  expect(await verifyDeviceToken(db, token)).toMatchObject({ id, name: 'mac-helper' })
  const [used] = await db.select().from(deviceToken)
  expect(used.lastUsedAt).not.toBeNull()
  await revokeDeviceToken(db, id)
  expect(await verifyDeviceToken(db, token)).toBeNull()
  expect(await verifyDeviceToken(db, 'pd_wrong')).toBeNull()
})

test('password check is exact and rejects when no password is configured', () => {
  expect(passwordMatches('secret', 'secret')).toBe(true)
  expect(passwordMatches('secret', 'Secret')).toBe(false)
  expect(passwordMatches('secret', 'secret ')).toBe(false)
  expect(passwordMatches(undefined, '')).toBe(false)
  expect(passwordMatches('', '')).toBe(false)
})
