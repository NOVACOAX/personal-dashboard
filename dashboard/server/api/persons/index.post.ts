import { z } from 'zod'
import { getDb } from '../../db/client'
import { createPerson } from '../../people/edit'
import { answerPeople, routeDeps } from '../../people/http'

const Body = z.union([
  z.object({ contact: z.string().regex(/^people\/[A-Za-z0-9_-]{1,64}$/) }).strict(),
  z.object({ immichId: z.string().regex(/^[A-Za-z0-9-]{1,64}$/), name: z.string().trim().min(1).max(120) }).strict(),
  z.object({ immichId: z.string().regex(/^[A-Za-z0-9-]{1,64}$/), contact: z.string().regex(/^people\/[A-Za-z0-9_-]{1,64}$/) }).strict(),
])

/** A new profile: Add from contacts, or a face group named or attached to a contact. */
export default defineEventHandler(async (event) => {
  const r = Body.safeParse(await readBody(event))
  if (!r.success) throw createError({ statusCode: 400, statusMessage: 'Give a contact, or a face group and a name or contact' })
  return answerPeople(() => createPerson(getDb(), r.data, routeDeps()))
})
