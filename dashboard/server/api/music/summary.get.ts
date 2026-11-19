import { getDb } from '../../db/client'
import { buildMusicSummary, parseMusicQuery } from '../../insights/music'

/** Tiles, listening per day and hour, sources and genres for `?from&to&source`, compared with the period before. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, parseMusicQuery)
  return buildMusicSummary(getDb(), q.from, q.to, q.sources)
})
