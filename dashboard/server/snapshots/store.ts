import { sql } from 'drizzle-orm'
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
