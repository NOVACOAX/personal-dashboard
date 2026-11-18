import { z } from 'zod'
import { getDb } from '../../db/client'
import { updatePlace } from '../../places/store'

const Params = z.object({ id: z.coerce.number().int().positive() })
const Body = z.object({ name: z.string().trim().min(1).max(80).optional(), isHome: z.boolean().optional() })
  .refine(b => b.name !== undefined || b.isHome !== undefined, 'Give a name or isHome')

export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, Params.parse)
  const patch = await readValidatedBody(event, Body.parse)
  if (!(await updatePlace(getDb(), id, patch))) throw createError({ statusCode: 404, statusMessage: 'No such place' })
  return { ok: true }
})
