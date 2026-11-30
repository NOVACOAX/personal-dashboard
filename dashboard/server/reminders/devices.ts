import { randomBytes } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import type { Db } from '../db/client'
import { deviceToken } from '../db/schema'
import { getSetting, setSetting } from '../settings/store'

/** A device that can get reminders: a non-revoked device token, and its ntfy topic once made. */
export interface ReminderDevice { deviceTokenId: number, name: string, topic: string | null, lastUsedAt: string | null }

type Stored = Array<{ deviceTokenId: number, topic: string }>
const KEY = 'reminders.devices'
const stored = async (db: Db): Promise<Stored> => (await getSetting<Stored>(db, KEY)) ?? []

export async function listReminderDevices(db: Db): Promise<ReminderDevice[]> {
  const topics = new Map((await stored(db)).map(d => [d.deviceTokenId, d.topic]))
  const rows = await db.select({ id: deviceToken.id, name: deviceToken.name, lastUsedAt: deviceToken.lastUsedAt })
    .from(deviceToken).where(isNull(deviceToken.revokedAt)).orderBy(deviceToken.id)
  return rows.map(r => ({ deviceTokenId: r.id, name: r.name, topic: topics.get(r.id) ?? null, lastUsedAt: r.lastUsedAt?.toISOString() ?? null }))
}

/** The topic of a non-revoked device (404 otherwise), or `null` if it has none yet. */
export async function deviceTopic(db: Db, deviceTokenId: number): Promise<string | null> {
  const [tok] = await db.select({ id: deviceToken.id }).from(deviceToken)
    .where(and(eq(deviceToken.id, deviceTokenId), isNull(deviceToken.revokedAt)))
  if (!tok) throw createError({ statusCode: 404, statusMessage: 'No such device' })
  return (await stored(db)).find(d => d.deviceTokenId === deviceTokenId)?.topic ?? null
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '') || 'device'

/** `pd-<slug of name>-<6 hex>`, made once and kept. 404 for a revoked or missing token. */
export async function ensureTopic(db: Db, deviceTokenId: number): Promise<string> {
  const existing = await deviceTopic(db, deviceTokenId)
  if (existing) return existing
  const [tok] = await db.select({ name: deviceToken.name }).from(deviceToken).where(eq(deviceToken.id, deviceTokenId))
  const topic = `pd-${slug(tok!.name)}-${randomBytes(3).toString('hex')}`
  await setSetting(db, KEY, [...await stored(db), { deviceTokenId, topic }])
  return topic
}
