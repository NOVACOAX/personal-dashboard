import { getDb } from '../../db/client'
import { RangeQuery } from '../../places/range'
import { buildPlaylists } from '../../insights/music'

/** Spotify playlists with the plays from each in `?from&to`. */
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, RangeQuery.parse)
  return buildPlaylists(getDb(), q.from, q.to)
})
