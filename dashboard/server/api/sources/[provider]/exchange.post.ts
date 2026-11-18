import { z } from 'zod'
import { getDb } from '../../../db/client'
import { providerOr404 } from '../../../sources/oauthProviders'

const Body = z.object({ code: z.string().min(1), state: z.string().min(1) })

export default defineEventHandler(async (event) => {
  const provider = providerOr404(getRouterParam(event, 'provider'))
  const { code, state } = await readValidatedBody(event, Body.parse)
  try {
    await provider.finish(getDb(), code, state, fetch)
  } catch (err) {
    throw createError({ statusCode: 400, statusMessage: err instanceof Error ? err.message : String(err) })
  }
  return { ok: true }
})
