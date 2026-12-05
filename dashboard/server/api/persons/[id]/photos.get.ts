import { z } from 'zod'
import { getDb } from '../../../db/client'
import { HOME_TZ } from '../../../lib/dates'
import { personIdOf } from '../../../people/http'
import { personPhotos } from '../../../people/photos'
import { getPerson } from '../../../people/store'

const Query = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  year: z.coerce.number().int().min(1900).max(2100).optional(),
  place: z.string().max(300).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(120).default(60),
})

/** Photos together with one profile, newest first, by month or year and place, a page at a time. */
export default defineEventHandler(async (event) => {
  const id = personIdOf(event)
  const r = Query.safeParse(getQuery(event))
  if (!r.success) throw createError({ statusCode: 400, statusMessage: 'Bad photo filter' })
  const db = getDb()
  const p = await getPerson(db, id)
  if (!p || p.hiddenAt) throw createError({ statusCode: 404, statusMessage: 'No such person' })
  return personPhotos(db, p.immichPersonId, r.data, HOME_TZ)
})
