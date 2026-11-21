import { z } from 'zod'
import { getDb } from '../../../db/client'
import { unhideStay } from '../../../places/hidden'

const Params = z.object({ id: z.coerce.number().int().positive() })

/** Undoes a hide. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, Params.parse)
  if (!(await unhideStay(getDb(), id))) throw createError({ statusCode: 404, statusMessage: 'Not hidden' })
  return { ok: true }
})
