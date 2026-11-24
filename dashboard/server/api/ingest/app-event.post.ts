import { ZodError } from 'zod'
import { getDb } from '../../db/client'
import { ingestAppEvent } from '../../sources/screentime/appEvents'

/** The iPhone's live "app opened / closed" feed from Hearth's Shortcuts action (device token, Bearer). */
export default defineEventHandler(async (event) => {
  if (!event.context.device) throw createError({ statusCode: 401, statusMessage: 'Use a device token' })
  const body = await readBody(event)
  try {
    return await ingestAppEvent(getDb(), body)
  } catch (err) {
    if (err instanceof ZodError) {
      throw createError({ statusCode: 400, statusMessage: `Bad app event: ${err.issues.slice(0, 3).map(i => `${i.path.join('.')}: ${i.message}`).join('; ')}` })
    }
    throw err
  }
})
