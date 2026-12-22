import { getDb } from '../../db/client'
import { IdParam } from '../../books/params'
import { deleteBook, getBook } from '../../books/store'
import { pushJournalSoon } from '../../sources/chirp/push'

/** Remove a physical book (and its notes and highlights). Kavita books come back with the next sync, so they can't be removed here. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  const db = getDb()
  const book = await getBook(db, id)
  if (!book) throw createError({ statusCode: 404, statusMessage: 'No such book' })
  if (book.source === 'kavita') throw createError({ statusCode: 400, statusMessage: 'Kavita books are removed in Kavita' })
  await deleteBook(db, id)
  pushJournalSoon(db)
  return { ok: true }
})
