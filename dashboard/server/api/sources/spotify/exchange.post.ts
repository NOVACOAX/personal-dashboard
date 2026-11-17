import { z } from 'zod'
import { getDb } from '../../../db/client'
import { getSetting, setSetting } from '../../../settings/store'
import { SPOTIFY_REDIRECT_URI, exchangeCode } from '../../../sources/spotify/auth'

const Body = z.object({ code: z.string().min(1), state: z.string().min(1) })

export default defineEventHandler(async (event) => {
  const { code, state } = await readValidatedBody(event, Body.parse)
  const db = getDb()
  const expected = await getSetting<string>(db, 'spotify.oauthState')
  if (!expected || expected !== state) throw createError({ statusCode: 400, statusMessage: 'OAuth state mismatch; start again' })
  await setSetting(db, 'spotify.oauthState', null)
  await exchangeCode(db, code, SPOTIFY_REDIRECT_URI, fetch)
  return { ok: true }
})
