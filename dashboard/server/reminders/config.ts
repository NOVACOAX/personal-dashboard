export interface ReminderConfig { ntfyUrl: string, ntfyToken: string, key: Buffer }

/**
 * What reminders need from the server's secrets: where ntfy is, the dashboard's write token, and the key that signs
 * notification buttons (at least 32 bytes, base64). `null` when any is missing, so nothing ever signs with an empty key.
 */
export function reminderConfig(): ReminderConfig | null {
  const ntfyUrl = process.env.NTFY_URL?.trim()
  const ntfyToken = process.env.NTFY_TOKEN?.trim()
  const rawKey = process.env.REMINDER_KEY?.trim()
  if (!ntfyUrl || !ntfyToken || !rawKey) return null
  const key = Buffer.from(rawKey, 'base64')
  if (key.length < 32) return null
  return { ntfyUrl, ntfyToken, key }
}

export const NOT_SET_UP = "Reminders aren't set up on the server"
