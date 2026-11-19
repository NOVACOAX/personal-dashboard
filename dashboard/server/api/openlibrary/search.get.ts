import { z } from 'zod'
import { search } from '../../sources/openlibrary/client'

const Q = z.object({ q: z.string().trim().min(2).max(200) })

/** Book search through the server, so the browser never contacts Open Library. */
export default defineEventHandler(async (event) => {
  const { q } = await getValidatedQuery(event, Q.parse)
  try {
    return await search(q)
  } catch (err) {
    throw createError({ statusCode: 502, statusMessage: `Open Library didn't answer (${err instanceof Error ? err.message : String(err)})` })
  }
})
