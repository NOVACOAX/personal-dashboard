import type { MusicSource } from '~~/shared/types/music'

/** Palette slot per source (Spotify first, Jellyfin second, YouTube the eighth), for slotColor(). */
export const MUSIC_SLOTS = { spotify: 0, jellyfin: 1, youtube: 7 } satisfies Record<MusicSource, number>
export const MUSIC_LABELS = { spotify: 'Spotify', jellyfin: 'Jellyfin', youtube: 'YouTube Music' } satisfies Record<MusicSource, string>
export const MUSIC_FILTERS: { id: 'all' | MusicSource; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'spotify', label: 'Spotify' }, { id: 'jellyfin', label: 'Jellyfin' }, { id: 'youtube', label: 'YouTube Music' },
]

/** One row of a RankList. */
export type RankRow = { rank: number; name: string; sub?: string; value?: string; image: string | null; move?: { text: string; cls: 'up' | 'down' | 'flat' } | null }

/** Playlists shown before "Show all": one row of 6 (wide) or 3 (mid widths), two rows of 2 on phones. */
export function playlistFold(total: number, width: 'wide' | 'mid' | 'phone'): { shown: number; hidden: number } {
  const shown = Math.min(total, { wide: 6, mid: 3, phone: 4 }[width])
  return { shown, hidden: total - shown }
}
