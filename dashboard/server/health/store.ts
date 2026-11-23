import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { healthBucket } from '../db/schema'

export type BucketRow = { metric: string; start: Date; bucketSec: number; value: number; min?: number | null; max?: number | null }

const BATCH = 1000

/** Store a device's health buckets. A re-sent bucket (same device, metric and start) overwrites the old one. */
export async function upsertBuckets(db: Db, deviceId: string, rows: BucketRow[]): Promise<number> {
  let n = 0
  for (let i = 0; i < rows.length; i += BATCH) {
    const values = rows.slice(i, i + BATCH).map(r => ({
      deviceId, metric: r.metric, startAt: r.start, bucketSec: r.bucketSec, value: r.value, min: r.min ?? null, max: r.max ?? null,
    }))
    const out = await db.insert(healthBucket).values(values).onConflictDoUpdate({
      target: [healthBucket.deviceId, healthBucket.metric, healthBucket.startAt],
      set: { value: sql`excluded.value`, min: sql`excluded.min`, max: sql`excluded.max`, bucketSec: sql`excluded.bucket_sec`, updatedAt: sql`now()` },
    }).returning({ d: healthBucket.deviceId })
    n += out.length
  }
  return n
}
