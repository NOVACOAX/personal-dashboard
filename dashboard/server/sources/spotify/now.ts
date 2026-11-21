import type { NowItem } from '../../../shared/types/now'
import type { SpotifyNow } from './live'

/** `spotify:track:ID` / `spotify:episode:ID` → its open.spotify.com page; local files have none. */
function openUrl(uri: string): string | null {
  const m = /^spotify:(track|episode):([A-Za-z0-9]+)$/.exec(uri)
  return m ? `https://open.spotify.com/${m[1]}/${m[2]}` : null
}

/** The `spotify-live` job's latest sample as a "now" item, or null when nothing plays. */
export function nowFromSpotify(now: SpotifyNow | null): NowItem | null {
  const s = now?.sample
  if (!s || typeof s !== 'object' || typeof s.name !== 'string') return null
  const albumId = s.art?.albumId
  return {
    source: 'spotify',
    kind: s.type === 'episode' ? 'episode' : 'track',
    title: s.name,
    subtitle: (s.artists ?? []).map(a => a.name).filter(Boolean).join(', ') || null,
    image: albumId ? `/api/images/spotify-album/${encodeURIComponent(albumId)}` : null,
    isPlaying: Boolean(s.isPlaying),
    progressMs: Number(s.progressMs) || 0,
    durationMs: Number(s.durationMs) || null,
    device: s.deviceName ?? s.deviceType ?? null,
    client: 'Spotify',
    sampledAt: now!.at,
    link: openUrl(s.uri),
    pausedSince: now!.pausedSince ?? null,
  }
}
