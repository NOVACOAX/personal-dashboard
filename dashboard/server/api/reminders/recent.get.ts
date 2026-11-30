import { desc, eq } from 'drizzle-orm'
import { getDb } from '../../db/client'
import { reminder } from '../../db/schema'

/** The last 20 test reminders, newest first (Settings › Reminders shows each device's last test). */
export default defineEventHandler(async () => {
  const rows = await getDb().select({
    id: reminder.id, kind: reminder.kind, deviceTokenId: reminder.deviceTokenId, title: reminder.title,
    sentAt: reminder.sentAt, outcome: reminder.outcome, outcomeAt: reminder.outcomeAt, data: reminder.data,
  }).from(reminder).where(eq(reminder.kind, 'test')).orderBy(desc(reminder.id)).limit(20)
  // `error`: why ntfy refused a failed one.
  return { reminders: rows.map(({ data, ...r }) => ({ ...r, error: typeof data.error === 'string' ? data.error : null })) }
})
