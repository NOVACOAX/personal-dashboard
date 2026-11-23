import type { Db } from '../../db/client'
import { getSetting, setSetting } from '../../settings/store'
import type { SpotifyApiError } from './client'

/**
 * Track and artist lookups (album art backfill, new artists in the snapshot) are extras: when Spotify answers
 * one with 429 they all stop until its `Retry-After` has passed, so the jobs that record plays (live, recent)
 * keep Spotify's goodwill. No header → an hour; never more than a day.
 */
const KEY = 'spotify.lookupsPausedUntil'
const DEFAULT_SEC = 3600
const MAX_SEC = 24 * 3600

export async function lookupsPausedUntil(db: Db, now: Date): Promise<string | null> {
  const until = await getSetting<string>(db, KEY)
  return until && Date.parse(until) > now.getTime() ? until : null
}

export async function pauseLookups(db: Db, now: Date, err: SpotifyApiError): Promise<string> {
  const sec = Math.min(err.retryAfterSec ?? DEFAULT_SEC, MAX_SEC)
  const until = new Date(now.getTime() + sec * 1000).toISOString()
  await setSetting(db, KEY, until)
  return until
}
