import { z } from 'zod'
import { getDb } from '../../../db/client'
import { answerPeople, personIdOf } from '../../../people/http'
import { addRelation } from '../../../people/relate'

const Body = z.object({
  otherId: z.number().int().positive(),
  myWord: z.string().trim().min(1).max(40),
  theirWord: z.string().trim().min(1).max(40),
})

/** Adds a relation: `myWord` is what this person is to the other, `theirWord` what the other is to them. */
export default defineEventHandler(async (event) => {
  const id = personIdOf(event)
  const r = Body.safeParse(await readBody(event))
  if (!r.success) throw createError({ statusCode: 400, statusMessage: 'Bad relation' })
  return answerPeople(() => addRelation(getDb(), id, r.data))
})
