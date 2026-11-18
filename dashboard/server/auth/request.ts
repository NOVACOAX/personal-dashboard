import type { Db } from '../db/client'
import { verifyDeviceToken } from './tokens'

export type AuthDecision = 'session-needed' | 'invalid' | { device: { id: number; name: string } }

/**
 * Decide how an API request authenticates from its Authorization header:
 * a device token as Bearer, or as the password of Basic auth (OwnTracks' HTTP mode can only send Basic).
 */
export async function authorize(db: Db, header: string | undefined): Promise<AuthDecision> {
  if (!header) return 'session-needed'
  let token: string | null = null
  if (header.startsWith('Bearer ')) {
    token = header.slice(7).trim()
  } else if (header.startsWith('Basic ')) {
    const decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8')
    const colon = decoded.indexOf(':')
    token = colon >= 0 ? decoded.slice(colon + 1) : null
  } else {
    return 'session-needed'
  }
  if (!token) return 'invalid'
  const device = await verifyDeviceToken(db, token)
  return device ? { device } : 'invalid'
}
