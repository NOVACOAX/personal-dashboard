import { desc } from 'drizzle-orm'
import { getDb } from '../../db/client'
import { deviceToken } from '../../db/schema'

export default defineEventHandler(async () => {
  return getDb().select({
    id: deviceToken.id, name: deviceToken.name, createdAt: deviceToken.createdAt,
    lastUsedAt: deviceToken.lastUsedAt, revokedAt: deviceToken.revokedAt,
  }).from(deviceToken).orderBy(desc(deviceToken.createdAt))
})
