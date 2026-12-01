import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '../../db/client'
import { event } from '../../db/schema'
import { quietKey, setQuiet } from '../../reminders/calendar'

const Body = z.object({ externalId: z.string().min(1).max(1024), scope: z.enum(['event', 'series']), quiet: z.boolean() })

/** "Quiet during this" on a calendar event, for that event or its whole series. Reminders that can wait, wait. */
export default defineEventHandler(async (ev) => {
  const { externalId, scope, quiet } = await readValidatedBody(ev, Body.parse)
  const db = getDb()
  const [row] = await db.select().from(event).where(and(eq(event.source, 'calendar'), eq(event.externalId, externalId)))
  if (!row) throw createError({ statusCode: 404, statusMessage: 'No such calendar event' })
  if (scope === 'series' && !quietKey(row).series) throw createError({ statusCode: 400, statusMessage: "This event doesn't repeat" })
  await setQuiet(db, row, scope, quiet)
  return { ok: true as const }
})
