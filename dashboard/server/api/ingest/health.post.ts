import { ZodError } from 'zod'
import { getDb } from '../../db/client'
import { ingestHealth } from '../../health/ingest'

/** Upload from the phone app's Health Connect / Apple Health collector (device token, Bearer). */
export default defineEventHandler(async (event) => {
  if (!event.context.device) throw createError({ statusCode: 401, statusMessage: 'Use a device token' })
  const body = await readBody(event)
  try {
    return await ingestHealth(getDb(), body)
  } catch (err) {
    if (err instanceof ZodError) {
      throw createError({ statusCode: 400, statusMessage: `Bad health upload: ${err.issues.slice(0, 3).map(i => `${i.path.join('.')}: ${i.message}`).join('; ')}` })
    }
    throw err
  }
})
