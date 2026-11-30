import { z } from 'zod'
import { getDb } from '../../../../db/client'
import { ensureTopic } from '../../../../reminders/devices'

const Params = z.object({ id: z.coerce.number().int().positive() })

export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, Params.parse)
  return { topic: await ensureTopic(getDb(), id) }
})
