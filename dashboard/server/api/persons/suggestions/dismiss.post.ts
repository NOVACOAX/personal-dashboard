import { z } from 'zod'
import { getDb } from '../../../db/client'
import { SUGGESTION_KEY, dismissSuggestion } from '../../../people/relate'

const Body = z.object({ key: z.string().regex(SUGGESTION_KEY) })

/** Hides a suggestion for good. */
export default defineEventHandler(async (event) => {
  const r = Body.safeParse(await readBody(event))
  if (!r.success) throw createError({ statusCode: 400, statusMessage: 'Bad suggestion' })
  await dismissSuggestion(getDb(), r.data.key)
  return { ok: true }
})
