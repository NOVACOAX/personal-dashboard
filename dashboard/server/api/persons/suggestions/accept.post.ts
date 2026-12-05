import { z } from 'zod'
import { getDb } from '../../../db/client'
import { answerPeople, routeDeps } from '../../../people/http'
import { SUGGESTION_KEY, acceptSuggestion } from '../../../people/relate'

const Body = z.object({ key: z.string().regex(SUGGESTION_KEY), keep: z.enum(['contact', 'immich']).optional() })

/** Confirms a link or relation suggestion from the People page. */
export default defineEventHandler(async (event) => {
  const r = Body.safeParse(await readBody(event))
  if (!r.success) throw createError({ statusCode: 400, statusMessage: 'Bad suggestion' })
  return answerPeople(() => acceptSuggestion(getDb(), r.data.key, r.data.keep, routeDeps()))
})
