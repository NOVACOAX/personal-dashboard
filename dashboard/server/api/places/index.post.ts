import { z } from 'zod'
import { getDb } from '../../db/client'
import { createPlace } from '../../places/store'

const Body = z.object({
  name: z.string().trim().min(1).max(80),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  category: z.string().trim().max(40).optional(),
})

export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, Body.parse)
  return { id: await createPlace(getDb(), body) }
})
