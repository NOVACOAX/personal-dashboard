import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '../../db/client'
import { event } from '../../db/schema'
import { qualifies, quietKeys, quietScope } from '../../reminders/calendar'

const Query = z.object({ id: z.coerce.number().int().positive() })

/** Timeline's detail panel: whether a calendar event (by row id) counts for reminders, and whether it's marked quiet. */
export default defineEventHandler(async (ev) => {
  const { id } = await getValidatedQuery(ev, Query.parse)
  const db = getDb()
  const [row] = await db.select().from(event).where(and(eq(event.id, id), eq(event.source, 'calendar')))
  if (!row) throw createError({ statusCode: 404, statusMessage: 'No such calendar event' })
  const scope = quietScope(row, await quietKeys(db))
  const seriesId = typeof row.data.seriesId === 'string' ? row.data.seriesId : null
  return { externalId: row.externalId, seriesId, counts: qualifies(row), quiet: scope !== null, quietScope: scope }
})
