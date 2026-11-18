import { z } from 'zod'
import { getDb } from '../../../db/client'
import { getSetting, setSetting } from '../../../settings/store'
import { providerOr404 } from '../../../sources/oauthProviders'

const Body = z.object({ clientId: z.string().trim().min(10), clientSecret: z.string().trim().min(10) })

/** Save an OAuth app's client ID and secret (Spotify, Google). */
export default defineEventHandler(async (event) => {
  const provider = providerOr404(getRouterParam(event, 'provider'))
  const body = await readValidatedBody(event, Body.parse)
  const db = getDb()
  await setSetting(db, `${provider.name}.client`, body)
  if (!(await getSetting(db, `${provider.name}.token`))) await setSetting(db, `${provider.name}.status`, 'not-configured')
  return { ok: true }
})
