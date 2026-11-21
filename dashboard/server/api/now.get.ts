import { getDb } from '../db/client'
import { freshen, LIVE_JOBS } from '../jobs/freshen'
import { buildNow } from '../now/view'

/**
 * What's playing right now. Reads the minute jobs' samples; a call when they're over a minute old asks them
 * to run first (waiting up to 4 s for Spotify and Jellyfin), so many open pages still mean one source call a minute.
 */
export default defineEventHandler(async () => {
  const db = getDb()
  await freshen(db, LIVE_JOBS, { wait: ['spotify-live', 'jellyfin-now'] })
  return buildNow(db, new Date())
})
