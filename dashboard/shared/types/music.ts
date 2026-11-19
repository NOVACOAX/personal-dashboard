export type MusicSource = 'spotify' | 'jellyfin' | 'youtube'
export const MUSIC_SOURCES: MusicSource[] = ['spotify', 'jellyfin', 'youtube']

export type Play = {
  at: string
  minutes: number
  title: string
  artists: string[]
  album: string | null
  source: MusicSource
  skipped: boolean
  /** An `/api/images/...` path, or null. */
  image: string | null
}

export type Compared<T> = { value: T; previous: T }

export type MusicSummary = {
  tiles: {
    minutes: Compared<number>
    plays: Compared<number>
    distinctTracks: Compared<number>
    artists: Compared<number>
    newArtists: Compared<number>
    skippedPct: Compared<number>
    topGenre: Compared<string | null>
    likedSongs: Compared<number | null>
  }
  perDay: { date: string; bySource: Record<MusicSource, number>; previous: number }[]
  bySource: Record<MusicSource, number>
  perHour: number[]
  /** The top 7 genres plus "Other"; `share` and `previousShare` are percentages of genre time. */
  genres: { name: string; minutes: number; share: number; previousShare: number }[]
  youtubeMissingKey: boolean
  /** For the callouts: whether each import has happened, and Spotify's first play. */
  imports: { spotifyExport: boolean; youtube: boolean; spotifyFirstPlay: string | null }
}

export type TopKind = 'artists' | 'tracks' | 'albums'
export type TopRow = { rank: number; name: string; sub: string; value: number; previousRank: number | null; image: string | null }
export type PlaylistCard = { id: string; name: string; tracks: number | null; image: string | null; playsInRange: number; url: string }
export type SpotifyTerm = 'short_term' | 'medium_term' | 'long_term'
export type SpotifyTopRow = { rank: number; name: string; image: string | null; movement: number | 'new' | null }
