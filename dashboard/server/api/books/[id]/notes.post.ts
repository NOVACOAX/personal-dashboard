import { getDb } from '../../../db/client'
import { IdParam, NoteBody } from '../../../books/params'
import { addNote, findNoteBySource, getBook } from '../../../books/store'
import { pushJournalSoon } from '../../../sources/chirp/push'

/** A free note on the book. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  const { text, clientId } = await readValidatedBody(event, NoteBody.parse)
  const db = getDb()
  if (!(await getBook(db, id))) throw createError({ statusCode: 404, statusMessage: 'No such book' })
  // From Hearth's outbox: the same client id again is the same note (a retry after a lost answer).
  const sourceId = clientId ? `hearth:${clientId}` : null
  if (sourceId) {
    const known = await findNoteBySource(db, id, sourceId)
    if (known) return known
  }
  setResponseStatus(event, 201)
  const note = await addNote(db, id, text, { sourceId })
  pushJournalSoon(db)
  return note
})
