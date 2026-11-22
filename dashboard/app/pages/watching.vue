<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import { DONUT_RADIUS } from '~/utils/charts'
type SourceLinks = { jellyfin: string | null; immich: string | null; kavita: string | null }
import type { ContinueItem, FilmMonth, HistoryRow, WatchingSummary } from '~~/shared/types/watching'

// Watching (spec §8.5): Jellyfin films and series, only the user's own account. Range lives in the address.
useHead({ title: 'Watching' })
const route = useRoute()
const router = useRouter()
const { axis, css } = useChartTheme()
const { rank } = useSlotColors()

const { range, dates, phrase, key: rangeK, presets, set: setRange } = usePageRange('watching')

const opts = { server: false, lazy: true } as const
const { now: live, clock } = useNow()
const q = computed(() => ({ from: dates.value.from, to: dates.value.to }))
const { data: sumRaw, error: sumError } = useAsyncData(() => `watch-sum-${rangeK.value}`,
  () => $fetch<WatchingSummary>('/api/watching/summary', { query: q.value }).then(v => ({ v, r: rangeK.value })), opts)
const s = computed(() => (sumRaw.value?.r === rangeK.value ? sumRaw.value.v : null))
const { data: cont, error: contError } = useFetch<ContinueItem[]>('/api/watching/continue', opts)
const { data: filmsRaw, error: filmsError } = useAsyncData(() => `watch-films-${rangeK.value}`,
  () => $fetch<FilmMonth[]>('/api/watching/films', { query: q.value }).then(v => ({ v, r: rangeK.value })), opts)
const films = computed(() => (filmsRaw.value?.r === rangeK.value ? filmsRaw.value.v : null))
const { data: links } = useFetch<SourceLinks>('/api/sources/links', opts)

const page = ref(1)
watch(rangeK, () => { page.value = 1 })
const { data: histRaw, error: histError } = useAsyncData(() => `watch-hist-${rangeK.value}-${page.value}`,
  () => $fetch<{ rows: HistoryRow[]; total: number }>('/api/watching/history', { query: { ...q.value, page: page.value } }).then(v => ({ v, k: `${rangeK.value}-${page.value}` })), opts)
const hist = computed(() => (histRaw.value?.k === `${rangeK.value}-${page.value}` ? histRaw.value.v : null))
const pages = computed(() => Math.max(1, Math.ceil((hist.value?.total ?? 0) / 25)))

const minutesBetween = (a: string | null, b: string | null) => {
  if (!a || !b) return null
  const m = (t: string) => { const [h, mm] = t.split(':').map(Number); const v = h! * 60 + mm!; return v < 300 ? v + 1440 : v }
  return m(a) - m(b)
}
const tiles = computed(() => {
  const x = s.value
  if (!x) return []
  const t = x.tiles
  const genreShare = x.genres.length ? Math.round((x.genres[0]!.minutes / x.genres.reduce((a, g) => a + g.minutes, 0)) * 100) : null
  return [
    { label: 'Watch time', value: fmtMinutes(t.minutes.value), delta: delta(t.minutes.value, t.minutes.previous, 'less'), note: `vs ${fmtMinutes(t.minutes.previous)}` },
    { label: 'Episodes', value: String(t.episodes.value), delta: countDelta(t.episodes.value, t.episodes.previous, 'neutral'), note: x.series.length ? `across ${x.series.length} ${x.series.length === 1 ? 'series' : 'series'}` : 'no series' },
    { label: 'Films', value: String(t.films.value), delta: countDelta(t.films.value, t.films.previous, 'neutral'), note: x.latestFilm ? `${x.latestFilm} latest` : 'none in this range' },
    { label: 'TV', value: fmtMinutes(t.tvMinutes.value), delta: delta(t.tvMinutes.value, t.tvMinutes.previous, 'less'), note: 'Live TV on Jellyfin' },
    { label: 'YouTube', value: fmtMinutes(t.youtubeMinutes.value), delta: delta(t.youtubeMinutes.value, t.youtubeMinutes.previous, 'less'), note: 'music videos go to Music' },
    { label: 'Top genre', value: t.topGenre.value ?? '–', delta: t.topGenre.value && t.topGenre.previous && t.topGenre.value !== t.topGenre.previous ? { text: `was ${t.topGenre.previous}`, cls: 'flat' as const } : undefined, note: genreShare !== null ? `${genreShare}% of time` : '' },
  ]
})
// "Usual start" moved off the tiles (they hold the four types now) into the "When you watch" card.
const usualStart = computed(() => {
  const t = s.value?.tiles
  if (!t?.usualStart.value) return null
  const diff = minutesBetween(t.usualStart.value, t.usualStart.previous)
  const change = diff === null ? '' : diff === 0 ? ', same as before' : `, ${fmtMinutes(Math.abs(diff))} ${diff > 0 ? 'later' : 'earlier'} than before`
  return `Usually starts at ${t.usualStart.value}${change}`
})
const KINDS = computed(() => [
  { kind: 'series', label: 'Series', color: css('--c-watch') }, { kind: 'film', label: 'Films', color: rank(1) },
  { kind: 'tv', label: 'TV', color: rank(2) }, { kind: 'youtube', label: 'YouTube', color: rank(3) },
] as const)
const kindOption = computed<EChartsOption>(() => {
  const by = new Map((s.value?.byKind ?? []).map(k => [k.kind, k.minutes]))
  return {
    tooltip: { trigger: 'item', formatter: (p: unknown) => { const x = p as { name: string; value: number; percent: number }; return `${x.name}<br><b>${fmtMinutes(x.value)}</b> · ${x.percent}%` } },
    series: [{
      type: 'pie', radius: [...DONUT_RADIUS], center: ['50%', '50%'], label: { show: false }, labelLine: { show: false },
      itemStyle: { borderColor: css('--panel'), borderWidth: 2 },
      data: KINDS.value.map(k => ({ name: k.label, value: by.get(k.kind) ?? 0, itemStyle: { color: k.color } })).filter(d => d.value > 0),
    }],
  }
})

