import { z } from 'zod'
import { changePassword } from '../../auth/password'
import { getDb } from '../../db/client'

const Body = z.object({ current: z.string(), next: z.string() })
const MESSAGES: Record<string, string> = {
  'wrong-current-password': 'The current password is wrong',
  'password-too-short': 'The new password must be at least 10 characters',
}

export default defineEventHandler(async (event) => {
  // Only a logged-in browser session may change the password, not a device token.
  if (event.context.device) throw createError({ statusCode: 403, statusMessage: 'Device tokens cannot change the password' })
  const { current, next } = await readValidatedBody(event, Body.parse)
  try {
    await changePassword(getDb(), process.env.DASHBOARD_PASSWORD, current, next)
  } catch (err) {
    const code = err instanceof Error ? err.message : ''
    if (MESSAGES[code]) throw createError({ statusCode: 400, statusMessage: MESSAGES[code] })
    throw err
  }
  return { ok: true }
})
