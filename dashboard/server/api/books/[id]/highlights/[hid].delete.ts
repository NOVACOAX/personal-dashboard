import { getDb } from '../../../../db/client'
import { HighlightParams } from '../../../../books/params'
import { deleteHighlight } from '../../../../books/store'

export default defineEventHandler(async (event) => {
  const { id, hid } = await getValidatedRouterParams(event, HighlightParams.parse)
  if (!(await deleteHighlight(getDb(), id, hid))) throw createError({ statusCode: 404, statusMessage: 'No such highlight' })
  return { ok: true }
})
