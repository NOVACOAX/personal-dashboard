import { authorize } from '../auth/request'
import { getDb } from '../db/client'

const PUBLIC = ['/api/health', '/api/auth/login', '/api/_auth/']

export default defineEventHandler(async (event) => {
  const path = event.path.split('?')[0]
  if (!path.startsWith('/api/') || PUBLIC.some(p => path === p || (p.endsWith('/') && path.startsWith(p)))) return

  const decision = await authorize(getDb(), getHeader(event, 'authorization'))
  if (decision === 'invalid') throw createError({ statusCode: 401, statusMessage: 'Invalid token' })
  if (decision !== 'session-needed') {
    event.context.device = decision.device
    return
  }
  const session = await getUserSession(event)
  if (!session.user) throw createError({ statusCode: 401, statusMessage: 'Not logged in' })
})
