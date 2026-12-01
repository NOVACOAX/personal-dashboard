import { eq } from 'drizzle-orm'
import { getDb } from '../../db/client'
import { reminderDevice } from '../../db/schema'
import { NOT_SET_UP, reminderConfig } from '../../reminders/config'
import { ensureTopic } from '../../reminders/devices'
import { NtfyError } from '../../reminders/ntfy'
import { ensureDeviceAccess } from '../../reminders/ntfyAdmin'

/**
 * For Hearth (device token only): where to subscribe for this device's reminders. The device's own topic and its own
 * read-only ntfy token, made on first ask. Never another device's.
 */
export default defineEventHandler(async (event) => {
  const device = event.context.device as { id: number, name: string } | undefined
  if (!device) throw createError({ statusCode: 401, statusMessage: 'Use a device token' })
  const cfg = reminderConfig()
  if (!cfg || !cfg.ntfyAdminToken || !cfg.publicUrl) throw createError({ statusCode: 503, statusMessage: NOT_SET_UP })

  const db = getDb()
  const topic = await ensureTopic(db, device.id)
  const [row] = await db.select({ kind: reminderDevice.kind }).from(reminderDevice).where(eq(reminderDevice.deviceTokenId, device.id))
  if (!row?.kind) throw createError({ statusCode: 409, statusMessage: "Set this device's kind in Settings › Reminders" })
  try {
    const { token } = await ensureDeviceAccess(db, cfg, device.id)
    return { ntfyUrl: cfg.publicUrl, topic, token }
  } catch (e) {
    if (e instanceof NtfyError) throw createError({ statusCode: 502, statusMessage: e.message })
    throw e
  }
})
