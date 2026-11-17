import { z } from 'zod'
import { checkLogin } from '../../auth/password'
import { getDb } from '../../db/client'

const Body = z.object({ password: z.string() })

export default defineEventHandler(async (event) => {
  const { password } = await readValidatedBody(event, Body.parse)
  if (!(await checkLogin(getDb(), process.env.DASHBOARD_PASSWORD, password))) {
    throw createError({ statusCode: 401, statusMessage: 'Wrong password' })
  }
  await setUserSession(event, { user: { name: 'mine' } })
  return { ok: true }
})
