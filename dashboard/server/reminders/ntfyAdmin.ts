import { randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { reminderDevice } from '../db/schema'
import type { ReminderConfig } from './config'
import { NtfyError } from './ntfy'

const TIMEOUT_MS = 10_000

async function call<T>(cfg: ReminderConfig, method: string, path: string, body: unknown, fetchImpl: typeof fetch): Promise<T> {
  let res: Response
  try {
    res = await fetchImpl(`${cfg.ntfyUrl.replace(/\/+$/, '')}${path}`, {
      method,
      headers: { 'Authorization': `Bearer ${cfg.ntfyAdminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new NtfyError('ntfy unreachable')
  }
  if (!res.ok) throw new NtfyError(`ntfy answered ${res.status}`)
  return await res.json().catch(() => ({})) as T
}

/**
 * A device's own ntfy login: user `dev-<id>` (with a random password nobody keeps), read-only on that device's topic
 * and nothing else, and a token that never expires. Made once through ntfy's admin API and stored on the device's row.
 * The device must already have a topic.
 */
export async function ensureDeviceAccess(db: Db, cfg: ReminderConfig, deviceTokenId: number, fetchImpl: typeof fetch = fetch): Promise<{ user: string, token: string }> {
  const [row] = await db.select().from(reminderDevice).where(eq(reminderDevice.deviceTokenId, deviceTokenId))
  if (!row) throw new NtfyError('This device has no topic yet')
  if (row.ntfyUser && row.ntfyToken) return { user: row.ntfyUser, token: row.ntfyToken }
  if (!cfg.ntfyAdminToken) throw new NtfyError('No ntfy admin token on the server')

  const user = `dev-${deviceTokenId}`
  // PUT upserts the user, so a half-finished earlier attempt is simply redone.
  await call(cfg, 'PUT', '/v1/users', { username: user, password: randomBytes(24).toString('hex') }, fetchImpl)
  await call(cfg, 'PUT', '/v1/users/access', { username: user, topic: row.topic, permission: 'read-only' }, fetchImpl)
  const { token } = await call<{ token?: unknown }>(cfg, 'POST', '/v1/users/tokens', { username: user, label: 'reminders', expires: 0 }, fetchImpl)
  if (typeof token !== 'string' || !token) throw new NtfyError('ntfy answered without a token')
  await db.update(reminderDevice).set({ ntfyUser: user, ntfyToken: token }).where(eq(reminderDevice.deviceTokenId, deviceTokenId))
  return { user, token }
}
