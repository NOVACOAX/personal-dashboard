import { z } from 'zod'
import { getDb } from '../../db/client'
import { setSetting } from '../../settings/store'
import { WakaTimeError, wakatimeClient } from '../../sources/wakatime/client'

const Body = z.object({ apiKey: z.string().trim().min(10) })

export default defineEventHandler(async (event) => {
  const { apiKey } = await readValidatedBody(event, Body.parse)
  try {
    await wakatimeClient(apiKey, fetch).me()
  } catch (err) {
    const status = err instanceof WakaTimeError ? err.status : 502
    throw createError({ statusCode: 400, statusMessage: `WakaTime rejected the key (HTTP ${status})` })
  }
  await setSetting(getDb(), 'wakatime.apiKey', apiKey)
  return { ok: true }
})
