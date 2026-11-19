import { getDb } from '../../db/client'
import { fillFromOpenLibrary } from '../../books/openLibrary'
import { BookPatchBody, IdParam } from '../../books/params'
import { type BookPatch, updateBook } from '../../books/store'

/** Edit a book (each field changed is kept from the Kavita sync), or `{ fillFromOpenLibrary: true }` to fill its gaps. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  const body = await readValidatedBody(event, BookPatchBody.parse)
  const db = getDb()
  const book = 'fillFromOpenLibrary' in body
    ? await fillFromOpenLibrary(db, id).catch((err) => { throw createError({ statusCode: 502, statusMessage: `Open Library didn't answer (${err instanceof Error ? err.message : String(err)})` }) })
    : await updateBook(db, id, body as BookPatch)
  if (!book) throw createError({ statusCode: 404, statusMessage: 'No such book' })
  return book
})
