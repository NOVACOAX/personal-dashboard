import { z } from 'zod'
import { getDb } from '../../../db/client'
import { getSourceConfig, setSourceConfig } from '../../../lib/sourceConfig'
import type { JellyfinConfig } from '../../../sources/jellyfin/client'

const Body = z.object({ userId: z.string().regex(/^[0-9a-f-]{32,36}$/i) })

/** Choose which Jellyfin account is the user's (Jellyfin is shared with someone else). */
export default defineEventHandler(async (event) => {
  const { userId } = await readValidatedBody(event, Body.parse)
  const db = getDb()
  const cfg = await getSourceConfig<JellyfinConfig>(db, 'jellyfin')
  if (!cfg) throw createError({ statusCode: 400, statusMessage: 'Connect Jellyfin first' })
  await setSourceConfig(db, 'jellyfin', { ...cfg, userId })
  return { ok: true }
})
