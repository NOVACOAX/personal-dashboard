import type { Db } from '../db/client'
import { getSetting } from '../settings/store'
import type { NowItem, NowView } from '../../shared/types/now'
import type { SpotifyNow } from '../sources/spotify/live'
import type { JellyfinNow } from '../sources/jellyfin/now'
import { nowFromSpotify } from '../sources/spotify/now'
import { excludedItemIds, isExcluded } from '../sources/jellyfin/excluded'

const FRESH_MS = 3 * 60_000
const PAUSED_MS = 10 * 60_000

/** A sample older than 3 minutes means the minute job stopped (restart, expired token): not "playing now". */
export function isFresh(item: NowItem, now: Date): boolean {
  const at = Date.parse(item.sampledAt)
  return Number.isFinite(at) && now.getTime() - at <= FRESH_MS
}

/** What's playing, from the minute jobs' samples only: never calls a source. */
export async function buildNow(db: Db, now: Date): Promise<NowView> {
  const [spotify, jellyfin, excluded] = await Promise.all([
    getSetting<SpotifyNow>(db, 'spotify.now'),
    getSetting<JellyfinNow>(db, 'jellyfin.now'),
    excludedItemIds(db),
  ])
  const sp = spotify && typeof spotify === 'object' ? nowFromSpotify(spotify) : null
  // A trailer (Jellyfin's Trailers library) is never "now watching".
  const jf = (Array.isArray(jellyfin?.items) ? jellyfin.items : []).filter(i => !isExcluded(excluded, i.item?.id))
  // Left paused (a Spotify app open all evening): after 10 minutes it is no longer "now".
  const stillNow = (i: NowItem) => isFresh(i, now) && !(i.pausedSince && now.getTime() - Date.parse(i.pausedSince) > PAUSED_MS)
  const fresh = (items: (NowItem | null)[]) => items.filter((i): i is NowItem => Boolean(i) && stillNow(i!))
  return {
    music: fresh([sp, ...jf.filter(i => i.kind === 'track')]),
    watching: fresh(jf.filter(i => i.kind !== 'track')),
    at: now.toISOString(),
  }
}