const weekOption = computed<EChartsOption>(() => {
  const weeks = s.value?.perWeek ?? []
  return {
    grid: { left: 40, right: 12, top: 14, bottom: 28 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: unknown) => {
      const list = ps as { dataIndex: number }[]
      const w = weeks[list[0]!.dataIndex]!
      return `Week of ${fmtDayMonth(w.weekStart)} · <b>${fmtMinutes(w.seriesMin + w.filmMin + w.tvMin + w.youtubeMin)}</b><br>Series ${fmtMinutes(w.seriesMin)}<br>Films ${fmtMinutes(w.filmMin)}<br>TV ${fmtMinutes(w.tvMin)}<br>YouTube ${fmtMinutes(w.youtubeMin)}`
    } },
    xAxis: { type: 'category', data: weeks.map(w => fmtDayMonth(w.weekStart).replace(/ (\w{3})\w*$/, ' $1')), ...axis(), splitLine: { show: false } },
    yAxis: { type: 'value', ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => `${v} h` } },
    series: [
      { name: 'Series', type: 'bar', stack: 'w', barMaxWidth: 26, itemStyle: { color: css('--c-watch') }, data: weeks.map(w => w.seriesMin / 60) },
      { name: 'Films', type: 'bar', stack: 'w', barMaxWidth: 26, itemStyle: { color: rank(1) }, data: weeks.map(w => w.filmMin / 60) },
      { name: 'TV', type: 'bar', stack: 'w', barMaxWidth: 26, itemStyle: { color: rank(2) }, data: weeks.map(w => w.tvMin / 60) },
      { name: 'YouTube', type: 'bar', stack: 'w', barMaxWidth: 26, itemStyle: { color: rank(3) }, data: weeks.map(w => w.youtubeMin / 60) },
    ],
  }
})
const hourOption = computed<EChartsOption>(() => ({
  grid: { left: 36, right: 8, top: 10, bottom: 24 },
  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: unknown) => {
    const p = (ps as { dataIndex: number; value: number }[])[0]!
    return `${String(p.dataIndex).padStart(2, '0')}:00<br><b>${fmtMinutes(p.value)}</b> started then`
  } },
  xAxis: { type: 'category', data: Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')), ...axis(), splitLine: { show: false }, axisLabel: { ...axis().axisLabel, interval: 5 } },
  yAxis: { type: 'value', ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => `${v} m` } },
  series: [{ type: 'bar', barMaxWidth: 12, itemStyle: { color: css('--c-watch'), borderRadius: [2, 2, 0, 0] }, data: s.value?.perHour ?? [] }],
}))
const genreItems = computed(() => (s.value?.genres ?? []).map(g => ({ name: g.name, seconds: g.minutes * 60 })))
const seriesMax = computed(() => Math.max(1, ...(s.value?.series ?? []).map(x => x.episodes)))
const filmCount = computed(() => (films.value ?? []).reduce((a, m) => a + m.films.length, 0))
const filmMinutes = computed(() => (films.value ?? []).reduce((a, m) => a + m.minutes, 0))
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1><i class="dot" style="background: var(--c-watch)" aria-hidden="true" />Watching</h1>
        <p>From Jellyfin and YouTube · only your own account · {{ comparedPhrase(dates.days) }}</p>
      </div>
      <RangePicker :model-value="range" :presets="presets" @update:model-value="setRange" />
    </div>
    <SourceWarning :sources="{ 'jellyfin-plays': 'Jellyfin' }" />

    <NowPlayingCard title="Now watching" color="var(--c-watch)" empty="Nothing on Jellyfin right now" :items="live?.watching ?? null" :clock="clock" />

    <p v-if="sumError && !s" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load watching for this range. Try refreshing the page.</p>
    <section v-else class="tiles" aria-label="Summary">
      <template v-if="s">
        <StatTile v-for="t in tiles" :key="t.label" :label="t.label" :value="t.value" :delta="t.delta" :note="t.note" />
      </template>
      <template v-else>
        <UiSkeleton v-for="i in 6" :key="i" class="h-[104px] rounded-[10px] bg-muted-foreground/10" />
      </template>
    </section>

    <p v-if="s && s.youtubeUnmatchedMinutes > 0" class="yt-note">
      {{ fmtMinutes(s.youtubeUnmatchedMinutes) }} of YouTube on the TV isn't matched to your account yet: it counts once your next Google Takeout includes it.
    </p>

    <div class="grid">
      <Card class="s12" title="Continue watching" color="var(--c-watch)" sub="Not tied to the range · click to open it in Jellyfin, where you left off">
        <LoadState :ready="!!cont" :failed="!!contError && !cont" what="continue watching">
          <WatchingContinuePosters :items="cont ?? []" :jellyfin="links?.jellyfin ?? null" />
        </LoadState>
      </Card>

      <Card class="s8" title="Watch time per week" sub="Hours · series, films, TV and YouTube">
        <LoadState :ready="!!s" :failed="false" what="watch time">
          <EmptyState v-if="s && !s.tiles.minutes.value" title="Nothing watched in this range" text="Plays from your Jellyfin account appear here." />
          <template v-else>
            <Echart :option="weekOption" :height="230" />
            <div class="legend"><span v-for="k in KINDS" :key="k.kind"><i :style="{ background: k.color }" />{{ k.label }}</span></div>
          </template>
        </LoadState>
      </Card>
      <Card class="s4" title="By type" :more="phrase">
        <LoadState :ready="!!s" :failed="false" what="types">
          <p v-if="s && !s.tiles.minutes.value" class="m-0 text-[13px] text-muted-foreground">Nothing watched in this range.</p>
          <template v-else>
            <Echart :option="kindOption" :height="170" />
            <div class="legend"><span v-for="k in KINDS" :key="k.kind"><i :style="{ background: k.color }" />{{ k.label }}</span></div>
          </template>
        </LoadState>
      </Card>

      <Card class="s12" title="Films by month" :sub="films ? `${filmCount} ${filmCount === 1 ? 'film' : 'films'} · ${fmtMinutes(filmMinutes)} ${phrase} · click one to open it in Jellyfin` : undefined">
        <LoadState :ready="!!films" :failed="!!filmsError && !films" what="films">
          <WatchingFilmsByMonth :months="films ?? []" :jellyfin="links?.jellyfin ?? null" />
        </LoadState>
      </Card>

      <Card class="s4" title="Genres by time" :more="phrase">
        <LoadState :ready="!!s" :failed="false" what="genres">
          <CodingDonut :items="genreItems" :height="170" />
        </LoadState>
      </Card>
      <Card class="s4" title="Series episodes watched" :more="phrase">
        <LoadState :ready="!!s" :failed="false" what="series">
          <p v-if="s && !s.series.length" class="m-0 text-[13px] text-muted-foreground">No series in this range.</p>
          <div v-else class="rows">
            <BarRow v-for="x in s?.series ?? []" :key="x.name" :name="x.name" :value="`${x.episodes}`" :pct="(x.episodes / seriesMax) * 100" color="var(--c-watch)" />
          </div>
        </LoadState>
      </Card>
      <Card class="s4" title="When you watch" :sub="usualStart ?? 'Minutes by the hour a session started'">
        <Echart v-if="s" :option="hourOption" :height="180" />
      </Card>

      <Card class="s12" title="History" :sub="hist ? `${hist.total} ${hist.total === 1 ? 'play' : 'plays'} ${phrase} · newest first` : undefined">
        <LoadState :ready="!!hist" :failed="!!histError && !hist" what="history">
          <WatchingHistoryTable :rows="hist?.rows ?? []" :jellyfin="links?.jellyfin ?? null" />
          <div v-if="pages > 1" class="pager">
            <UiButton type="button" variant="outline" size="sm" :disabled="page <= 1" @click="page--">Newer</UiButton>
            <span class="muted">Page {{ page }} of {{ pages }}</span>
            <UiButton type="button" variant="outline" size="sm" :disabled="page >= pages" @click="page++">Older</UiButton>
          </div>
          <p class="note">Episodes show the episode's own still; films show the poster; YouTube rows say where you watched (the TV, the Mac, or your phone and other browsers from Google Takeout). "Marked as watched" rows come from Jellyfin's played flag before Playback Reporting was installed: they have a date but no time of day, so they stay off the timeline.</p>
        </LoadState>
      </Card>
    </div>
  </div>
</template>

<style scoped>
h1 { display: flex; align-items: center; gap: 10px; }
.dot { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.rows { display: flex; flex-direction: column; gap: 10px; }
.legend { margin-top: 4px; }
.pager { display: flex; gap: 10px; align-items: center; justify-content: flex-end; }
.muted { color: var(--text-muted); font-size: 12px; }
.note { color: var(--text-muted); font-size: 12px; margin: 0; }
.yt-note { color: var(--text-muted); font-size: 12.5px; margin: 0; }
</style>
