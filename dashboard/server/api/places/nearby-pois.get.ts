import { z } from 'zod'
import { nearbyPois } from '../../maps/pois'

const Query = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
})

/** Named places of interest around a point (from the self-hosted map tiles); [] when the map is not installed. */
export default defineEventHandler(async (event) => {
  const { lat, lon } = await getValidatedQuery(event, Query.parse)
  return nearbyPois(lat, lon)
})
