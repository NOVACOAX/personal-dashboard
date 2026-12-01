import { getDb } from '../../db/client'
import { getReminderSettings, pausedToday } from '../../reminders/settings'

/** Settings › Reminders: every reminder's switch and numbers, the nights, and whether today is paused. */
export default defineEventHandler(async () => {
  const db = getDb()
  return { settings: await getReminderSettings(db), paused: await pausedToday(db, new Date()) }
})
