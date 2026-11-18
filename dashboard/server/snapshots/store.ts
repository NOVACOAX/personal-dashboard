import { and, desc, eq, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { snapshot } from '../db/schema'

export async function putSnapshot(
  db: Db,
  s: { source: string; kind: string; takenOn: string; data: unknown },
): Promise<void> {
  await db.insert(snapshot).values(s)
    .onConflictDoUpdate({
      target: [snapshot.source, snapshot.kind, snapshot.takenOn],
      set: { data: sql`excluded.data`, fetchedAt: sql`now()` },
    })
}

/** The newest stored copy of a snapshot: latest `taken_on`, then latest `fetched_at`. */
export async function latestSnapshot<T>(db: Db, source: string, kind: string): Promise<{ data: T; takenOn: string } | null> {
  const [row] = await db.select({ data: snapshot.data, takenOn: snapshot.takenOn }).from(snapshot)
    .where(and(eq(snapshot.source, source), eq(snapshot.kind, kind)))
    .orderBy(desc(snapshot.takenOn), desc(snapshot.fetchedAt))
    .limit(1)
  return row ? { data: row.data as T, takenOn: row.takenOn } : null
}
