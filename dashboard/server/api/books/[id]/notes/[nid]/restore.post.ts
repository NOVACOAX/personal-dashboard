import { getDb } from '../../../../../db/client'
import { NoteParams } from '../../../../../books/params'
import { restoreNote } from '../../../../../books/store'
import { pushJournalSoon } from '../../../../../sources/chirp/push'

export default defineEventHandler(async (event) => {
  const { id, nid } = await getValidatedRouterParams(event, NoteParams.parse)
  const n = await restoreNote(getDb(), id, nid)
  if (!n) throw createError({ statusCode: 404, statusMessage: 'No such note' })
  pushJournalSoon(getDb())
  return n
})
