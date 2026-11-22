import { getDb } from '../../../../../db/client'
import { HighlightParams } from '../../../../../books/params'
import { restoreHighlight } from '../../../../../books/store'

export default defineEventHandler(async (event) => {
  const { id, hid } = await getValidatedRouterParams(event, HighlightParams.parse)
  const h = await restoreHighlight(getDb(), id, hid)
  if (!h) throw createError({ statusCode: 404, statusMessage: 'No such highlight' })
  return h
})
