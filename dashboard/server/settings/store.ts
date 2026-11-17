import { eq, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { setting } from '../db/schema'

export async function getSetting<T>(db: Db, key: string): Promise<T | null> {
  const [row] = await db.select().from(setting).where(eq(setting.key, key))
  return row ? (row.value as T) : null
}

export async function setSetting<T>(db: Db, key: string, value: T): Promise<void> {
  await db.insert(setting).values({ key, value })
    .onConflictDoUpdate({ target: setting.key, set: { value: sql`excluded.value`, updatedAt: sql`now()` } })
}
