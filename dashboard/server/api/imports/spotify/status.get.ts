import { getDb } from '../../../db/client'
import { getSetting } from '../../../settings/store'

/** Progress of the latest Spotify import (Settings polls this). */
export default defineEventHandler(async () => (await getSetting(getDb(), 'spotify.import')) ?? { state: 'none' })
