import { and, eq, isNull, or, sql } from 'drizzle-orm'
import { getDb } from '../../db/client'
import { reminder } from '../../db/schema'
import { verifyAction } from '../../reminders/actions'
import { NOT_SET_UP, reminderConfig } from '../../reminders/config'

/**
 * A notification button (an ntfy "http" action). Public: the signed reminder id is its auth. One-time: the first tap
 * records the outcome; any later tap, or ntfy retrying, answers `already` and changes nothing. A reminder marked
 * `failed` because ntfy answered late can still be tapped once.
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
  const updated = await db.update(reminder).set({ outcome: 'acted', outcomeAt: sql`now()` })
    // 'failed' too: ntfy can deliver a message after the publish timed out, and its button then still works.
    .where(and(eq(reminder.id, id), or(isNull(reminder.outcome), eq(reminder.outcome, 'failed')))).returning({ id: reminder.id })
  if (updated.length) return { ok: true }

  const [existing] = await db.select({ id: reminder.id }).from(reminder).where(eq(reminder.id, id))
  if (!existing) throw forbidden()
  return { ok: true, already: true }
})
