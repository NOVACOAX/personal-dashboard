import { getDb } from '../../../db/client'
import { answerPeople, personIdOf } from '../../../people/http'
import { unlinkContact } from '../../../people/link'

/** Unlink the contact: the profile keeps what it showed; nothing changes in Google. */
export default defineEventHandler(async (event) => {
  const id = personIdOf(event)
  await answerPeople(() => unlinkContact(getDb(), id))
  return { ok: true }
})
