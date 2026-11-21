import { getDb } from '../../../db/client'
import { IdParam } from '../../../books/params'
import { getSeries } from '../../../books/series'

/** One series with its books in order. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  const s = await getSeries(getDb(), id)
  if (!s) throw createError({ statusCode: 404, statusMessage: 'No such series' })
  return s
})
