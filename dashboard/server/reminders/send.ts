import { eq, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { reminder } from '../db/schema'
import { HOME_TZ } from '../lib/dates'
import type { ReminderConfig } from './config'
import { type NtfyAction, NtfyError, type NtfyMessage, publish } from './ntfy'

export interface ReminderToSend {
  kind: string
  deviceTokenId: number
  topic: string
  title: string
  message: string
  priority?: NtfyMessage['priority']
  /** Stored with the reminder: the numbers in its text, and `snoozeMin` for its Snooze button. */
  data?: Record<string, unknown>
  /** The run's own clock (the reminders job); the database's now() when left out. */
  sentAt?: Date
  /** Built once the row exists, since a button's signed URL carries the reminder's id. */
  actions?: (reminderId: number) => NtfyAction[]
}

/**
 * Insert the reminder, publish it, and store ntfy's id. If ntfy refuses or can't be reached, the row is marked
 * `failed` (with the reason) and the NtfyError is thrown on.
 */
export async function sendReminder(db: Db, cfg: ReminderConfig, r: ReminderToSend): Promise<{ id: number, sentAt: Date }> {
  const [row] = await db.insert(reminder).values({
    kind: r.kind, deviceTokenId: r.deviceTokenId, topic: r.topic, title: r.title, message: r.message, data: r.data ?? {},
    ...(r.sentAt ? { sentAt: r.sentAt } : {}),
  }).returning()
  const id = row!.id
  try {
    const actions = r.actions?.(id)
    const { id: ntfyId } = await publish(cfg, {
      topic: r.topic, title: r.title, message: r.message, priority: r.priority, ...(actions?.length ? { actions } : {}),
    })
    await db.update(reminder).set({ ntfyId }).where(eq(reminder.id, id))
  } catch (e) {
    if (!(e instanceof NtfyError)) throw e
    await db.update(reminder).set({ outcome: 'failed', outcomeAt: sql`now()`, data: { ...r.data, error: e.message } }).where(eq(reminder.id, id))
    throw e
  }
  return { id, sentAt: row!.sentAt }
}

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: HOME_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
/** 'HH:mm' in Nairobi time, for "Sent at …". */
export const hhmm = (d: Date): string => clock.format(d)
