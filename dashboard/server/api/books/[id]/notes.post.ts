import { getDb } from '../../../db/client'
import { IdParam, NoteBody } from '../../../books/params'
import { addNote, getBook } from '../../../books/store'

/** A free note on the book. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  const { text } = await readValidatedBody(event, NoteBody.parse)
  const db = getDb()
  if (!(await getBook(db, id))) throw createError({ statusCode: 404, statusMessage: 'No such book' })
  setResponseStatus(event, 201)
  return addNote(db, id, text)
})
