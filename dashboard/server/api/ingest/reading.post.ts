import { getDb } from '../../db/client'
import { ReadingIngestError, ingestReading } from '../../sources/hearth/reading'

/** Hearth's reading log: one session of its Kavita reader, sent through the outbox (device token, Bearer). */
export default defineEventHandler(async (event) => {
  if (!event.context.device) throw createError({ statusCode: 401, statusMessage: 'Use a device token' })
  try {
    return await ingestReading(getDb(), await readBody(event))
  } catch (err) {
    if (err instanceof ReadingIngestError) throw createError({ statusCode: err.status, statusMessage: err.message })
    throw err
  }
})
