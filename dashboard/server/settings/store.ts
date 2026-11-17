import { eq, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { setting } from '../db/schema'

export async function getSetting<T>(db: Db, key: string): Promise<T | null> {
  const [row] = await db.select().from(setting).where(eq(setting.key, key))
  return row ? (row.value as T) : null
}

/** Store a JSON value; `null` deletes the key. */
export async function setSetting<T>(db: Db, key: string, value: T | null): Promise<void> {
  if (value === null || value === undefined) {
    await db.delete(setting).where(eq(setting.key, key))
    return
  }
  await db.insert(setting).values({ key, value })
    .onConflictDoUpdate({ target: setting.key, set: { value: sql`excluded.value`, updatedAt: sql`now()` } })
}
