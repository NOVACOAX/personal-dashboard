import { getDb } from '../../../../../db/client'
import { useContactsValue } from '../../../../../people/edit'
import { answerPeople, fieldOf, personIdOf } from '../../../../../people/http'

/** Use this: the field follows Contacts again. */
export default defineEventHandler(async (event) => {
  const id = personIdOf(event)
  const field = fieldOf(event)
  await answerPeople(() => useContactsValue(getDb(), id, field))
  return { ok: true }
})
