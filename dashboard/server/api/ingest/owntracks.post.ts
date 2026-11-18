import { getDb } from '../../db/client'
import { ingestOwnTracks } from '../../sources/owntracks/ingest'

/**
 * OwnTracks HTTP mode. Each phone logs in with username "mine" and its own device token as the
 * password (Basic auth); the token's name ("iphone", "android") becomes the device.
 * OwnTracks expects a JSON array back, so the answer is always `[]`.
 */
export default defineEventHandler(async (event) => {
  const device = event.context.device as { name: string } | undefined
  if (!device) throw createError({ statusCode: 401, statusMessage: 'Use a device token (Basic auth password)' })
  const body = await readBody(event).catch(() => null)
  await ingestOwnTracks(getDb(), device.name, body)
  return []
})
