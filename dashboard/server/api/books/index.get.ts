import { getDb } from '../../db/client'
import { bookCounts, listBooks } from '../../books/store'
import { BookQuery } from '../../books/params'
import type { BookSource, BookStatus } from '../../../shared/types/books'

/** The library: `?status&format=kavita|physical&sort=recent|title|author|rating`, with counts for the filters. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, BookQuery.parse)
  const db = getDb()
  const [books, counts] = await Promise.all([listBooks(db, { status: q.status as BookStatus | undefined, source: q.format as BookSource | undefined, sort: q.sort }), bookCounts(db)])
  return { books, counts }
})
