import { z } from 'zod'
import { getDb } from '../../db/client'
import { buildSpotifyTop } from '../../insights/music'

const Term = z.object({ term: z.enum(['short_term', 'medium_term', 'long_term']).default('short_term') })

/** Spotify's own top artists for `?term`, with movement since the previous saved day. */
export default defineEventHandler(async (event) => {
  const { term } = await getValidatedQuery(event, Term.parse)
  return buildSpotifyTop(getDb(), term)
})
