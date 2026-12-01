import { getDb } from '../../db/client'
import { PresenceBody, storePresence } from '../../reminders/presence'

const FUTURE_MS = 5 * 60_000

/**
 * Hearth's "in use" ping (device token): `{ at: ISO-8601 with offset, idleSec: 0–86400, video: boolean }`. Phones send
 * idleSec 0. The device's kind comes from Settings › Reminders, never from the body.
 */
export default defineEventHandler(async (event) => {
  const device = event.context.device as { id: number } | undefined
  if (!device) throw createError({ statusCode: 401, statusMessage: 'Use a device token' })
  const parsed = PresenceBody.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: `Bad presence: ${parsed.error.issues.slice(0, 3).map(i => `${i.path.join('.')}: ${i.message}`).join('; ')}` })
  }
  if (new Date(parsed.data.at).getTime() > Date.now() + FUTURE_MS) {
    throw createError({ statusCode: 400, statusMessage: 'Bad presence: at is in the future' })
  }
  await storePresence(getDb(), device.id, parsed.data)
  return { ok: true as const }
})
