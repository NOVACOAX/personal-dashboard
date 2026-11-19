import { z } from 'zod'
import { getDb } from '../../db/client'
import { buildTop, parseMusicQuery } from '../../insights/music'

const Kind = z.object({ kind: z.enum(['artists', 'tracks', 'albums']) })

/** The top 8 artists, songs or albums in `?from&to&source`, with each one's rank in the period before. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, (raw: unknown) => ({ ...parseMusicQuery(raw), ...Kind.parse(raw) }))
  return buildTop(getDb(), q.kind, q.from, q.to, q.sources)
})
