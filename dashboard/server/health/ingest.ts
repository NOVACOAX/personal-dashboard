import { z } from 'zod'
import type { Db } from '../db/client'
import { type NewEvent, upsertEvents } from '../events/store'
import { touchAppDevices } from '../settings/appDevices'
import { upsertBuckets } from './store'

/** What the phone app's health collector sends (apps/flutter `HealthCollector`), one chunk of days per request. */
const Bucket = z.object({
  metric: z.enum(['steps', 'heart_rate', 'distance_m', 'active_kcal']),
  start: z.number(),
  bucketSec: z.union([z.literal(60), z.literal(3600)]),
  value: z.number().finite().nonnegative(),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
})
const Sample = z.object({
  id: z.string().min(1).max(200),
  metric: z.enum(['weight_kg', 'resting_hr', 'hrv_ms']),
  start: z.number(),
  end: z.number().optional(),
  value: z.number().finite(),
})
const Workout = z.object({
  id: z.string().min(1).max(200),
  start: z.number(),
  end: z.number(),
  type: z.string().max(100),
  title: z.string().max(300).optional(),
  sourcePackage: z.string().max(300),
  kcal: z.number().finite().optional(),
  distanceM: z.number().finite().optional(),
  avgHr: z.number().finite().optional(),
})
export const HealthPayload = z.object({
  appVersion: z.string().max(100),
  sentAt: z.number(),
  device: z.object({
    id: z.string().min(1).max(100), name: z.string().min(1).max(100), platform: z.enum(['android', 'ios']),
    /** When the iPhone app's provisioning profile runs out (epoch seconds); the free Apple account signs for 7 days. */
    appExpiresAt: z.number().positive().optional(),
  }),
  buckets: z.array(Bucket).max(50_000).default([]),
  samples: z.array(Sample).max(5_000).default([]),
  workouts: z.array(Workout).max(1_000).default([]),
})
export type HealthPayload = z.infer<typeof HealthPayload>

const SAMPLE_KIND = { weight_kg: 'weight', resting_hr: 'resting-hr', hrv_ms: 'hrv' } as const
/** The openGym app may write its workouts to Health too; the dashboard reads openGym directly, so those are skipped. */
const OPENGYM = /opengym/i
const at = (sec: number) => new Date(sec * 1000)

/** Store one upload. Throws a ZodError (→ 400) on a malformed payload. Re-sending the same data changes nothing. */
export async function ingestHealth(db: Db, body: unknown, now = new Date()): Promise<{ ok: true; buckets: number; samples: number; workouts: number; droppedOpengym: number }> {
  const p = HealthPayload.parse(body)
  const dev = p.device
  const buckets = await upsertBuckets(db, dev.id, p.buckets.map(b => ({ metric: b.metric, start: at(b.start), bucketSec: b.bucketSec, value: b.value, min: b.min, max: b.max })))
  const samples: NewEvent[] = p.samples.map(s => ({
    source: 'health', kind: SAMPLE_KIND[s.metric], startAt: at(s.start), endAt: s.end !== undefined ? at(s.end) : null, device: dev.name,
    externalId: `${dev.id}:${s.id}`, data: { value: s.value, metric: s.metric, deviceId: dev.id },
  }))
  const kept = p.workouts.filter(w => !OPENGYM.test(w.sourcePackage) && w.end > w.start)
  const workouts: NewEvent[] = kept.map(w => ({
    source: 'health', kind: 'workout', startAt: at(w.start), endAt: at(w.end), device: dev.name, externalId: `${dev.id}:${w.id}`,
    data: { type: w.type, title: w.title ?? null, sourcePackage: w.sourcePackage, kcal: w.kcal ?? null, distanceM: w.distanceM ?? null, avgHr: w.avgHr ?? null, deviceId: dev.id },
  }))
  await upsertEvents(db, [...samples, ...workouts])
  await touchAppDevices(db, [{ id: dev.id, name: dev.name, platform: dev.platform, appExpiresAt: dev.appExpiresAt ? at(dev.appExpiresAt).toISOString() : undefined }], 'lastHealthAt', now)
  return { ok: true, buckets, samples: samples.length, workouts: workouts.length, droppedOpengym: p.workouts.filter(w => OPENGYM.test(w.sourcePackage)).length }
}
