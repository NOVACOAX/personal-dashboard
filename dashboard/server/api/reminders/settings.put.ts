import { getDb } from '../../db/client'
import { ReminderSettingsSchema, getReminderSettings, saveReminderSettings } from '../../reminders/settings'

export default defineEventHandler(async (event) => {
  const parsed = ReminderSettingsSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    const msg = parsed.error.issues.slice(0, 3).map(i => `${i.path.join('.')}: ${i.message}`).join('; ')
    throw createError({ statusCode: 400, statusMessage: `Bad reminder settings: ${msg}` })
  }
  const db = getDb()
  await saveReminderSettings(db, parsed.data)
  return { settings: await getReminderSettings(db) }
})
