import { sql } from 'drizzle-orm'

/** What kind of watching an event is (spec "Watching types"); every Watching reader asks this. */
export type WatchKind = 'film' | 'series' | 'tv' | 'youtube'
export const WATCH_KINDS: WatchKind[] = ['film', 'series', 'tv', 'youtube']

const FILM = ['Movie', 'Video']
const SERIES = ['Episode']
/** Jellyfin Live TV; Playback Reporting records it as `TvChannel`. */
const TV = ['TvChannel', 'Program', 'LiveTvProgram', 'Recording', 'LiveTvChannel']

/** Film / series / TV by Jellyfin item type; a YouTube watch unless it's music. Anything else (audio, trailers…) is null. */
export function watchKind(e: { source: string; kind: string; data: Record<string, unknown> }): WatchKind | null {
  if (e.source === 'jellyfin' && e.kind === 'watch') {
    const t = typeof e.data.itemType === 'string' ? e.data.itemType : ''
    if (FILM.includes(t)) return 'film'
    if (SERIES.includes(t)) return 'series'
    if (TV.includes(t)) return 'tv'
    return null
  }
  if (e.source === 'youtube' && e.kind === 'watch') return e.data.music === true ? null : 'youtube'
  return null
}

const list = (xs: string[]) => sql.raw(xs.map(x => `'${x}'`).join(', '))
/** `watchKind` in SQL, over an event aliased `e`. */
export const watchKindSql = sql`(case
  when e.source = 'jellyfin' and e.kind = 'watch' then case
    when e.data->>'itemType' in (${list(FILM)}) then 'film'
    when e.data->>'itemType' in (${list(SERIES)}) then 'series'
    when e.data->>'itemType' in (${list(TV)}) then 'tv'
  end
  when e.source = 'youtube' and e.kind = 'watch' and coalesce(e.data->>'music', '') <> 'true' then 'youtube'
end)`
