<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { MusicSource, MusicSummary, Play, PlaylistCard, SpotifyTerm, SpotifyTopRow, TopKind, TopRow } from '~~/shared/types/music'
import type { RankRow } from '~/utils/music'

// Music (spec §8.4): Spotify, Jellyfin songs and YouTube Music together. Range and source live in the address.
useHead({ title: 'Music' })
const route = useRoute()
const router = useRouter()
const { axis, css } = useChartTheme()

const range = computed(() => pageRangeOf(route.query.range))
const source = computed(() => (MUSIC_FILTERS.some(f => f.id === route.query.source) ? route.query.source as 'all' | MusicSource : 'all'))
const dates = computed(() => pageRangeDates(range.value))
const phrase = computed(() => PAGE_RANGES.find(r => r.id === range.value)!.phrase)
const sources = computed<MusicSource[]>(() => (source.value === 'all' ? ['spotify', 'jellyfin', 'youtube'] : [source.value]))
const query = computed(() => ({ from: dates.value.from, to: dates.value.to, source: source.value }))
const key = computed(() => `${range.value}-${source.value}`)

function go(q: { range?: string; source?: string }) {
  const next = { range: q.range ?? range.value, source: q.source ?? source.value }
  void router.push({ path: '/music', query: { ...(next.range === '30d' ? {} : { range: next.range }), ...(next.source === 'all' ? {} : { source: next.source }) } })
}

const opts = { server: false, lazy: true } as const
/** One API call per card; a result for another range or source is never shown under this one. */
function load<T>(name: string, url: string, extra: () => Record<string, string> = () => ({})) {
  const { data, error } = useAsyncData(
    () => `music-${name}-${key.value}-${JSON.stringify(extra())}`,
    () => $fetch<T>(url, { query: { ...query.value, ...extra() } }).then(v => ({ v, k: key.value + JSON.stringify(extra()) })),
    opts,
  )
  const value = computed(() => (data.value?.k === key.value + JSON.stringify(extra()) ? data.value.v : null))
  return { value, failed: computed(() => !!error.value && !value.value) }
}

const summary = load<MusicSummary>('summary', '/api/music/summary')
const s = summary.value
const tops = {
  artists: load<TopRow[]>('top-artists', '/api/music/top', () => ({ kind: 'artists' })),
  tracks: load<TopRow[]>('top-tracks', '/api/music/top', () => ({ kind: 'tracks' })),
  albums: load<TopRow[]>('top-albums', '/api/music/top', () => ({ kind: 'albums' })),
}
const playlists = load<PlaylistCard[]>('playlists', '/api/music/playlists')
const plays = load<Play[]>('plays', '/api/music/plays')

const term = ref<SpotifyTerm>('short_term')
const TERMS: { id: SpotifyTerm; label: string }[] = [{ id: 'short_term', label: '4 weeks' }, { id: 'medium_term', label: '6 months' }, { id: 'long_term', label: 'All time' }]
const { data: spotTop, error: spotTopError } = useAsyncData(() => `music-spot-${term.value}`, () => $fetch<SpotifyTopRow[]>('/api/music/spotify-top', { query: { term: term.value } }), opts)

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
const spotRows = computed<RankRow[]>(() => (spotTop.value ?? []).map(r => ({
  rank: r.rank, name: r.name, image: r.image,
  sub: r.movement === null ? '' : r.movement === 'new' ? 'new since the day before' : r.movement === 0 ? 'same as the day before' : `was ${ordinal(r.rank + r.movement)}`,
  move: r.movement === null ? null : r.movement === 'new' ? { text: 'new', cls: 'up' } : rankMove(r.rank, r.rank + r.movement),
})))

const topRows = (kind: TopKind) => computed<RankRow[]>(() => (tops[kind].value.value ?? []).map(t => ({
  rank: t.rank, name: t.name, sub: t.sub, image: t.image, move: rankMove(t.rank, t.previousRank),
  value: kind === 'tracks' ? `${t.value} ${t.value === 1 ? 'play' : 'plays'}` : fmtMinutes(t.value),
})))
const artistRows = topRows('artists')
const trackRows = topRows('tracks')
const albumRows = topRows('albums')

