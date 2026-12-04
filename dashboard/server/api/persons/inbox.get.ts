import { getDb } from '../../db/client'
import { facesToName, listSuggestions } from '../../people/suggestions'

/** The People page's to-dos: faces to name and suggestions to confirm. */
export default defineEventHandler(async () => {
  const db = getDb()
  const [faces, suggestions] = await Promise.all([facesToName(db), listSuggestions(db)])
  return { faces, suggestions }
})
