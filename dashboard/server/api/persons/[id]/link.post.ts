import { z } from 'zod'
import { getDb } from '../../../db/client'
import { answerPeople, personIdOf, routeDeps } from '../../../people/http'
import { linkContact } from '../../../people/link'

const Keep = z.enum(['profile', 'contact', 'both'])
const Body = z.object({
  contact: z.string().regex(/^people\/[A-Za-z0-9_-]{1,100}$/),
  keep: z.object({ name: Keep, photo: Keep, phone: Keep, email: Keep, address: Keep, birthday: Keep, notes: Keep }).partial().strict(),
  writeToGoogle: z.boolean().default(false),
  renameInImmich: z.boolean().default(false),
}).strict()

/** Link the profile to a contact with the owner's choices; Google and Immich only on their ticks. */
export default defineEventHandler(async (event) => {
  const id = personIdOf(event)
  const r = Body.safeParse(await readBody(event))
  if (!r.success) throw createError({ statusCode: 400, statusMessage: 'Bad link' })
  return answerPeople(() => linkContact(getDb(), id, r.data, routeDeps()))
})
