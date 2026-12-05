import { getDb } from '../../../../db/client'
import { answerPeople, personIdOf } from '../../../../people/http'
import { deleteRelation } from '../../../../people/relate'

/** Removes a relation, from either person's profile. */
export default defineEventHandler(async (event) => {
  const id = personIdOf(event)
  const rid = Number(getRouterParam(event, 'rid'))
  if (!Number.isInteger(rid) || rid <= 0) throw createError({ statusCode: 400, statusMessage: 'Bad relation id' })
  await answerPeople(() => deleteRelation(getDb(), id, rid))
  return { ok: true }
})
