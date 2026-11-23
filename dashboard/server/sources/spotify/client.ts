import type { Sample } from './live'
import { contextOf, pickAlbumImage } from './plays'

const BASE = 'https://api.spotify.com/v1'

/**
 * Local files have a different id in each Spotify source (live: `spotify:local:Artist:Album:Title:secs`,
 * export: none). Use `local:<title>:<artist>` everywhere, as the export import does, so they match.
 */
export function normalizeUri(uri: string, name: string, artist: string | undefined): string {
  return uri?.startsWith('spotify:local:') ? `local:${name}:${artist ?? ''}` : uri
}

export class SpotifyApiError extends Error {
  /** `retryAfterSec`: Spotify's `Retry-After` header on a 429, in seconds, when it sent one. */
  constructor(public status: number, path: string, public retryAfterSec: number | null = null) {
    super(`spotify: HTTP ${status} on ${path}`)
  }
}

function retryAfter(res: Response): number | null {
  const n = Number(res.headers.get('retry-after'))
  return Number.isFinite(n) && n > 0 ? n : null
}

export type RecentItem = {
  played_at: string
  context?: { type: string; uri: string } | null
  track: {
    uri: string
    type?: string
    name: string
    duration_ms: number
    artists: { uri: string; name: string; id?: string }[]
    album?: { id?: string; name: string; images?: { url: string; width?: number | null }[] } | null
  }
}

export function spotifyClient(token: string, fetchFn: typeof fetch) {
  const headers = { Authorization: `Bearer ${token}` }
  async function getUrl(url: string) {
    const res = await fetchFn(url, { headers })
    if (res.status === 204) return null
    if (!res.ok) throw new SpotifyApiError(res.status, url.replace(BASE, ''), res.status === 429 ? retryAfter(res) : null)
    return res.json()
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const get = (path: string): Promise<any> => getUrl(`${BASE}${path}`)
  return {
    get,
    getUrl,
    /**
     * Follows `next` links; handles both `{ items, next }` and wrapped `{ artists: { items, next } }` pages.
     * Stops at `maxItems`: Spotify's top lists are no longer capped at 50 and can run to 10,000+ entries.
     */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async paginate(path: string, maxItems = Number.POSITIVE_INFINITY): Promise<any[]> {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const out: any[] = []
      let url: string | null = `${BASE}${path}`
      while (url && out.length < maxItems) {
        const page = await getUrl(url)
        const container = page?.items ? page : page?.artists ?? page?.tracks ?? page
        out.push(...(container?.items ?? []))
        url = container?.next ?? null
      }
      return out.slice(0, maxItems)
    },
    /** `GET /me/player`: the same fields as currently-playing, plus the device's name. 204 = nothing plays. */
    async currentlyPlaying(): Promise<Sample | null> {
      const res = await get('/me/player?additional_types=episode')
      const item = res?.item
      if (!item) return null
      const isEpisode = item.type === 'episode'
      return {
        isPlaying: Boolean(res.is_playing),
        progressMs: Number(res.progress_ms ?? 0),
        uri: normalizeUri(item.uri, item.name, item.artists?.[0]?.name),
        type: isEpisode ? 'episode' : 'track',
        name: item.name,
        artists: isEpisode
          ? [{ uri: item.show?.uri ?? '', name: item.show?.name ?? '' }]
          : (item.artists ?? []).map((a: { uri: string; name: string }) => ({ uri: a.uri, name: a.name })),
        album: isEpisode ? item.show?.name ?? null : item.album?.name ?? null,
        durationMs: Number(item.duration_ms ?? 0),
        deviceType: res.device?.type ?? null,
        deviceName: res.device?.name ?? null,
        art: {
          albumId: isEpisode ? null : item.album?.id ?? null,
          albumImage: pickAlbumImage(isEpisode ? item.images ?? item.show?.images : item.album?.images),
          artistIds: isEpisode ? [] : (item.artists ?? []).map((a: { id?: string }) => a.id).filter((id: unknown): id is string => typeof id === 'string'),
          context: contextOf(res.context),
        },
      }
    },
    async recentlyPlayed(after?: number): Promise<RecentItem[]> {
      const q = after ? `&after=${after}` : ''
      const res = await get(`/me/player/recently-played?limit=50${q}`)
      return res?.items ?? []
    },
  }
}

export type SpotifyClient = ReturnType<typeof spotifyClient>
