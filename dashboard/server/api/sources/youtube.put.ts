import { z } from 'zod'
import { getDb } from '../../db/client'
import { YoutubeKeyError, saveYoutubeKey } from '../../sources/youtube/key'

const Body = z.object({ apiKey: z.string().trim().min(10).nullable() })

/** Save (or with null, remove) the YouTube Data API key used to look up song lengths. */
export default defineEventHandler(async (event) => {
  const { apiKey } = await readValidatedBody(event, Body.parse)
  try {
    await saveYoutubeKey(getDb(), apiKey, fetch)
  } catch (err) {
    if (err instanceof YoutubeKeyError) throw createError({ statusCode: 400, statusMessage: err.message })
    throw err
  }
  return { ok: true }
})
