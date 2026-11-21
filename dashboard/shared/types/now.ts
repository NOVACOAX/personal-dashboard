/** What's playing right now, as `/api/now` answers it. Pages read this; they never call a source. */
export type NowKind = 'track' | 'episode' | 'film' | 'tv' | 'youtube' | 'other'

export type NowItem = {
  /** 'youtube': the YouTube app on the TV, sampled over ADB. */
  source: 'spotify' | 'jellyfin' | 'youtube'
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
  /** When the minute job first saw it playing (Jellyfin); "Your day" draws it from then until now. */
  startedAt?: string
  /** The Jellyfin item behind it, for the day's Watching lane. */
  item?: { id: string; type: string; series: string | null; season: number | null; episode: number | null }
}

export type NowView = { music: NowItem[]; watching: NowItem[]; at: string }
