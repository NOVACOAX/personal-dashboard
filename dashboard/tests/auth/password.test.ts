import { createTestDb } from '../helpers/db'
import { changePassword, checkLogin, hashPassword, verifyPassword } from '../../server/auth/password'
import { getSetting } from '../../server/settings/store'

test('hash verifies only the same password and never contains it', () => {
  const h = hashPassword('correct horse battery')
  expect(h.startsWith('scrypt$')).toBe(true)
  expect(h).not.toContain('correct horse battery')
  expect(verifyPassword(h, 'correct horse battery')).toBe(true)
  expect(verifyPassword(h, 'correct horse batterY')).toBe(false)
  expect(hashPassword('x1234567890')).not.toBe(hashPassword('x1234567890'))
})

test('login uses the env password until it is changed, then only the new one', async () => {
  const db = await createTestDb()
  expect(await checkLogin(db, 'from-env-pass', 'from-env-pass')).toBe(true)
  await changePassword(db, 'from-env-pass', 'from-env-pass', 'a brand new password')
  expect(await getSetting(db, 'auth.passwordHash')).toMatch(/^scrypt\$/)
  expect(await checkLogin(db, 'from-env-pass', 'from-env-pass')).toBe(false)
  expect(await checkLogin(db, 'from-env-pass', 'a brand new password')).toBe(true)
})

test('change is refused with a wrong current password or a short new one', async () => {
  const db = await createTestDb()
  await expect(changePassword(db, 'from-env-pass', 'wrong', 'a brand new password')).rejects.toThrow('wrong-current-password')
  await expect(changePassword(db, 'from-env-pass', 'from-env-pass', 'short')).rejects.toThrow('password-too-short')
  expect(await getSetting(db, 'auth.passwordHash')).toBeNull()
})
