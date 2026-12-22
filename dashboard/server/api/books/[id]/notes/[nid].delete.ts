import { getDb } from '../../../../db/client'
import { NoteParams } from '../../../../books/params'
import { deleteNote } from '../../../../books/store'
import { pushJournalSoon } from '../../../../sources/chirp/push'

export default defineEventHandler(async (event) => {
  const { id, nid } = await getValidatedRouterParams(event, NoteParams.parse)
  if (!(await deleteNote(getDb(), id, nid))) throw createError({ statusCode: 404, statusMessage: 'No such note' })
  pushJournalSoon(getDb())
  return { ok: true }
})
