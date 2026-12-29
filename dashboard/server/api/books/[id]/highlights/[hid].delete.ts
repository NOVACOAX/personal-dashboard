import { getDb } from '../../../../db/client'
import { HighlightParams } from '../../../../books/params'
import { deleteHighlight } from '../../../../books/store'
import { pushJournalSoon } from '../../../../sources/chirp/push'

export default defineEventHandler(async (event) => {
  const { id, hid } = await getValidatedRouterParams(event, HighlightParams.parse)
  if (!(await deleteHighlight(getDb(), id, hid))) throw createError({ statusCode: 404, statusMessage: 'No such highlight' })
  pushJournalSoon(getDb())
  return { ok: true }
})
