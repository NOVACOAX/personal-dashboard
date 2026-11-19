import { z } from 'zod'
import { getDb } from '../../db/client'
import { buildPlays, parseMusicQuery } from '../../insights/music'

const Limit = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) })

/** The newest plays in `?from&to&source`, at most `limit` (default 50). */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, (raw: unknown) => ({ ...parseMusicQuery(raw), ...Limit.parse(raw) }))
  return buildPlays(getDb(), q.from, q.to, q.sources, q.limit)
})
