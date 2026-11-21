/** What's playing right now, as `/api/now` answers it. Pages read this; they never call a source. */
export type NowKind = 'track' | 'episode' | 'film' | 'tv' | 'other'

export type NowItem = {
  source: 'spotify' | 'jellyfin'
  kind: NowKind
  title: string
  /** Artist(s), "Series · S2 E5", or a channel's programme. */
  subtitle: string | null
  /** An `/api/images/...` path, or null for the letter fallback. */
  image: string | null
  isPlaying: boolean
  progressMs: number
  /** Null for live TV. */
  durationMs: number | null
  device: string | null
  client: string | null
  /** ISO time the minute job took this sample. */
  sampledAt: string
  link: string | null
  /** When it was first seen paused (null while playing); an item paused over 10 minutes is no longer "now". */
  pausedSince?: string | null
}

export type NowView = { music: NowItem[]; watching: NowItem[]; at: string }
