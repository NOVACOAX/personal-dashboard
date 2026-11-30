import { z } from 'zod'
import { getDb } from '../../db/client'
import { appUrls } from '../../lib/appUrls'
import { actionUrl } from '../../reminders/actions'
import { NOT_SET_UP, reminderConfig } from '../../reminders/config'
import { deviceTopic } from '../../reminders/devices'
import { NtfyError } from '../../reminders/ntfy'
import { hhmm, sendReminder } from '../../reminders/send'

const Body = z.object({ deviceTokenId: z.number().int().positive() })

/** Settings › Reminders › Send test: one reminder with an "It works" button to one device. */
export default defineEventHandler(async (event) => {
  const cfg = reminderConfig()
  if (!cfg) throw createError({ statusCode: 503, statusMessage: NOT_SET_UP })
  const { deviceTokenId } = await readValidatedBody(event, Body.parse)
  const db = getDb()
  const topic = await deviceTopic(db, deviceTokenId)
  if (!topic) throw createError({ statusCode: 404, statusMessage: 'This device has no topic yet' })

  const base = appUrls()[0]!.replace(/\/+$/, '')
  try {
    const { id, sentAt } = await sendReminder(db, cfg, {
      kind: 'test', deviceTokenId, topic, priority: 3,
      title: 'Test reminder',
      message: `Sent at ${hhmm(new Date())}. Tap "It works" to check the button reaches the dashboard.`,
      actions: id => [
        { action: 'http', label: 'It works', url: actionUrl(base, cfg.key, id, 'test'), method: 'POST', clear: true },
        { action: 'view', label: 'Open dashboard', url: base },
      ],
    })
    return { id, sentAt: sentAt.toISOString() }
  } catch (e) {
    if (e instanceof NtfyError) throw createError({ statusCode: 502, statusMessage: e.message })
    throw e
  }
})
