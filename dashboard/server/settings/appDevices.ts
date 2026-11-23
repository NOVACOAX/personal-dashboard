import type { Db } from '../db/client'
import { getSetting, setSetting } from './store'

/** Setting `app.devices`: every device that uploads (the phone app, the Mac helper), keyed by its own id. */
export type AppDevice = { name: string; platform: string; lastScreentimeAt?: string; lastHealthAt?: string }
export type AppDevices = Record<string, AppDevice>

export const getAppDevices = async (db: Db): Promise<AppDevices> => (await getSetting<AppDevices>(db, 'app.devices')) ?? {}

/** Record that these devices just uploaded `field` (now), keeping what was known about them. */
export async function touchAppDevices(db: Db, devices: { id: string; name: string; platform: string }[], field: 'lastScreentimeAt' | 'lastHealthAt', now = new Date()): Promise<void> {
  if (!devices.length) return
  const all = await getAppDevices(db)
  for (const d of devices) all[d.id] = { ...all[d.id], name: d.name, platform: d.platform, [field]: now.toISOString() }
  await setSetting(db, 'app.devices', all)
}
