import { z } from 'zod'
import { createDeviceToken } from '../../auth/tokens'
import { getDb } from '../../db/client'
import { setupCode } from '../../lib/appUrls'

const Body = z.object({ name: z.string().trim().min(1).max(60) })

/** A new device token, plus the setup code (shown as a QR) the phone app reads it from. */
export default defineEventHandler(async (event) => {
  const { name } = await readValidatedBody(event, Body.parse)
  const created = await createDeviceToken(getDb(), name)
  return { ...created, setup: setupCode(created.token, name) }
})