const tiles = computed(() => {
  const x = s.value
  if (!x) return []
  const t = x.tiles
  const topShare = x.genres[0]?.share
  return [
    { label: 'Listening', value: fmtMinutes(t.minutes.value), delta: delta(t.minutes.value, t.minutes.previous, 'neutral'), note: `vs ${fmtMinutes(t.minutes.previous)}` },
    { label: 'Songs played', value: t.plays.value.toLocaleString('en'), delta: delta(t.plays.value, t.plays.previous, 'neutral'), note: `${t.distinctTracks.value.toLocaleString('en')} different` },
    { label: 'Artists', value: t.artists.value.toLocaleString('en'), delta: countDelta(t.artists.value, t.artists.previous, 'neutral'), note: `${t.newArtists.value} new to you` },
    { label: 'Skipped', value: `${Math.round(t.skippedPct.value)}%`, delta: pointsDelta(t.skippedPct.value, t.skippedPct.previous, 'less'), note: 'stopped within 30 s' },
    { label: 'Top genre', value: t.topGenre.value ?? '–', delta: t.topGenre.value && t.topGenre.value === t.topGenre.previous ? { text: 'same', cls: 'flat' as const } : undefined, note: t.topGenre.value ? `${topShare}% of genre time` : 'genres arrive from MusicBrainz each hour' },
    {
      label: 'Liked songs', value: t.likedSongs.value === null ? '–' : t.likedSongs.value.toLocaleString('en'),
      delta: t.likedSongs.value !== null && t.likedSongs.previous !== null ? countDelta(t.likedSongs.value, t.likedSongs.previous, 'neutral') : undefined,
      note: t.likedSongs.value === null ? 'after the next Spotify snapshot' : 'in your library',
    },
  ]
})

const hourOption = computed<EChartsOption>(() => ({
  grid: { left: 36, right: 8, top: 10, bottom: 24 },
  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: unknown) => {
    const p = (ps as { dataIndex: number; value: number }[])[0]!
    return `${String(p.dataIndex).padStart(2, '0')}:00–${String(p.dataIndex + 1).padStart(2, '0')}:00<br><b>${fmtMinutes(p.value)}</b>`
  } },
  xAxis: { type: 'category', data: Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')), ...axis(), splitLine: { show: false }, axisLabel: { ...axis().axisLabel, interval: 5 } },
  yAxis: { type: 'value', ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => `${v} m` } },
  series: [{ type: 'bar', barMaxWidth: 12, itemStyle: { color: css('--c-music'), borderRadius: [2, 2, 0, 0] }, data: s.value?.perHour ?? [] }],
}))

