import { createHash, randomBytes } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import type { Db } from '../db/client'
import { deviceToken } from '../db/schema'

const hash = (token: string) => createHash('sha256').update(token).digest('hex')

export async function createDeviceToken(db: Db, name: string): Promise<{ id: number; token: string }> {
  const token = `pd_${randomBytes(32).toString('base64url')}`
  const [row] = await db.insert(deviceToken).values({ name, tokenHash: hash(token) }).returning({ id: deviceToken.id })
  return { id: row.id, token }
}

export async function verifyDeviceToken(db: Db, token: string): Promise<{ id: number; name: string } | null> {
  if (!token.startsWith('pd_')) return null
  const [row] = await db.update(deviceToken)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(deviceToken.tokenHash, hash(token)), isNull(deviceToken.revokedAt)))
    .returning({ id: deviceToken.id, name: deviceToken.name })
  return row ?? null
}

export async function revokeDeviceToken(db: Db, id: number): Promise<void> {
  await db.update(deviceToken).set({ revokedAt: new Date() }).where(eq(deviceToken.id, id))
}
