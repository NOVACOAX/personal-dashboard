import { z } from 'zod'
import { getDb } from '../../../../db/client'
import { hideStay } from '../../../../places/hidden'

const Params = z.object({ id: z.coerce.number().int().positive() })

/** Hides a visit (the stay event with this id) from the map, the list and the totals. `hiddenId` is for Undo. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, Params.parse)
  const r = await hideStay(getDb(), id)
  if (!r) throw createError({ statusCode: 404, statusMessage: 'No such visit' })
  return r
})
