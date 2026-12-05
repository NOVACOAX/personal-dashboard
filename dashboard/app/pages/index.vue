<script setup lang="ts">
import type { DayView, Tile, TodayView } from '~~/shared/types/insights'
import type { TrailPoint } from '~/utils/mapTrail'
import type { JobStatus } from '~/utils/diagnose'
import type { SourceId } from '~~/shared/sources'

// Today (spec §8.1). The date comes from ?date=YYYY-MM-DD, else today in Nairobi. Every API call is made after
// hydration (server: false, lazy), so a slow or failing one never blocks the shell; each card handles its own failure.
const route = useRoute()
const router = useRouter()
const narrow = useNarrow()

const clockNow = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | undefined
onMounted(() => { ticker = setInterval(() => { clockNow.value = Date.now() }, 60_000) })
onBeforeUnmount(() => clearInterval(ticker))

const todayDate = computed(() => todayLocal(new Date(clockNow.value)))
const date = computed(() => (isDateString(route.query.date) ? route.query.date : todayDate.value))
const isToday = computed(() => date.value === todayDate.value)

function go(next: string) { void router.push({ path: '/', query: next === todayDate.value ? {} : { date: next } }) }
const prev = () => go(shiftDate(date.value, -1))
const next = () => go(shiftDate(date.value, 1))
const toToday = () => go(todayDate.value)

// The phone top bar shows the short date as its title (the layout reads this for the route that set it).
const shellTitle = useState<{ path: string; text: string } | null>('shell-title', () => null)
watchEffect(() => { shellTitle.value = { path: '/', text: fmtShortDate(date.value) } })
useHead({ title: computed(() => `Today · ${fmtLongDate(date.value)}`) })

const opts = { server: false, lazy: true } as const
const dateQuery = computed(() => ({ date: date.value }))
const bounds = computed(() => dayBounds(date.value))
const { data: todayRaw, error: todayError, refresh: refreshToday } = useFetch<TodayView>('/api/today', { ...opts, query: dateQuery })
const { data: dayRaw, error: dayError, refresh: refreshDay } = useFetch<DayView>('/api/timeline/day', { ...opts, query: dateQuery })
const { data: trailRaw, error: trailError, status: trailStatus } = useFetch<TrailPoint[]>('/api/places/trail', { ...opts, query: bounds })
const { data: people, error: peopleError } = useFetch<{ id: string; name: string; personId?: number | null }[]>('/api/people', opts)
const { data: links } = useFetch<{ jellyfin: string | null; immich: string | null; kavita: string | null }>('/api/sources/links', opts)
const { data: jobs, refresh: refreshJobs } = useFetch<JobStatus[]>('/api/jobs', { ...opts, default: () => [] })
// Today keeps itself current: the numbers, "Your day" (with what's playing now) and the sync notes, each minute.
useMinuteRefresh(() => Promise.all([refreshToday(), refreshDay(), refreshJobs()]), () => isToday.value)
// A card whose source is failing says when it last synced. Each Today card's root is a <Card>, so `warn` passes through.
const warn = (source: SourceId) => sourceSyncNote(jobs.value ?? [], source, clockNow.value)
// Every source a Today card reads, for the warnings under the heading.
const TODAY_SOURCES: SourceId[] = ['owntracks', 'immich', 'kavita', 'google', 'opengym', 'wakatime', 'spotify', 'jellyfin', 'youtube', 'screentime', 'tv']

// What's playing right now: only under today's date (a past day's cards don't show "now").
const { now: live, clock: liveClock } = useNow()
const nowMusic = computed(() => (isToday.value ? live.value?.music ?? [] : []))
const nowWatching = computed(() => (isToday.value ? live.value?.watching ?? [] : []))

// While the next day loads, the old day's data is not shown under the new date.
const today = computed(() => (todayRaw.value?.date === date.value ? todayRaw.value : null))
const day = computed(() => (dayRaw.value?.date === date.value ? dayRaw.value : null))
const todayFailed = computed(() => !!todayError.value && !today.value)
const dayFailed = computed(() => !!dayError.value && !day.value)
const trail = computed(() => (trailStatus.value === 'pending' ? [] : trailRaw.value ?? []))
const mapFailed = computed(() => !!trailError.value && !trailRaw.value)

const TILES: Record<Tile['key'], { label: string; color: string }> = {
  coding: { label: 'Coding', color: 'var(--c-coding)' },
  music: { label: 'Music', color: 'var(--c-music)' },
  screen: { label: 'Screen time', color: 'var(--c-screen)' },
  doom: { label: 'Doom-scrolling', color: 'var(--c-doom)' },
  watching: { label: 'Watching', color: 'var(--c-watch)' },
  steps: { label: 'Steps', color: 'var(--c-steps)' },
}
const tiles = computed(() => (today.value?.tiles ?? []).map((t) => {
  const meta = TILES[t.key]
  // Steps are a count (from the phone app); until any arrive the tile says where they come from.
  if (t.key === 'steps') {
    return typeof t.count === 'number'
      ? { key: t.key, ...meta, value: t.count.toLocaleString('en-GB'), delta: t.avg30 !== null ? delta(t.count, t.avg30, t.better) : undefined, note: t.note }
      : { key: t.key, ...meta, value: '—', delta: undefined, note: t.note }
  }
  if (t.minutes === null) return { key: t.key, ...meta, value: '—', delta: undefined, note: t.note }
  return { key: t.key, ...meta, value: fmtMinutes(t.minutes), delta: t.avg30 !== null ? delta(t.minutes, t.avg30, t.better) : undefined, note: t.note }
}))

