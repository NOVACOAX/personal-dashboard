import { z } from 'zod'
import { getDb } from '../../../db/client'
import { getSetting, setSetting } from '../../../settings/store'

const Body = z.object({ clientId: z.string().trim().min(10), clientSecret: z.string().trim().min(10) })

export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, Body.parse)
  const db = getDb()
  await setSetting(db, 'spotify.client', body)
  if (!(await getSetting(db, 'spotify.token'))) await setSetting(db, 'spotify.status', 'not-configured')
  return { ok: true }
})
