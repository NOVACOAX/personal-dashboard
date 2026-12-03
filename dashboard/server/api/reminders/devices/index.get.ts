import { getDb } from '../../../db/client'
import { reminderConfig } from '../../../reminders/config'
import { listReminderDevices } from '../../../reminders/devices'
import { newestMacPings } from '../../../reminders/presence'

/**
 * Settings › Reminders: the devices, the ntfy address the phone apps add, and whether the server is set up. A Mac row
 * also carries its newest presence ping and whether Hearth's listener was open then (null for other kinds).
 */
export default defineEventHandler(async () => {
  const db = getDb()
  const [devices, pings] = await Promise.all([listReminderDevices(db), newestMacPings(db)])
  return {
    devices: devices.map((d) => {
      const p = d.kind === 'mac' ? pings.get(d.deviceTokenId) : undefined
      return { ...d, lastPingAt: p?.at.toISOString() ?? null, listening: p ? p.listening : null }
    }),
    ntfyAddress: process.env.NTFY_PUBLIC_URL?.trim() || 'https://home-server.example.ts.net:10001',
    ready: reminderConfig() !== null,
  }
})
