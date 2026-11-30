import { getDb } from '../../../db/client'
import { reminderConfig } from '../../../reminders/config'
import { listReminderDevices } from '../../../reminders/devices'

/** Settings › Reminders: the devices, the ntfy address the phone apps add, and whether the server is set up. */
export default defineEventHandler(async () => ({
  devices: await listReminderDevices(getDb()),
  ntfyAddress: process.env.NTFY_PUBLIC_URL?.trim() || 'https://home-server.example.ts.net:10001',
  ready: reminderConfig() !== null,
}))
