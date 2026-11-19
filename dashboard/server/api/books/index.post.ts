import { getDb } from '../../db/client'
import { addFromOpenLibrary } from '../../books/openLibrary'
import { NewBook } from '../../books/params'

/** Add a physical book, by hand or from an Open Library search result (which fills description and genres). */
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, NewBook.parse)
  setResponseStatus(event, 201)
  return addFromOpenLibrary(getDb(), body)
})
