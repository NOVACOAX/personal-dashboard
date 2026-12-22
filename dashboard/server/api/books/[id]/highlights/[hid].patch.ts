import { getDb } from '../../../../db/client'
import { HighlightParams, HighlightPatch } from '../../../../books/params'
import { type HighlightInput, updateHighlight } from '../../../../books/store'
import { pushJournalSoon } from '../../../../sources/chirp/push'

export default defineEventHandler(async (event) => {
  const { id, hid } = await getValidatedRouterParams(event, HighlightParams.parse)
  const body = await readValidatedBody(event, HighlightPatch.parse)
  const h = await updateHighlight(getDb(), id, hid, body as Partial<HighlightInput>)
  if (!h) throw createError({ statusCode: 404, statusMessage: 'No such highlight' })
  pushJournalSoon(getDb())
  return h
})
