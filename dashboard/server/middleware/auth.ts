import { requiresAuth } from '../auth/public'
import { authorize } from '../auth/request'
import { getDb } from '../db/client'

export default defineEventHandler(async (event) => {
  const path = event.path.split('?')[0]
  if (!requiresAuth(path)) return

  const decision = await authorize(getDb(), getHeader(event, 'authorization'))
  if (decision === 'invalid') throw createError({ statusCode: 401, statusMessage: 'Invalid token' })
  if (decision !== 'session-needed') {
    event.context.device = decision.device
    return
  }
  const session = await getUserSession(event)
  if (!session.user) throw createError({ statusCode: 401, statusMessage: 'Not logged in' })
})