const callouts = computed(() => {
  const x = s.value
  if (!x) return []
  const out: string[] = []
  if (!x.imports.spotifyExport && sources.value.includes('spotify')) {
    out.push(`Your Spotify listening before ${x.imports.spotifyFirstPlay ? fmtDayMonth(x.imports.spotifyFirstPlay) : 'the connection'} isn't here yet. Request "Extended streaming history" from Spotify's privacy page, then upload the zip. It fills in every year back to when you joined.`)
  }
  if (!x.imports.youtube && sources.value.includes('youtube')) {
    out.push('Upload your Google Takeout "YouTube and YouTube Music" history to add YouTube Music plays.')
  } else if (x.youtubeMissingKey && sources.value.includes('youtube')) {
    out.push('Add a YouTube API key in Settings to count YouTube listening time. Until then YouTube plays count as plays with no time.')
  }
  return out
})
const showsYoutube = computed(() => sources.value.includes('youtube') && (s.value?.bySource.youtube ?? 0) > 0)
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1><i class="dot" style="background: var(--c-music)" aria-hidden="true" />Music</h1>
        <p>Spotify, Jellyfin and YouTube Music together · {{ comparedPhrase(dates.days) }}</p>
      </div>
      <div class="tools">
        <div class="seg" role="group" aria-label="Source">
          <button v-for="f in MUSIC_FILTERS" :key="f.id" type="button" :class="{ on: source === f.id }" :aria-pressed="source === f.id" @click="go({ source: f.id })">{{ f.label }}</button>
        </div>
        <div class="seg" role="group" aria-label="Range">
          <button v-for="r in PAGE_RANGES" :key="r.id" type="button" :class="{ on: range === r.id }" :aria-pressed="range === r.id" @click="go({ range: r.id })">{{ r.label }}</button>
        </div>
      </div>
    </div>
    <SourceWarning :sources="{ 'spotify-recent': 'Spotify', 'jellyfin-plays': 'Jellyfin', 'youtube-lengths': 'YouTube song lengths', 'musicbrainz-genres': 'MusicBrainz genres' }" />

    <div v-for="c in callouts" :key="c" class="callout" role="note">
      <span>{{ c }}</span>
      <NuxtLink class="btn" to="/settings">Upload in Settings</NuxtLink>
    </div>

    <p v-if="summary.failed.value" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load music for this range. Try refreshing the page.</p>
    <template v-else>
      <section class="tiles" aria-label="Summary">
        <template v-if="s">
          <StatTile v-for="t in tiles" :key="t.label" :label="t.label" :value="t.value" :delta="t.delta" :note="t.note" />
        </template>
        <template v-else>
          <UiSkeleton v-for="i in 6" :key="i" class="h-[104px] rounded-[10px] bg-muted-foreground/10" />
        </template>
      </section>

      <div class="grid">
        <Card class="s8" title="Listening per day" color="var(--c-music)" :sub="`Dashes are the same day in the ${dates.days} days before${showsYoutube ? ' · YouTube times are full song lengths' : ''}`">
          <LoadState :ready="!!s" :failed="false" what="listening">
            <MusicPerDay v-if="s" :days="s.perDay" :sources="sources" />
          </LoadState>
        </Card>
        <div class="s4 stack">
          <Card title="Where you listen" more="share of time">
            <LoadState :ready="!!s" :failed="false" what="sources">
              <MusicSourceDonut v-if="s" :by-source="s.bySource" />
            </LoadState>
          </Card>
          <Card title="Time of day">
            <Echart v-if="s" :option="hourOption" :height="140" />
          </Card>
        </div>

        <Card class="s4" title="Top artists" more="by time">
          <LoadState :ready="!!tops.artists.value.value" :failed="tops.artists.failed.value" what="top artists">
            <MusicRankList :rows="artistRows" round />
          </LoadState>
        </Card>
        <Card class="s4" title="Top songs" more="by plays">
          <LoadState :ready="!!tops.tracks.value.value" :failed="tops.tracks.failed.value" what="top songs">
            <MusicRankList :rows="trackRows" />
          </LoadState>
        </Card>
        <Card class="s4" title="Top albums" more="by time">
          <LoadState :ready="!!tops.albums.value.value" :failed="tops.albums.failed.value" what="top albums">
            <MusicRankList :rows="albumRows" />
          </LoadState>
        </Card>

        <Card class="s7" title="Genres" sub="Share of time · genres from MusicBrainz and Jellyfin (Spotify no longer shares them)">
          <LoadState :ready="!!s" :failed="false" what="genres">
            <MusicGenrePie v-if="s" :genres="s.genres" />
          </LoadState>
        </Card>
        <Card class="s5" title="Spotify's top lists" sub="Saved every day, so you can see how they move">
          <div class="seg small-seg" role="group" aria-label="Spotify term">
            <button v-for="t in TERMS" :key="t.id" type="button" :class="{ on: term === t.id }" :aria-pressed="term === t.id" @click="term = t.id">{{ t.label }}</button>
          </div>
          <LoadState :ready="!!spotTop" :failed="!!spotTopError && !spotTop" what="Spotify's top lists">
            <MusicRankList :rows="spotRows.slice(0, 5)" round empty="No top list saved yet. Spotify's lists are saved each night." />
          </LoadState>
        </Card>

        <Card class="s12" title="Playlists" sub="Your Spotify playlists · click one to open it in Spotify">
          <LoadState :ready="!!playlists.value.value" :failed="playlists.failed.value" what="playlists">
            <MusicPlaylists :playlists="playlists.value.value ?? []" :phrase="phrase" />
          </LoadState>
        </Card>

        <Card class="s12" title="Recent plays" :more="plays.value.value ? `${plays.value.value.length} newest ${phrase}` : undefined">
          <LoadState :ready="!!plays.value.value" :failed="plays.failed.value" what="recent plays">
            <MusicRecentPlays :plays="plays.value.value ?? []" />
          </LoadState>
        </Card>
      </div>
    </template>
  </div>
</template>

<style scoped>
h1 { display: flex; align-items: center; gap: 10px; }
.dot { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.callout { display: flex; gap: 12px; align-items: center; justify-content: space-between; flex-wrap: wrap; background: var(--panel); border: 1px solid var(--c-music); border-radius: 10px; padding: 12px 16px; }
.stack { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.small-seg { align-self: flex-start; }
.small-seg button { min-height: 30px; padding: 3px 10px; font-size: 12.5px; }
</style>
