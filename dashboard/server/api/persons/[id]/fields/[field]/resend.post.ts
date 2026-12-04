import { getDb } from '../../../../../db/client'
import { resendField } from '../../../../../people/edit'
import { answerPeople, fieldOf, personIdOf, routeDeps } from '../../../../../people/http'

/** Send again: an edit that couldn't reach Google. */
export default defineEventHandler(async (event) => {
  const id = personIdOf(event)
  const field = fieldOf(event)
  return answerPeople(() => resendField(getDb(), id, field, routeDeps()))
})
