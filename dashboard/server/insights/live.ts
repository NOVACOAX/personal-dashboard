import { excludedItemIds, isExcluded } from '../sources/jellyfin/excluded'
import type { Db } from '../db/client'
import type { EventRow } from '../events/store'
import { getSetting } from '../settings/store'
import type { NowItem } from '../../shared/types/now'
import type { LiveState, SpotifyNow } from '../sources/spotify/live'
import type { JellyfinNow } from '../sources/jellyfin/now'
import { isFresh } from '../now/view'

const FRESH_MS = 3 * 60_000
const SAVED_SLACK_MS = 2 * 60_000

/** An event that isn't stored: no row id (negative ids never match one). */
function liveRow(id: number, source: string, kind: string, startAt: Date, endAt: Date, data: Record<string, unknown>, device: string | null): EventRow {
  return {
    id: -id, source, kind, startAt, endAt, utcOffsetMin: null, device, externalId: `live:${source}:${id}`,
    provisional: true, data: { ...data, live: true }, createdAt: endAt, updatedAt: endAt,
  } as unknown as EventRow
}

/**
 * What's playing now as events, so "Your day" shows it before the source saves it (Spotify saves a song when
 * it ends; Jellyfin's Playback Reporting row appears soon after a play starts and grows until it stops).
 * From the minute jobs' samples only; a sample over 3 minutes old adds nothing. A Jellyfin play already
 * saved isn't doubled.
 */
export async function liveEvents(db: Db, now: Date, saved: EventRow[]): Promise<EventRow[]> {
  const [state, spNow, jfNow, excluded] = await Promise.all([
    getSetting<LiveState>(db, 'spotify.live'),
    getSetting<SpotifyNow>(db, 'spotify.now'),
    getSetting<JellyfinNow>(db, 'jellyfin.now'),
    excludedItemIds(db),
  ])
  const out: EventRow[] = []
  const t = now.getTime()

  if (state && !state.ended && spNow && t - Date.parse(spNow.at) <= FRESH_MS && state.meta) {
    const end = spNow.sample?.isPlaying ? now : new Date(state.lastSeenAt)
    const start = new Date(state.startedAt)
    if (end > start) {
      const m = state.meta
      out.push(liveRow(1, 'spotify', 'play', start, end, { origin: 'live', uri: m.uri, type: m.type, name: m.name, artists: m.artists, album: m.album }, m.deviceType))
    }
  }

  const items: NowItem[] = Array.isArray(jfNow?.items) ? jfNow.items : []
  items.forEach((i, n) => {
    if (!i.item || !i.startedAt || !isFresh(i, now) || isExcluded(excluded, i.item.id)) return
    const start = new Date(i.startedAt)
    const already = saved.some(e => e.source === 'jellyfin' && e.kind === 'watch'
      && (e.data as Record<string, unknown>)?.itemId === i.item!.id && (e.endAt ?? e.startAt).getTime() >= start.getTime() - SAVED_SLACK_MS)
    if (already) return
    const end = i.isPlaying ? now : new Date(i.pausedSince ?? i.sampledAt)
    if (end <= start) return
    out.push(liveRow(10 + n, 'jellyfin', 'watch', start, end, {
      itemId: i.item.id, name: i.title, itemType: i.item.type, series: i.item.series, season: i.item.season, episode: i.item.episode,
      artists: i.kind === 'track' && i.subtitle ? i.subtitle.split(', ').map(name => ({ name })) : undefined,
      client: i.client, device: i.device,
    }, i.device))
  })
  return out
}
