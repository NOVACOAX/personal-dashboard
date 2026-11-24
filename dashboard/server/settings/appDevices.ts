import type { Db } from '../db/client'
import { getSetting, setSetting } from './store'
import { localDate } from '../lib/dates'

/** Setting `app.devices`: every device that uploads (the phone app, the Mac helper), keyed by its own id. */
export type AppDevice = { name: string; platform: string; lastScreentimeAt?: string; lastHealthAt?: string; appExpiresAt?: string }
export type AppDevices = Record<string, AppDevice>

export const getAppDevices = async (db: Db): Promise<AppDevices> => (await getSetting<AppDevices>(db, 'app.devices')) ?? {}

/** Record that these devices just uploaded `field` (now), keeping what was known about them. */
export async function touchAppDevices(db: Db, devices: { id: string; name: string; platform: string; appExpiresAt?: string }[], field: 'lastScreentimeAt' | 'lastHealthAt', now = new Date()): Promise<void> {
  if (!devices.length) return
  const all = await getAppDevices(db)
  for (const d of devices) {
    all[d.id] = { ...all[d.id], name: d.name, platform: d.platform, [field]: now.toISOString() }
    if (d.appExpiresAt) all[d.id]!.appExpiresAt = d.appExpiresAt
  }
  await setSetting(db, 'app.devices', all)
}

/** A sideloaded iPhone app stops opening when its 7-day profile ends; say so on the 2 days before (local days). */
export const EXPIRY_WARN_DAYS = 2
export type AppExpiry = { expiresAt: string; daysLeft: number; warn: boolean }

/** When the app's signature runs out: calendar days left in Nairobi (0 on the day and after), and whether to warn. */
export function appExpiry(expiresAt: string | undefined, now = new Date()): AppExpiry | null {
  if (!expiresAt) return null
  const days = Math.round((Date.parse(localDate(new Date(expiresAt))) - Date.parse(localDate(now))) / 86_400_000)
  const daysLeft = Math.max(0, days)
  return { expiresAt, daysLeft, warn: daysLeft <= EXPIRY_WARN_DAYS }
}
