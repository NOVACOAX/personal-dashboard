import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { getDb } from '../../db/client'
import { reminder } from '../../db/schema'
import { addLog } from '../../habits/logs'
import { tzOffsetMinutes } from '../../lib/dates'
import { verifyAction } from '../../reminders/actions'
import { NOT_SET_UP, reminderConfig } from '../../reminders/config'

const DEFAULT_SNOOZE_MIN = 30

/**
 * A notification button (an ntfy "http" action). Public: the signed reminder id and action are its auth. One-time
 * across all of a reminder's buttons: the first tap records the outcome with a single conditional UPDATE; any later
 * tap of any button, or ntfy retrying, answers `already` and changes nothing. A reminder marked `failed` because ntfy
 * answered late, or settled as ignored after an hour, can still be tapped once.
 * - test: `acted`.
 * - glass (water only): `acted`, and one glass logged with client id `reminder:<id>`, in the same transaction.
 * - snooze: `snoozed`, with `data.snoozeUntil` = now + the reminder's `data.snoozeMin`.
 */
export default defineEventHandler(async (event) => {
  const cfg = reminderConfig()
  if (!cfg) throw createError({ statusCode: 503, statusMessage: NOT_SET_UP })

  const q = getQuery(event)
  const r = typeof q.r === 'string' ? q.r : ''
  const a = typeof q.a === 'string' ? q.a : ''
  const s = typeof q.s === 'string' ? q.s : ''
  const forbidden = () => createError({ statusCode: 403, statusMessage: 'Not a valid reminder button' })
  if (!/^[1-9]\d{0,15}$/.test(r)) throw forbidden()
  const id = Number(r)
  if (!verifyAction(cfg.key, id, a, s)) throw forbidden()

  const db = getDb()
  const [existing] = await db.select({ kind: reminder.kind, data: reminder.data }).from(reminder).where(eq(reminder.id, id))
  if (!existing) throw forbidden()
  if (a === 'glass' && existing.kind !== 'water') throw forbidden()

  const now = new Date()
  // 'failed' too: ntfy can deliver a message after the publish timed out, and its button then still works.
  // 'ignored' too: the job settles an untouched reminder after an hour, but the notification may still be on the
  // lock screen, and a late tap is still the owner's answer.
  const open = and(eq(reminder.id, id), or(isNull(reminder.outcome), inArray(reminder.outcome, ['failed', 'ignored'])))
  const done = await db.transaction(async (tx) => {
    if (a === 'snooze') {
      const min = typeof existing.data.snoozeMin === 'number' ? existing.data.snoozeMin : DEFAULT_SNOOZE_MIN
      const snoozeUntil = new Date(now.getTime() + min * 60_000).toISOString()
      return (await tx.update(reminder)
        .set({ outcome: 'snoozed', outcomeAt: now, data: sql`${reminder.data} || ${JSON.stringify({ snoozeUntil })}::jsonb` })
        .where(open).returning({ id: reminder.id })).length > 0
    }
    const updated = await tx.update(reminder).set({ outcome: 'acted', outcomeAt: now }).where(open).returning({ id: reminder.id })
    if (!updated.length) return false
    if (a === 'glass') {
      await addLog(tx as unknown as typeof db, { habitKey: 'water', clientId: `reminder:${id}`, at: now.toISOString(), utcOffsetMin: tzOffsetMinutes(now) })
    }
    return true
  })
  return done ? { ok: true } : { ok: true, already: true }
})
