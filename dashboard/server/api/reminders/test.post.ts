import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '../../db/client'
import { reminder } from '../../db/schema'
import { appUrls } from '../../lib/appUrls'
import { HOME_TZ } from '../../lib/dates'
import { actionUrl } from '../../reminders/actions'
import { NOT_SET_UP, reminderConfig } from '../../reminders/config'
import { deviceTopic } from '../../reminders/devices'
import { NtfyError, publish } from '../../reminders/ntfy'

const Body = z.object({ deviceTokenId: z.number().int().positive() })
const hhmm = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: HOME_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)

/** Settings › Reminders › Send test: one reminder with an "It works" button to one device. */
export default defineEventHandler(async (event) => {
  const cfg = reminderConfig()
  if (!cfg) throw createError({ statusCode: 503, statusMessage: NOT_SET_UP })
  const { deviceTokenId } = await readValidatedBody(event, Body.parse)
  const db = getDb()
  const topic = await deviceTopic(db, deviceTokenId)
  if (!topic) throw createError({ statusCode: 404, statusMessage: 'This device has no topic yet' })

  const base = appUrls()[0]!.replace(/\/+$/, '')
  const title = 'Test reminder'
  const message = `Sent at ${hhmm(new Date())}. Tap "It works" to check the button reaches the dashboard.`
  const [row] = await db.insert(reminder).values({ kind: 'test', deviceTokenId, topic, title, message }).returning()
  try {
    const { id: ntfyId } = await publish(cfg, {
      topic, title, message, priority: 3,
      actions: [
        { action: 'http', label: 'It works', url: actionUrl(base, cfg.key, row!.id, 'test'), method: 'POST', clear: true },
        { action: 'view', label: 'Open dashboard', url: base },
      ],
    })
    await db.update(reminder).set({ ntfyId }).where(eq(reminder.id, row!.id))
  } catch (e) {
    if (!(e instanceof NtfyError)) throw e
    await db.update(reminder).set({ outcome: 'failed', outcomeAt: sql`now()`, data: { error: e.message } }).where(eq(reminder.id, row!.id))
    throw createError({ statusCode: 502, statusMessage: e.message })
  }
  return { id: row!.id, sentAt: row!.sentAt.toISOString() }
})
