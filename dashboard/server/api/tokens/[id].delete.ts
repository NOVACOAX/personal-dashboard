import { revokeDeviceToken } from '../../auth/tokens'
import { getDb } from '../../db/client'

export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id)) throw createError({ statusCode: 400, statusMessage: 'Bad id' })
  await revokeDeviceToken(getDb(), id)
  return { ok: true }
})
