export type Compared<T> = { value: T; previous: T }

export type WatchingSummary = {
  tiles: {
    minutes: Compared<number>
    /** Live TV (Jellyfin) and YouTube minutes; both are inside `minutes`. */
    tvMinutes: Compared<number>
    youtubeMinutes: Compared<number>
    episodes: Compared<number>
    films: Compared<number>
    inProgress: Compared<number>
    topGenre: Compared<string | null>
    /** Median start time 'HH:MM' (Nairobi); starts before 05:00 count as late the evening before. */
    usualStart: Compared<string | null>
  }
  perWeek: { weekStart: string; seriesMin: number; filmMin: number; tvMin: number; youtubeMin: number }[]
  byKind: { kind: 'film' | 'series' | 'tv' | 'youtube'; minutes: number }[]
  genres: { name: string; minutes: number }[]
  series: { name: string; episodes: number }[]
  perHour: number[]
  /** The newest film watched in the range, for the Films tile note. */
  latestFilm: string | null
  /** TV YouTube in the range not yet matched to the user's account (shown, not counted). */
  youtubeUnmatchedMinutes: number
}

export type ContinueItem = {
  itemId: string
  title: string
  sub: string
  /** 0–1; 0 for "next up". */
  progress: number
  kind: 'episode' | 'film'
  nextUp: boolean
  image: string
}

export type HistoryRow = {
  at: string | null
  date: string
  itemId: string
  title: string
  episodeTitle: string | null
  season: number | null
  episode: number | null
  genres: string[]
  watchedMin: number | null
  runtimeMin: number | null
  recordedBy: 'Playback Reporting' | 'Marked as watched' | 'TV over ADB' | 'Browser extension' | 'Google Takeout'
  image: string | null
  kind: 'episode' | 'film' | 'tv' | 'youtube'
  /** Where it opens: YouTube for a YouTube row; Jellyfin rows link by item id. */
  link?: string | null
}

/** `month` is 'YYYY-MM'. */
export type FilmMonth = { month: string; films: { itemId: string; title: string; date: string; runtimeMin: number | null; stoppedAtMin: number | null }[]; minutes: number }
