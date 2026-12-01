import { and, desc, eq, gte, notInArray } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '../../db/client'
import { deviceToken, reminder } from '../../db/schema'

const Query = z.object({ days: z.coerce.number().int().min(1).max(365).default(7) })

/**
 * Settings › Reminders › Recent reminders, and Mac Hearth (to withdraw a notification tapped elsewhere): what was sent
 * in the last `days`, to which device, and what happened. Newest first. Delivery tests are left out.
 */
export default defineEventHandler(async (event) => {
  const { days } = await getValidatedQuery(event, Query.parse)
  const since = new Date(Date.now() - days * 86_400_000)
  const rows = await getDb().select({
    id: reminder.id, kind: reminder.kind, device: deviceToken.name, title: reminder.title, message: reminder.message,
    sentAt: reminder.sentAt, outcome: reminder.outcome, outcomeAt: reminder.outcomeAt,
  }).from(reminder).leftJoin(deviceToken, eq(deviceToken.id, reminder.deviceTokenId))
    .where(and(gte(reminder.sentAt, since), notInArray(reminder.kind, ['test', 'overnight'])))
    .orderBy(desc(reminder.sentAt), desc(reminder.id)).limit(500)
  return { reminders: rows.map(r => ({ ...r, sentAt: r.sentAt.toISOString(), outcomeAt: r.outcomeAt?.toISOString() ?? null })) }
})
