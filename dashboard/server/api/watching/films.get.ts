import { z } from 'zod'
import { getDb } from '../../db/client'
import { localDate } from '../../lib/dates'
import { buildFilms } from '../../insights/watching'

const Year = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() })

/** Films watched in `?year` (default this year), month by month. */
export default defineEventHandler(async (event) => {
  const { year } = await getValidatedQuery(event, Year.parse)
  return buildFilms(getDb(), year ?? Number(localDate(new Date()).slice(0, 4)))
})
