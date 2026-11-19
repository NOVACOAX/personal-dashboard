import { getDb } from '../../db/client'
import { IdParam } from '../../books/params'
import { buildBookDetail } from '../../insights/reading'

/** One book with its sessions, highlights and figures. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  const detail = await buildBookDetail(getDb(), id)
  if (!detail) throw createError({ statusCode: 404, statusMessage: 'No such book' })
  return detail
})
