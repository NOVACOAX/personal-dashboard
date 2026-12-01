import { randomBytes } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import type { Db } from '../db/client'
import { deviceToken, reminderDevice } from '../db/schema'

export type DeviceKind = 'mac' | 'iphone' | 'android'
export const DEVICE_KINDS: readonly DeviceKind[] = ['mac', 'iphone', 'android']

/**
 * A device that can get reminders: a non-revoked device token, its ntfy topic once made, and its kind once set.
 * Routing only ever picks a device with both. `subscribed`: it has fetched its own ntfy login (GET
 * /api/reminders/me), which is how Mac Hearth starts listening; phones read with the owner's login instead.
 */
export interface ReminderDevice { deviceTokenId: number, name: string, topic: string | null, kind: DeviceKind | null, lastUsedAt: string | null, subscribed: boolean }

export async function listReminderDevices(db: Db): Promise<ReminderDevice[]> {
  const rows = await db.select({
    id: deviceToken.id, name: deviceToken.name, lastUsedAt: deviceToken.lastUsedAt, topic: reminderDevice.topic, kind: reminderDevice.kind, ntfyUser: reminderDevice.ntfyUser,
  }).from(deviceToken).leftJoin(reminderDevice, eq(reminderDevice.deviceTokenId, deviceToken.id))
    .where(isNull(deviceToken.revokedAt)).orderBy(deviceToken.id)
  return rows.map(r => ({ deviceTokenId: r.id, name: r.name, topic: r.topic ?? null, kind: r.kind ?? null, lastUsedAt: r.lastUsedAt?.toISOString() ?? null, subscribed: r.ntfyUser != null }))
}

/** The name of a non-revoked device token; 404 otherwise. */
async function liveToken(db: Db, deviceTokenId: number): Promise<{ name: string }> {
  const [tok] = await db.select({ name: deviceToken.name }).from(deviceToken)
    .where(and(eq(deviceToken.id, deviceTokenId), isNull(deviceToken.revokedAt)))
  if (!tok) throw createError({ statusCode: 404, statusMessage: 'No such device' })
  return tok
}

/** The topic of a non-revoked device (404 otherwise), or `null` if it has none yet. */
export async function deviceTopic(db: Db, deviceTokenId: number): Promise<string | null> {
  await liveToken(db, deviceTokenId)
  const [row] = await db.select({ topic: reminderDevice.topic }).from(reminderDevice).where(eq(reminderDevice.deviceTokenId, deviceTokenId))
  return row?.topic ?? null
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '') || 'device'

/** `pd-<slug of name>-<6 hex>`, made once and kept, safe to call in parallel. 404 for a revoked or missing token. */
export async function ensureTopic(db: Db, deviceTokenId: number): Promise<string> {
  const { name } = await liveToken(db, deviceTokenId)
  await db.insert(reminderDevice).values({ deviceTokenId, topic: `pd-${slug(name)}-${randomBytes(3).toString('hex')}` })
    .onConflictDoNothing({ target: reminderDevice.deviceTokenId })
  const [row] = await db.select({ topic: reminderDevice.topic }).from(reminderDevice).where(eq(reminderDevice.deviceTokenId, deviceTokenId))
  return row!.topic
}

/** Set (or clear) what a device is. A kind needs a topic to be useful, so the topic is made if missing. */
export async function setDeviceKind(db: Db, deviceTokenId: number, kind: DeviceKind | null): Promise<void> {
  await ensureTopic(db, deviceTokenId)
  await db.update(reminderDevice).set({ kind }).where(eq(reminderDevice.deviceTokenId, deviceTokenId))
}
