import type { SQL } from 'drizzle-orm'
import type { Db } from '../db/client'

/** Run raw SQL and return rows on both postgres-js (array) and PGlite ({ rows }). */
export async function queryRows<T>(db: Db, q: SQL): Promise<T[]> {
  const r = await db.execute(q) as unknown
  return (Array.isArray(r) ? r : (r as { rows: T[] }).rows) as T[]
}
