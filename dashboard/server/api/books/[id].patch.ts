import { getDb } from '../../db/client'
import { fillFromOpenLibrary } from '../../books/openLibrary'
import { BookPatchBody, IdParam } from '../../books/params'
import { type BookPatch, updateBook } from '../../books/store'
import { pushJournalSoon } from '../../sources/chirp/push'

/** Edit a book (each field changed is kept from the Kavita sync), or `{ fillFromOpenLibrary: true }` to fill its gaps (returns a FillResult). */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  const body = await readValidatedBody(event, BookPatchBody.parse)
  const db = getDb()
  if ('fillFromOpenLibrary' in body) {
    // A FillResult: the book, whether Open Library knew it, and which fields were filled.
    const r = await fillFromOpenLibrary(db, id).catch((err) => { throw createError({ statusCode: 502, statusMessage: `Open Library didn't answer (${err instanceof Error ? err.message : String(err)})` }) })
    if (!r) throw createError({ statusCode: 404, statusMessage: 'No such book' })
    return r
  }
  const book = await updateBook(db, id, body as BookPatch)
  if (!book) throw createError({ statusCode: 404, statusMessage: 'No such book' })
  // The switch, or a new title, changes what is in Chirp Journal.
  pushJournalSoon(db)
  return book
})
