import { z } from 'zod'
import { createDeviceToken } from '../../auth/tokens'
import { getDb } from '../../db/client'

const Body = z.object({ name: z.string().trim().min(1).max(60) })

export default defineEventHandler(async (event) => {
  const { name } = await readValidatedBody(event, Body.parse)
  return createDeviceToken(getDb(), name)
})
