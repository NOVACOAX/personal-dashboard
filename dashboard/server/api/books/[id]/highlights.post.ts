import { getDb } from '../../../db/client'
import { HighlightBody, IdParam } from '../../../books/params'
import { type HighlightInput, addHighlight, getBook } from '../../../books/store'
import { pushJournalSoon } from '../../../sources/chirp/push'

/** A highlighted passage: quote, page, chapter, colour and an optional note. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  const body = await readValidatedBody(event, HighlightBody.parse)
  const db = getDb()
  if (!(await getBook(db, id))) throw createError({ statusCode: 404, statusMessage: 'No such book' })
  setResponseStatus(event, 201)
  const h = await addHighlight(db, id, body as HighlightInput)
  pushJournalSoon(db)
  return h
})
