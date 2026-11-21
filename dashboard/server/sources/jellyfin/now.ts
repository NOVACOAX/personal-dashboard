import type { NowItem, NowKind } from '../../../shared/types/now'
import type { JellyfinSession } from './client'
import { normId } from './map'

/** Setting `jellyfin.now`, written each minute by `jellyfin-now`. */
export type JellyfinNow = { items: NowItem[]; at: string }

const TICKS_PER_MS = 10_000
const LIVE = new Set(['TvChannel', 'Program', 'Recording', 'LiveTvProgram'])

function kindOf(type: string): NowKind {
  if (type === 'Audio') return 'track'
  if (type === 'Episode') return 'episode'
  if (type === 'Movie') return 'film'
  if (LIVE.has(type)) return 'tv'
  return 'other'
}

type Playing = NonNullable<JellyfinSession['NowPlayingItem']>

function subtitleOf(item: Playing, kind: NowKind): string | null {
  if (kind === 'track') return item.Artists?.length ? item.Artists.join(', ') : null
  if (kind === 'episode') {
    const num = item.ParentIndexNumber != null && item.IndexNumber != null ? `S${item.ParentIndexNumber} E${item.IndexNumber}` : null
    return [item.SeriesName, num].filter(Boolean).join(' · ') || null
  }
  if (kind === 'tv') return item.CurrentProgram?.Name ?? item.ChannelName ?? null
  return null
}

/**
 * The user's playing sessions → "now" items. Jellyfin is shared (the TV too), so only `userId`'s sessions count.
 * Live TV has no duration; progress is the session's position as sampled.
 */
export function nowFromSessions(sessions: JellyfinSession[], userId: string, sampledAt: Date, baseUrl: string | null): NowItem[] {
  const base = baseUrl?.trim().replace(/\/+$/, '') || null
  const me = normId(userId)
  return sessions.flatMap((s): NowItem[] => {
    const item = s.NowPlayingItem
    if (!item || !s.UserId || normId(s.UserId) !== me) return []
    const kind = kindOf(item.Type)
    const live = kind === 'tv'
    return [{
      source: 'jellyfin',
      kind,
      title: item.Name,
      subtitle: subtitleOf(item, kind),
      image: `/api/images/jellyfin/${encodeURIComponent(kind === 'track' && item.AlbumId ? item.AlbumId : item.Id)}`,
      isPlaying: !s.PlayState?.IsPaused,
      progressMs: Math.round((s.PlayState?.PositionTicks ?? 0) / TICKS_PER_MS),
      durationMs: live || !item.RunTimeTicks ? null : Math.round(item.RunTimeTicks / TICKS_PER_MS),
      device: s.DeviceName ?? null,
      client: s.Client ?? null,
      sampledAt: sampledAt.toISOString(),
      link: base ? `${base}/web/#/details?id=${encodeURIComponent(item.Id)}` : null,
      item: { id: item.Id, type: item.Type, series: item.SeriesName ?? null, season: item.ParentIndexNumber ?? null, episode: item.IndexNumber ?? null },
    }]
  })
}
