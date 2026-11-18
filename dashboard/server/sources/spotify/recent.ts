import { type RecentItem, normalizeUri } from './client'
import type { Play } from './plays'

export function recentToPlays(items: RecentItem[]): Play[] {
  return items.map(({ track, played_at }) => ({
    origin: 'recent',
    uri: normalizeUri(track.uri, track.name, track.artists?.[0]?.name),
    type: track.uri?.startsWith('spotify:local:') ? 'local' : track.type === 'episode' ? 'episode' : 'track',
    name: track.name,
    artists: (track.artists ?? []).map(a => ({ uri: a.uri, name: a.name })),
    album: track.album?.name ?? null,
    endAt: new Date(played_at),
    msPlayed: track.duration_ms,
    msPlayedEstimated: true,
  }))
}
