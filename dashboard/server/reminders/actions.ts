import { createHmac, timingSafeEqual } from 'node:crypto'

/** What a notification button does: the Send test check, +1 glass, or Snooze. */
export type ReminderAction = 'test' | 'glass' | 'snooze'
export const ACTIONS: readonly string[] = ['test', 'glass', 'snooze'] satisfies ReminderAction[]

/** base64url HMAC-SHA256 of `${reminderId}:${action}`. */
export function signAction(key: Buffer, reminderId: number, action: ReminderAction): string {
  return createHmac('sha256', key).update(`${reminderId}:${action}`).digest('base64url')
}

/** Constant-time check; false for an unknown action or a signature of the wrong length. */
export function verifyAction(key: Buffer, reminderId: number, action: string, sig: string): boolean {
  if (!ACTIONS.includes(action) || typeof sig !== 'string') return false
  const want = Buffer.from(signAction(key, reminderId, action as ReminderAction))
  const got = Buffer.from(sig)
  return got.length === want.length && timingSafeEqual(got, want)
}

/** The URL a button POSTs to. It is its own auth: the reminder id and action, signed. */
export function actionUrl(base: string, key: Buffer, reminderId: number, action: ReminderAction): string {
  const q = new URLSearchParams({ r: String(reminderId), a: action, s: signAction(key, reminderId, action) })
  return `${base.replace(/\/+$/, '')}/api/reminders/act?${q}`
}
