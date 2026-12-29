// One registry of the dashboard's sources: what to call each, the jobs that feed it, where it lives in
// Settings (`/settings#<anchor>`) and how it is (re)connected. Read by /api/jobs, SourceWarning and Settings.

export type SourceId =
  | 'wakatime' | 'spotify' | 'google' | 'jellyfin' | 'immich' | 'kavita' | 'opengym' | 'owntracks'
  | 'youtube' | 'screentime' | 'tv' | 'musicbrainz' | 'openlibrary' | 'notion' | 'chirp'

export type SourceInfo = {
  label: string
  /** The jobs that feed it, the main one first (ties in a page's diagnosis go to the first). */
  jobs: readonly string[]
  /** The id of its card or section in Settings. */
  anchor: string
  reconnect: 'key' | 'oauth' | 'helper' | 'none'
}

export const SOURCES = {
  wakatime: { label: 'WakaTime', jobs: ['wakatime-recent', 'wakatime-backfill', 'wakatime-extras'], anchor: 'wakatime', reconnect: 'key' },
  spotify: { label: 'Spotify', jobs: ['spotify-recent', 'spotify-live', 'spotify-snapshot', 'spotify-artwork'], anchor: 'spotify', reconnect: 'oauth' },
  google: { label: 'Google Calendar', jobs: ['calendar-sync', 'calendar-backfill', 'calendar-recheck', 'contacts-sync'], anchor: 'google', reconnect: 'oauth' },
  jellyfin: { label: 'Jellyfin', jobs: ['jellyfin-plays', 'jellyfin-now', 'jellyfin-played-backfill', 'jellyfin-libraries'], anchor: 'jellyfin', reconnect: 'key' },
  immich: { label: 'Immich', jobs: ['immich-photos', 'immich-people', 'immich-resync'], anchor: 'immich', reconnect: 'key' },
  kavita: { label: 'Kavita', jobs: ['kavita-reading', 'kavita-library', 'kavita-backfill', 'kavita-annotations'], anchor: 'kavita', reconnect: 'key' },
  opengym: { label: 'openGym', jobs: ['opengym-sync'], anchor: 'opengym', reconnect: 'none' },
  owntracks: { label: 'OwnTracks', jobs: ['owntracks-stays'], anchor: 'owntracks', reconnect: 'helper' },
  youtube: { label: 'YouTube', jobs: ['youtube-lengths', 'youtube-derive', 'youtube-reread'], anchor: 'youtube', reconnect: 'key' },
  screentime: { label: 'Screen time', jobs: ['screentime-app-names'], anchor: 'screentime', reconnect: 'helper' },
  tv: { label: 'The TV', jobs: ['tv-apps', 'tv-youtube'], anchor: 'tv', reconnect: 'none' },
  musicbrainz: { label: 'MusicBrainz', jobs: ['musicbrainz-genres'], anchor: 'jobs', reconnect: 'none' },
  openlibrary: { label: 'Open Library', jobs: [], anchor: 'jobs', reconnect: 'none' },
  notion: { label: 'Notion import', jobs: ['notion-books'], anchor: 'notion', reconnect: 'none' },
  chirp: { label: 'Chirp Journal', jobs: ['chirp-entries', 'chirp-push'], anchor: 'chirp', reconnect: 'key' },
} satisfies Record<SourceId, SourceInfo>

/** Jobs that feed no source: house-keeping, and the reminders job (stage 3). */
export const HOUSEKEEPING_JOBS: readonly string[] = ['job-history-prune', 'image-cache-prune', 'immich-prune', 'places-home', 'reminders']

const BY_JOB = new Map<string, SourceId>(
  (Object.entries(SOURCES) as [SourceId, SourceInfo][]).flatMap(([id, s]) => s.jobs.map(j => [j, id] as const)),
)

export function sourceOfJob(job: string): SourceId | null {
  return BY_JOB.get(job) ?? null
}
