import { getDb } from '../../../db/client'
import { providerOr404 } from '../../../sources/oauthProviders'

export default defineEventHandler(async (event) => {
  const provider = providerOr404(getRouterParam(event, 'provider'))
  try {
    return { authorizeUrl: await provider.authorizeUrl(getDb()) }
  } catch (err) {
    throw createError({ statusCode: 400, statusMessage: err instanceof Error ? err.message : String(err) })
  }
})
