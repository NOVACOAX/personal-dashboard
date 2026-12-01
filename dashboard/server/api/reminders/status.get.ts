import { getDb } from '../../db/client'
import { addDays, localDate, startOfLocalDay } from '../../lib/dates'
import { nightContext } from '../../reminders/context'
import { inQuietHours } from '../../reminders/night'
import { getReminderSettings, pausedToday } from '../../reminders/settings'

/**
 * For Mac Hearth's eye breaks (device token or login): whether reminders are quiet now and until when, and the
 * eye-break settings. Paused wins over quiet hours, which win over a quiet event.
 */
export default defineEventHandler(async () => {
  const db = getDb()
  const now = new Date()
  const settings = await getReminderSettings(db)
  const eyeBreaks = settings.eyeBreaks
  if (await pausedToday(db, now)) {
    return { quiet: true, reason: 'paused' as const, until: startOfLocalDay(addDays(localDate(now), 1)).toISOString(), eyeBreaks }
  }
  const { night, quietEventNow } = await nightContext(db, now, settings)
  if (inQuietHours(night, now)) return { quiet: true, reason: 'quiet hours' as const, until: night.wake.toISOString(), eyeBreaks }
  if (quietEventNow) return { quiet: true, reason: 'quiet event' as const, until: quietEventNow.end.toISOString(), eyeBreaks }
  return { quiet: false, reason: null, until: null, eyeBreaks }
})
