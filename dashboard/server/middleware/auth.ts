import { verifyDeviceToken } from '../auth/tokens'
import { getDb } from '../db/client'

const PUBLIC = ['/api/health', '/api/auth/login', '/api/_auth/']

export default defineEventHandler(async (event) => {
  const path = event.path.split('?')[0]
  if (!path.startsWith('/api/') || PUBLIC.some(p => path === p || (p.endsWith('/') && path.startsWith(p)))) return

  const auth = getHeader(event, 'authorization')
  if (auth?.startsWith('Bearer ')) {
    const device = await verifyDeviceToken(getDb(), auth.slice(7).trim())
    if (device) {
      event.context.device = device
      return
    }
    throw createError({ statusCode: 401, statusMessage: 'Invalid token' })
  }
  const session = await getUserSession(event)
  if (!session.user) throw createError({ statusCode: 401, statusMessage: 'Not logged in' })
})
