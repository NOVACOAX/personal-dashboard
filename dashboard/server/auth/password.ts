import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { Db } from '../db/client'
import { getSetting, setSetting } from '../settings/store'

const digest = (s: string) => createHash('sha256').update(s).digest()
const MIN_LENGTH = 10
const KEY_LEN = 64

/** Constant-time compare of the submitted password with the configured one. */
export function passwordMatches(configured: string | undefined, submitted: string): boolean {
  if (!configured) return false
  return timingSafeEqual(digest(configured), digest(submitted))
}

/** `scrypt$<salt b64url>$<hash b64url>` */
export function hashPassword(password: string): string {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('base64url')}$${scryptSync(password, salt, KEY_LEN).toString('base64url')}`
}

export function verifyPassword(stored: string, password: string): boolean {
  const [scheme, salt, hash] = stored.split('$')
  if (scheme !== 'scrypt' || !salt || !hash) return false
  const expected = Buffer.from(hash, 'base64url')
  const actual = scryptSync(password, Buffer.from(salt, 'base64url'), expected.length)
  return timingSafeEqual(expected, actual)
}

/** A password changed in the dashboard (stored hashed) replaces the one from secrets.env. */
export async function checkLogin(db: Db, envPassword: string | undefined, submitted: string): Promise<boolean> {
  const stored = await getSetting<string>(db, 'auth.passwordHash')
  return stored ? verifyPassword(stored, submitted) : passwordMatches(envPassword, submitted)
}

export async function changePassword(db: Db, envPassword: string | undefined, current: string, next: string): Promise<void> {
  if (!(await checkLogin(db, envPassword, current))) throw new Error('wrong-current-password')
  if (next.length < MIN_LENGTH) throw new Error('password-too-short')
  await setSetting(db, 'auth.passwordHash', hashPassword(next))
}
