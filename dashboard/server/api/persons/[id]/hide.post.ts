import { getDb } from '../../../db/client'
import { hidePerson } from '../../../people/edit'
import { answerPeople, personIdOf } from '../../../people/http'

/** Remove from People. Nothing changes in Google or Immich. */
export default defineEventHandler(async (event) => {
  const id = personIdOf(event)
  await answerPeople(() => hidePerson(getDb(), id, new Date()))
  return { ok: true }
})
