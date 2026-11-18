import { getDb } from '../../db/client'
import { placesCountries } from '../../places/countries'

/** Countries and towns, all time: from the trail, and from Immich photo locations before the trail started. */
export default defineEventHandler(() => placesCountries(getDb()))
