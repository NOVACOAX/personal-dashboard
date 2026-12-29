import { getDb } from '../../../../db/client'
import { NoteParams, NotePatch } from '../../../../books/params'
import { setNoteJournal } from '../../../../books/store'
import { pushJournalSoon } from '../../../../sources/chirp/push'

/** `{ journal: true | false | null }`: send this note to Chirp Journal, keep it out, or follow the book's switch. */
export default defineEventHandler(async (event) => {
  const { id, nid } = await getValidatedRouterParams(event, NoteParams.parse)
  const { journal } = await readValidatedBody(event, NotePatch.parse)
  const note = await setNoteJournal(getDb(), id, nid, journal)
  if (!note) throw createError({ statusCode: 404, statusMessage: 'No such note' })
  pushJournalSoon(getDb())
  return note
})