const placeCount = computed(() => new Set((day.value?.stays ?? []).map(s => s.placeId ?? s.name)).size)
const mapMore = computed(() => (day.value ? `${placeCount.value} ${placeCount.value === 1 ? 'place' : 'places'}` : undefined))
const mapHeight = computed(() => (narrow.value ? 220 : 360))
const enlarge = computed(() => `/places?from=${date.value}&to=${date.value}`)
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1>{{ fmtLongDate(date) }}</h1>
        <p>Compared with your daily average over the 30 days before</p>
      </div>
      <div class="tools">
        <IconButton class="date-nav" label="Previous day" icon="ChevronLeft" @click="prev" />
        <UiButton type="button" variant="outline" class="date-nav" :disabled="isToday" @click="toToday">Today</UiButton>
        <IconButton class="date-nav" label="Next day" icon="ChevronRight" :disabled="isToday" @click="next" />
        <UiButton as-child variant="outline"><NuxtLink :to="{ path: '/timeline', query: { date } }">Open in timeline</NuxtLink></UiButton>
      </div>
    </div>

    <ClientOnly>
      <Teleport defer to="#phone-top-slot">
        <UiButton v-if="!isToday" type="button" variant="outline" size="sm" class="today-btn" @click="toToday">Today</UiButton>
        <IconButton variant="ghost" label="Previous day" icon="ChevronLeft" @click="prev" />
        <IconButton variant="ghost" label="Next day" icon="ChevronRight" :disabled="isToday" @click="next" />
      </Teleport>
    </ClientOnly>
    <SourceWarning :sources="TODAY_SOURCES" />

    <p v-if="todayFailed" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load the numbers for this day. Try refreshing the page.</p>
    <section v-else class="tiles" aria-label="The day in numbers">
      <template v-if="today">
        <StatTile v-for="t in tiles" :key="t.key" :label="t.label" :color="t.color" :value="t.value" :delta="t.delta" :note="t.note" />
      </template>
      <template v-else>
        <StatTile v-for="(t, k) in TILES" :key="k" :label="t.label" :color="t.color" value="…" />
      </template>
    </section>

    <Card title="Your day" class="day-card">
      <template #default>
        <LoadState :ready="!!day" :failed="dayFailed" what="your day">
          <DayLanes v-if="day" :day="day" :order="TODAY_LANE_ORDER" />
        </LoadState>
        <div class="legend">
          <span><i style="background: var(--c-doom)" aria-hidden="true" />Doom-scrolling, on the phones and in Chrome on the Mac</span>
          <span>Steps and health arrive with the phone apps</span>
        </div>
      </template>
    </Card>

    <div class="grid">
      <Card class="s7" title="Where you went" color="var(--c-place)" :more="mapMore" to="/places" :warn="warn('owntracks')">
        <p v-if="mapFailed" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load the places for this day. Try refreshing the page.</p>
        <template v-else>
          <MapView :trail="trail" :stays="day?.stays ?? []" :clusters="day?.photos.clusters ?? []" color-trail-by-time :videos="day?.photos.videos" :height="mapHeight" :enlarge-to="enlarge" />
          <p v-if="dayFailed" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load named stays and photo pins.</p>
        </template>
      </Card>
      <TodayPhotosCard class="s5" :warn="warn('immich')" :day="day" :failed="dayFailed" :people="people ?? null" :people-failed="!!peopleError" />
      <TodayReadingCard class="s4" :warn="warn('kavita')" />
      <TodayHabitsCard class="s8" />
      <TodayUpcomingCard v-if="isToday" class="s12" :warn="warn('google')" :date="todayDate" />
      <TodayCalendarCard class="s4" :warn="warn('google')" :today="today" :failed="todayFailed" @changed="refreshToday()" />
      <TodayBodyCard class="s4" :warn="warn('opengym')" :today="today" :failed="todayFailed" />
      <TodayCodingCard class="s4" :warn="warn('wakatime')" :today="today" :failed="todayFailed" />
      <TodayScreenCard class="s4" :today="today" :failed="todayFailed" />
      <TodayMusicCard class="s4" :warn="warn('spotify')" :today="today" :failed="todayFailed" :now="nowMusic" :clock="liveClock" />
      <TodayWatchingCard class="s4" :warn="warn('jellyfin')" :today="today" :failed="todayFailed" :jellyfin="links?.jellyfin ?? null" :now="nowWatching" :clock="liveClock" />
    </div>
  </div>
</template>

<style scoped>
.today-btn { min-height: 44px; }
@media (max-width: 859.98px) {
  /* the phone top bar carries the date and its arrows; the page header keeps only its caption and the timeline link */
  .head h1, .date-nav, .tools :deep(.date-nav) { display: none; }
}
</style>
