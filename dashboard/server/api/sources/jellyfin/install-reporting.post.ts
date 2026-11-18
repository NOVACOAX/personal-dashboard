import { getDb } from '../../../db/client'
import { getSourceConfig } from '../../../lib/sourceConfig'
import { type JellyfinConfig, jellyfinClient } from '../../../sources/jellyfin/client'
import { ensurePlaybackReporting } from '../../../sources/jellyfin/install'

export default defineEventHandler(async () => {
  const cfg = await getSourceConfig<JellyfinConfig>(getDb(), 'jellyfin')
  if (!cfg) throw createError({ statusCode: 400, statusMessage: 'Connect Jellyfin first' })
  return { result: await ensurePlaybackReporting(jellyfinClient(cfg, fetch)) }
})
