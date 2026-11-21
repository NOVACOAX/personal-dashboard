import type { NewEvent } from '../../events/store'
import { fromLocal } from '../../lib/dates'
import type { JellyfinItem } from './client'

const TICKS_PER_SEC = 10_000_000
/** Jellyfin user ids, compared without dashes or case (the API and Settings may spell them either way). */
export const normId = (id: string) => id.replace(/-/g, '').toLowerCase()

function itemData(item: JellyfinItem | undefined) {
  if (!item) return {}
  return {
    name: item.Name,
    itemType: item.Type,
    series: item.SeriesName ?? null,
    seriesId: item.SeriesId ?? null,
    seriesPrimaryImage: item.SeriesPrimaryImageTag ?? null,
    season: item.ParentIndexNumber ?? null,
    episode: item.IndexNumber ?? null,
    genres: item.Genres ?? [],
    year: item.ProductionYear ?? null,
    runtimeSec: item.RunTimeTicks ? Math.round(item.RunTimeTicks / TICKS_PER_SEC) : null,
    // Songs: who and from which album, for the Music page.
    ...(item.Type === 'Audio' ? { artists: item.Artists ?? [], album: item.Album ?? null } : {}),
  }
}

/**
 * Playback Reporting rows → watch events. Only `userId`'s plays are kept: Jellyfin is shared with
 * someone outside the home. The plugin stores DateCreated in the server's local time (Africa/Nairobi).
 */
export function reportingRowsToEvents(
  rows: Record<string, string>[],
  itemsById: Map<string, JellyfinItem>,
  userId: string,
): NewEvent[] {
  const me = normId(userId)
  return rows.filter(r => normId(r.UserId) === me).map((r) => {
    const startAt = fromLocal(r.DateCreated)
    const durationSec = Number(r.PlayDuration) || 0
    return {
      source: 'jellyfin',
      kind: 'watch',
      startAt,
      endAt: new Date(startAt.getTime() + durationSec * 1000),
      externalId: `pr:${r.rowid}`,
      data: {
        itemId: r.ItemId,
        name: r.ItemName,
        itemType: r.ItemType,
        ...itemData(itemsById.get(r.ItemId)),
        client: r.ClientName,
        device: r.DeviceName,
        playMethod: r.PlaybackMethod,
        durationSec,
      },
    }
  })
}

/** Jellyfin's own "played" markers, for history from before Playback Reporting existed (no real durations). */
export function playedToEvents(items: JellyfinItem[], before: Date): NewEvent[] {
  return items
    .filter(i => i.UserData?.LastPlayedDate && new Date(i.UserData.LastPlayedDate) < before)
    .map((i) => {
      const startAt = new Date(i.UserData!.LastPlayedDate!)
      const runtimeSec = i.RunTimeTicks ? Math.round(i.RunTimeTicks / TICKS_PER_SEC) : 0
      return {
        source: 'jellyfin',
        kind: 'watch',
        startAt,
        endAt: new Date(startAt.getTime() + runtimeSec * 1000),
        externalId: `played:${i.Id}`,
        data: { itemId: i.Id, ...itemData(i), origin: 'played-flag', playCount: i.UserData?.PlayCount ?? 1 },
      }
    })
}
