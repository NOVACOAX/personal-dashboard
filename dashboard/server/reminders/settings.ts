import { z } from 'zod'
import type { Db } from '../db/client'
import { localDate } from '../lib/dates'
import { getSetting, setSetting } from '../settings/store'

/** 'HH:MM', 00:00–23:59. */
export const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM, 00:00 to 23:59')
const mins = (min: number, max: number) => z.number().int().min(min).max(max)

/**
 * One night's times, keyed by the weekday of its EVENING (1 = Monday). `bed` and `stopWork` from 12:00 to 23:59 fall
 * on that evening's date, from 00:00 to 11:59 on the next date. `wake` is always on the next date.
 */
const Night = z.object({ bed: HHMM, wake: HHMM, stopWork: HHMM })
export type Night = z.infer<typeof Night>
const DEFAULT_NIGHT: Night = { bed: '00:00', wake: '09:00', stopWork: '23:00' }

const night = () => Night.default(DEFAULT_NIGHT)
export const ReminderSettingsSchema = z.object({
  nights: z.object({ 1: night(), 2: night(), 3: night(), 4: night(), 5: night(), 6: night(), 7: night() })
    .default({ 1: DEFAULT_NIGHT, 2: DEFAULT_NIGHT, 3: DEFAULT_NIGHT, 4: DEFAULT_NIGHT, 5: DEFAULT_NIGHT, 6: DEFAULT_NIGHT, 7: DEFAULT_NIGHT }),
  water: z.object({ on: z.boolean(), gapMin: mins(15, 600), snoozeMin: mins(5, 240) }).default({ on: true, gapMin: 90, snoozeMin: 30 }),
  walk: z.object({ on: z.boolean(), sittingMin: mins(10, 240), snoozeMin: mins(5, 240) }).default({ on: true, sittingMin: 50, snoozeMin: 20 }),
  // The limit itself is the Doom-scrolling habit's goal.
  doom: z.object({ on: z.boolean(), warnMin: mins(5, 600) }).default({ on: true, warnMin: 40 }),
  reading: z.object({ on: z.boolean(), at: HHMM }).default({ on: true, at: '21:00' }),
  stopWork: z.object({ on: z.boolean() }).default({ on: true }),
  sleep: z.object({ on: z.boolean(), windDownMin: mins(5, 180), afterBedMin: mins(5, 180) }).default({ on: true, windDownMin: 30, afterBedMin: 30 }),
  // Read by Hearth on the Mac (build 3); the server only stores them.
  eyeBreaks: z.object({ on: z.boolean(), everyMin: mins(5, 120), resetAwayMin: mins(1, 60) }).default({ on: true, everyMin: 20, resetAwayMin: 5 }),
  earlyStartLeadMin: mins(0, 240).default(60),
})
export type ReminderSettings = z.infer<typeof ReminderSettingsSchema>
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = ReminderSettingsSchema.parse({})

const KEY = 'reminders.settings'

/** Stored settings with defaults filled in. A stored value that fails validation falls back to the defaults. */
export async function getReminderSettings(db: Db): Promise<ReminderSettings> {
  const parsed = ReminderSettingsSchema.safeParse(await getSetting<unknown>(db, KEY) ?? {})
  return parsed.success ? parsed.data : DEFAULT_REMINDER_SETTINGS
}

export async function saveReminderSettings(db: Db, s: ReminderSettings): Promise<void> {
  await setSetting(db, KEY, ReminderSettingsSchema.parse(s))
}

const PAUSED = 'reminders.pausedOn'
/** "Pause all for today": true while the stored day is today (Nairobi). */
export async function pausedToday(db: Db, now: Date): Promise<boolean> {
  return (await getSetting<string>(db, PAUSED)) === localDate(now)
}
export async function setPausedToday(db: Db, now: Date, paused: boolean): Promise<void> {
  await setSetting(db, PAUSED, paused ? localDate(now) : null)
}
