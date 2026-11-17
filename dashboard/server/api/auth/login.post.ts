import { z } from 'zod'
import { passwordMatches } from '../../auth/password'

const Body = z.object({ password: z.string() })

export default defineEventHandler(async (event) => {
  const { password } = await readValidatedBody(event, Body.parse)
  if (!passwordMatches(process.env.DASHBOARD_PASSWORD, password)) {
    throw createError({ statusCode: 401, statusMessage: 'Wrong password' })
  }
  await setUserSession(event, { user: { name: 'mine' } })
  return { ok: true }
})
