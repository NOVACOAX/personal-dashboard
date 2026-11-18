import { getDb } from '../../../db/client'
import { getSourceConfig } from '../../../lib/sourceConfig'
import { type JellyfinConfig, jellyfinClient } from '../../../sources/jellyfin/client'

/** Jellyfin's users, so Settings can pick the user's account (Jellyfin is shared). */
export default defineEventHandler(async () => {
  const cfg = await getSourceConfig<JellyfinConfig>(getDb(), 'jellyfin')
  if (!cfg) throw createError({ statusCode: 400, statusMessage: 'Connect Jellyfin first' })
  return jellyfinClient(cfg, fetch).users()
})
