import { ZodError } from 'zod'
import { getDb } from '../../db/client'
import { ingestWeb } from '../../sources/web/ingest'

/** Website time from browser-extension/ (device token, Bearer). */
export default defineEventHandler(async (event) => {
  const device = event.context.device as { name: string } | undefined
  if (!device) throw createError({ statusCode: 401, statusMessage: 'Use a device token' })
  try {
    return await ingestWeb(getDb(), device.name, await readBody(event))
  } catch (err) {
    if (err instanceof ZodError) throw createError({ statusCode: 400, statusMessage: `Bad website-time upload: ${err.issues[0]?.message}` })
    throw err
  }
})
