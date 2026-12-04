import { z } from 'zod'
import { getDb } from '../../../db/client'
import { EDIT_FIELDS, type EditField, applyEdit } from '../../../people/edit'
import { answerPeople, personIdOf, routeDeps } from '../../../people/http'

const Body = z.object({
  field: z.enum(EDIT_FIELDS as [EditField, ...EditField[]]),
  value: z.unknown(),
  sendToContacts: z.boolean().optional(),
  renameInImmich: z.boolean().optional(),
  etag: z.string().max(500).optional(),
})

/** One edit on a profile: kept here, and sent to Google or Immich only when asked (spec §6.2, §7). */
export default defineEventHandler(async (event) => {
  const id = personIdOf(event)
  const body = await readValidatedBody(event, b => Body.safeParse(b)).then((r) => {
    if (!r.success) throw createError({ statusCode: 400, statusMessage: 'Bad edit' })
    return r.data
  })
  return answerPeople(() => applyEdit(getDb(), id, body, routeDeps()))
})
