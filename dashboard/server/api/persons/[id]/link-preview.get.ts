import { z } from 'zod'
import { getDb } from '../../../db/client'
import { answerPeople, personIdOf } from '../../../people/http'
import { linkPreview } from '../../../people/link'

const Query = z.object({ contact: z.string().regex(/^people\/[A-Za-z0-9_-]{1,100}$/) })

/** Link to a contact, step 2: the fields that clash (to choose), and what comes over or stays. */
export default defineEventHandler(async (event) => {
  const id = personIdOf(event)
  const r = Query.safeParse(getQuery(event))
  if (!r.success) throw createError({ statusCode: 400, statusMessage: 'Bad contact' })
  return answerPeople(() => linkPreview(getDb(), id, r.data.contact))
})
