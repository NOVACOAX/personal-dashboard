import { type RecentItem, normalizeUri } from './client'
import { type Play, contextOf, pickAlbumImage } from './plays'

export function recentToPlays(items: RecentItem[]): Play[] {
  return items.map(({ track, played_at, context }) => ({
    origin: 'recent',
    uri: normalizeUri(track.uri, track.name, track.artists?.[0]?.name),
    type: track.uri?.startsWith('spotify:local:') ? 'local' : track.type === 'episode' ? 'episode' : 'track',
    name: track.name,
    artists: (track.artists ?? []).map(a => ({ uri: a.uri, name: a.name })),
    album: track.album?.name ?? null,
    endAt: new Date(played_at),
    msPlayed: track.duration_ms,
    msPlayedEstimated: true,
    art: {
      albumId: track.album?.id ?? null,
      albumImage: pickAlbumImage(track.album?.images),
      artistIds: (track.artists ?? []).map(a => a.id).filter((id): id is string => typeof id === 'string'),
      context: contextOf(context),
    },
  }))
}
