import { getDb } from '../../db/client'
import { personIdOf } from '../../people/http'
import { buildProfile } from '../../people/profile'

/** One profile: contact fields with the dashboard's edits, age, relations, Together and Seen. */
export default defineEventHandler(async (event) => {
  const profile = await buildProfile(getDb(), personIdOf(event), new Date())
  if (!profile) throw createError({ statusCode: 404, statusMessage: 'No such person' })
  return profile
})
