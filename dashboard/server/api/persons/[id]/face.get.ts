import { getDb } from '../../../db/client'
import { personIdOf } from '../../../people/http'
import { facePath } from '../../../people/profile'
import { getPerson } from '../../../people/store'

/** The person's face (picked photo, Immich crop or contact photo), as a redirect to that image; 404 → initials. */
export default defineEventHandler(async (event) => {
  const db = getDb()
  const p = await getPerson(db, personIdOf(event))
  const path = p && !p.hiddenAt ? await facePath(db, p) : null
  if (!path) throw createError({ statusCode: 404, statusMessage: 'No face' })
  return sendRedirect(event, path, 302)
})
