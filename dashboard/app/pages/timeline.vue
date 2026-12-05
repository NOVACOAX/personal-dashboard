<script setup lang="ts">
import type { DayView, LaneKey, RangeDay, RangeMinutes, RangeView } from '~~/shared/types/insights'
import type { TrailPoint } from '~/utils/mapTrail'
import type { LaneBlock, LaneSelect } from '~/utils/lanes'
import type { Selection } from '~/utils/timelineSelect'
import type { Better } from '~/utils/format'

// Timeline (spec §8.2): one day hour by hour, or a week or month of days. What is shown lives in the address
// (?date, ?week, ?month, and ?src for the day's source chips), so every view can be linked and reloaded.
// Every call runs after hydration (server: false, lazy), like Today; each card shows its own failure.
const route = useRoute()
const router = useRouter()
const narrow = useNarrow()

const clockNow = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | undefined
onMounted(() => { ticker = setInterval(() => { clockNow.value = Date.now() }, 60_000) })
onBeforeUnmount(() => clearInterval(ticker))
const today = computed(() => todayLocal(new Date(clockNow.value)))

const q = (k: string) => (typeof route.query[k] === 'string' ? route.query[k] as string : undefined)
const view = computed(() => parseTimelineQuery({ date: q('date'), week: q('week'), month: q('month') }, today.value))
const zoom = computed(() => view.value.zoom)
const sources = computed(() => parseSources(q('src')))

// ---- navigation ----
function go(z: Zoom, date: string, keepSources = z === 'day') {
  const src = keepSources ? sourcesQuery(sources.value) : undefined
  void router.push({ path: '/timeline', query: { ...anchorQuery(z, date, today.value), ...(src !== undefined ? { src } : {}) } })
}
const atEnd = computed(() => view.value.to >= today.value)
const prev = () => go(zoom.value, stepAnchor(zoom.value, view.value.date, -1))
const next = () => { if (!atEnd.value) go(zoom.value, stepAnchor(zoom.value, view.value.date, 1)) }
const zoomTo = (z: Zoom) => anchorQuery(z, view.value.date > today.value ? today.value : view.value.date, today.value)
const zoomTabs = computed(() => (['day', 'week', 'month'] as Zoom[]).map(z => ({ id: z, label: z[0]!.toUpperCase() + z.slice(1), to: { path: '/timeline', query: zoomTo(z) } })))
function pickDate(e: Event) {
  const v = (e.target as HTMLInputElement).value
  if (isDateString(v)) go(zoom.value, v > today.value ? today.value : v)
}
function toggleSource(key: LaneKey) {
  const on = sources.value.includes(key) ? sources.value.filter(k => k !== key) : [...sources.value, key]
  const src = sourcesQuery(on)
  void router.replace({ query: { ...route.query, src } })
}
const allSources = () => router.replace({ query: { ...route.query, src: undefined } })

// ---- titles ----
const weekdayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long' })
const weekday = (date: string) => weekdayFmt.format(new Date(`${date}T00:00:00Z`))
const yearOf = (date: string) => date.slice(0, 4)
const title = computed(() => {
  const v = view.value
  if (v.zoom === 'day') return `${fmtLongDate(v.date)} ${yearOf(v.date)}`
  if (v.zoom === 'week') return `Week of ${fmtDayMonth(v.from)} ${yearOf(v.from)}`
  return fmtMonthYear(v.from)
})
const shellTitle = useState<{ path: string; text: string } | null>('shell-title', () => null)
watchEffect(() => {
  const v = view.value
  const text = v.zoom === 'day' ? fmtShortDate(v.date) : v.zoom === 'week' ? `Week of ${fmtShortDate(v.from).split(' ').slice(1).join(' ')}` : fmtMonthYear(v.from)
  shellTitle.value = { path: '/timeline', text }
})
useHead({ title: computed(() => `Timeline · ${title.value}`) })

// ---- data ----
const opts = { server: false, lazy: true } as const
const isDay = computed(() => zoom.value === 'day')
const bounds = computed(() => dayBounds(view.value.date))

const { data: dayRaw, error: dayError } = useAsyncData(
  () => (isDay.value ? `tl-day-${view.value.date}` : 'tl-day-off'),
  () => (isDay.value ? $fetch<DayView>('/api/timeline/day', { query: { date: view.value.date } }) : Promise.resolve(null)),
  opts,
)
const { data: trailRaw, error: trailError, status: trailStatus } = useAsyncData(
  () => (isDay.value ? `tl-trail-${view.value.date}` : 'tl-trail-off'),
  () => (isDay.value ? $fetch<TrailPoint[]>('/api/places/trail', { query: bounds.value }) : Promise.resolve(null)),
  opts,
)
const { data: rangeRaw, error: rangeError } = useAsyncData(
  () => (isDay.value ? 'tl-range-off' : `tl-range-${view.value.from}-${view.value.to}`),
  () => (isDay.value ? Promise.resolve(null) : $fetch<RangeView>('/api/timeline/range', { query: { from: view.value.from, to: view.value.to } })),
  opts,
)
const { data: people, error: peopleError } = useFetch<{ id: string; name: string; personId?: number | null }[]>('/api/people', opts)
const { data: links } = useFetch<{ jellyfin: string | null; immich: string | null; kavita: string | null }>('/api/sources/links', opts)

// Data for another date never shows under this one while the new one loads.
const day = computed(() => (isDay.value && dayRaw.value?.date === view.value.date ? dayRaw.value : null))
const dayFailed = computed(() => isDay.value && !!dayError.value && !day.value)
const trailOk = computed(() => trailStatus.value === 'success' && !!trailRaw.value)
const trail = computed(() => (trailOk.value ? trailRaw.value! : []))
const mapFailed = computed(() => !!trailError.value && !trailRaw.value)
const range = computed(() => (!isDay.value && rangeRaw.value?.from === view.value.from && rangeRaw.value.to === view.value.to ? rangeRaw.value : null))
const rangeFailed = computed(() => !isDay.value && !!rangeError.value && !range.value)

// ---- day ----
const lanesWithData = computed(() => new Set((day.value?.lanes ?? []).filter(l => l.blocks.length || l.pins.length).map(l => l.key)))
const order = computed(() => TODAY_LANE_ORDER.filter(k => sources.value.includes(k)))
const feed = computed(() => (day.value?.feed ?? []).filter(i => i.lane === 'place' || sources.value.includes(i.lane)))
const photoCount = computed(() => (day.value ? day.value.photos.clusters.reduce((n, c) => n + c.photoIds.length, 0) + day.value.photos.unplaced.length : 0))
const daySubtitle = computed(() => {
  const d = day.value
  if (!d) return dayFailed.value ? '' : 'Loading…'
  const events = d.lanes.reduce((n, l) => n + l.count, 0)
  const parts = [`${lanesWithData.value.size} ${lanesWithData.value.size === 1 ? 'source' : 'sources'}`, `${events} ${events === 1 ? 'event' : 'events'}`]
  if (photoCount.value) parts.push(`${photoCount.value} ${photoCount.value === 1 ? 'photo' : 'photos'}`)
  return parts.join(' · ')
})

const selection = ref<Selection | null>(null)
const laneSel = ref<LaneSelect | null>(null)
watch(() => view.value.date, () => { selection.value = null; laneSel.value = null })

function pick(s: Selection | null, fromLanes: LaneSelect | null = null) {
  selection.value = s
  laneSel.value = fromLanes
  if (s && narrow.value) nextTick(() => document.getElementById('tl-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
}
function onLane(p: LaneSelect & { block: LaneBlock }) {
  const d = day.value
  if (!d) return
  const sel = { lane: p.lane, index: p.index }
  if (p.lane === 'places') {
    const stay = d.stays.find(s => s.id === p.block.stayId)
    return pick(stay ? { kind: 'stay', stay } : null, sel)
  }
  if (p.lane === 'photos') {
    // A photo pin opens the group it belongs to, when there is one (pins and groups come from the same photos).
    const cluster = d.photos.clusters.find(c => minuteOfDay(c.start, d.date) <= p.block.start && p.block.start <= minuteOfDay(c.end, d.date))
    if (cluster) return pick({ kind: 'cluster', cluster }, sel)
  }
  pick({ kind: 'block', lane: p.lane, block: p.block }, sel)
}
function onMap(r: { kind: 'stay' | 'cluster'; id: number | string }) {
  const d = day.value
  if (!d) return
  if (r.kind === 'stay') {
    const stay = d.stays.find(s => s.id === r.id)
    if (stay) pick({ kind: 'stay', stay })
  } else {
    const cluster = d.photos.clusters.find(c => c.photoIds[0] === r.id)
    if (cluster) pick({ kind: 'cluster', cluster })
  }
}
const feedSelected = computed(() => (selection.value?.kind === 'feed' ? selection.value.item : null))

const walked = computed(() => (trailOk.value && day.value ? trailDistanceM(trail.value, bounds.value.from, bounds.value.to) : null))
const mapMore = computed(() => (walked.value ? `${fmtDistance(walked.value)} · trail coloured by time of day` : 'Trail coloured by time of day'))
const dayMapHeight = computed(() => (narrow.value ? 240 : 380))

// ---- week and month ----
type TileKey = 'coding' | 'music' | 'watching' | 'doom'
const RANGE_TILES: { key: TileKey; label: string; color: string; better: Better }[] = [
  { key: 'coding', label: 'Coding', color: 'var(--c-coding)', better: 'more' },
  { key: 'music', label: 'Music', color: 'var(--c-music)', better: 'neutral' },
  { key: 'watching', label: 'Watching', color: 'var(--c-watch)', better: 'less' },
  { key: 'doom', label: 'Doom-scrolling', color: 'var(--c-doom)', better: 'less' },
]
const pastDays = computed(() => (range.value?.days ?? []).filter(d => d.date <= today.value))
const top = (days: RangeDay[], of: (d: RangeDay) => number) => days.reduce<RangeDay | null>((best, d) => (of(d) > 0 && (!best || of(d) > of(best)) ? d : best), null)
const minutesOf = (m: RangeMinutes, k: TileKey) => m[k] ?? 0

const tiles = computed(() => {
  const r = range.value
  if (!r) return null
  const week = zoom.value === 'week'
  const counted = Math.max(1, pastDays.value.length)
  const minuteTiles = RANGE_TILES.map((t) => {
    const total = minutesOf(r.totals, t.key)
    const best = top(pastDays.value, d => minutesOf(d.minutes, t.key))
    let note = ''
    if (week && best) note = t.key === 'doom' ? `Worst: ${weekday(best.date)}, ${fmtMinutes(minutesOf(best.minutes, t.key))}` : `Busiest: ${weekday(best.date)}`
    else if (!week && total) note = t.key === 'doom' ? `${fmtMinutes(total / counted)} a day` : `Daily average ${fmtMinutes(total / counted)}`
    return { key: t.key, label: t.label, color: t.color, value: fmtMinutes(total), delta: delta(total, minutesOf(r.previous, t.key), t.better), note }
  })
  const photos = r.days.reduce((n, d) => n + d.photoCount, 0)
  const mostPhotos = top(pastDays.value, d => d.photoCount)
  const awayTop = r.places.find(p => !p.isHome)
  return [
    ...minuteTiles,
    { key: 'photos', label: 'Photos', color: 'var(--c-photo)', value: String(photos), delta: undefined, note: week ? (mostPhotos ? `Most on ${weekday(mostPhotos.date)}` : '') : (r.people.length ? `${r.people.length} ${r.people.length === 1 ? 'person' : 'people'}` : '') },
    { key: 'places', label: 'Places', color: 'var(--c-place)', value: String(r.places.length), delta: undefined, note: awayTop ? `Most time: ${awayTop.name}` : '' },
  ]
})
const rangeSubtitle = computed(() => {
  const v = view.value
  if (v.zoom === 'week') return `${weekday(v.from)} ${Number(v.from.slice(8))} – ${weekday(v.to)} ${fmtDayMonth(v.to)}`
  if (!range.value) return rangeFailed.value ? '' : 'Loading…'
  const n = range.value.days.filter(d => d.recordedMinutes > 0).length
  return `${n} ${n === 1 ? 'day' : 'days'} recorded${v.to >= today.value ? ' so far' : ''}`
})

// "Places this week": dots and names only, no trail.
const weekStays = computed(() => (range.value?.places ?? []).map((p, i) => ({
  id: i, start: view.value.from, end: view.value.to, minutes: p.minutes, lat: p.lat, lon: p.lon,
  name: p.isHome ? 'Home' : p.name, placeId: null, isHome: p.isHome, running: false,
})))
const placeRows = computed(() => {
  const list = range.value?.places ?? []
  const max = Math.max(1, ...list.map(p => p.minutes))
  return list.slice(0, 8).map(p => ({ ...p, pct: Math.max(2, (p.minutes / max) * 100) }))
})
const PHOTOS_SHOWN = 12
const rangeFaces = computed(() => {
  const names = new Map((people.value ?? []).map(p => [p.id, p]))
  return (range.value?.people ?? []).flatMap(p => (names.has(p.id) ? [{ ...p, name: names.get(p.id)!.name, personId: names.get(p.id)!.personId ?? null }] : [])).slice(0, 8)
})
const rangeEnlarge = computed(() => `/places?from=${view.value.from}&to=${view.value.to}`)
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1>{{ title }}</h1>
        <p>{{ isDay ? daySubtitle : rangeSubtitle }}</p>
      </div>
      <div class="tools">
        <NavTabs :tabs="zoomTabs" :current="zoom" aria-label="Zoom" />
        <IconButton class="date-nav" :label="`Previous ${zoom}`" icon="ChevronLeft" @click="prev" />
        <UiInput class="date-pick h-9 w-auto" type="date" aria-label="Pick a date" :model-value="view.date > today ? today : view.date" :max="today" @change="pickDate" />
        <IconButton class="date-nav" :label="`Next ${zoom}`" icon="ChevronRight" :disabled="atEnd" @click="next" />
      </div>
    </div>

    <ClientOnly>
      <Teleport defer to="#phone-top-slot">
        <IconButton variant="ghost" :label="`Previous ${zoom}`" icon="ChevronLeft" @click="prev" />
        <IconButton variant="ghost" :label="`Next ${zoom}`" icon="ChevronRight" :disabled="atEnd" @click="next" />
      </Teleport>
    </ClientOnly>

    <!-- ===== Day ===== -->
    <template v-if="isDay">
      <div class="chips" role="group" aria-label="Sources shown">
        <UiToggle
          v-for="k in SOURCE_KEYS" :key="k" variant="outline" size="sm" class="chip" :class="{ off: !sources.includes(k), nodata: day && !lanesWithData.has(k) }"
          :model-value="sources.includes(k)" @update:model-value="toggleSource(k)"
        >
          <i :style="{ background: laneColor(k) }" aria-hidden="true" />{{ LANE_LABELS[k] }}
        </UiToggle>
        <UiButton v-if="sources.length < SOURCE_KEYS.length" type="button" variant="ghost" size="sm" class="chip all" @click="allSources">Show all</UiButton>
      </div>

      <Card title="Hour by hour" :sub="narrow ? 'Pinch to zoom the hours' : 'Drag to move along the day · ctrl + scroll or pinch to zoom'">
        <LoadState :ready="!!day" :failed="dayFailed" what="this day">
          <DayLanes v-if="day" :day="day" :order="order" zoomable :selected="laneSel" @select="onLane" />
        </LoadState>
      </Card>

      <div class="grid">
        <Card class="s7" title="Everything, in order" sub="Runs of songs and short app sessions are grouped">
          <LoadState :ready="!!day" :failed="dayFailed" what="this day">
            <EmptyState v-if="!feed.length" title="Nothing to list" :text="sources.length < SOURCE_KEYS.length ? 'Nothing from the sources picked above. Try Show all.' : 'Entries appear as soon as a source has something for the day.'" />
            <DayFeed v-else :items="feed" :selected="feedSelected" :people="people ?? null" @select="item => pick({ kind: 'feed', item })" />
          </LoadState>
        </Card>
        <div class="s5 col">
          <Card title="Map" color="var(--c-place)" :more="mapMore">
            <p v-if="mapFailed" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load the trail for this day. Try refreshing the page.</p>
            <MapView
              v-else :trail="trail" :stays="day?.stays ?? []" :clusters="day?.photos.clusters ?? []" color-trail-by-time :videos="day?.photos.videos"
              :height="dayMapHeight" :enlarge-to="`/places?from=${view.date}&to=${view.date}`" @select="onMap"
            />
          </Card>
          <div id="tl-detail">
            <DayDetailPanel
              v-if="day" :selection="selection" :day="day" :date="view.date" :trail="trail" :trail-ok="trailOk"
              :people="peopleError ? null : people ?? null" :immich="links?.immich ?? null"
            />
          </div>
        </div>
      </div>
    </template>

    <!-- ===== Week and month ===== -->
    <template v-else>
      <p v-if="rangeFailed" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load this {{ zoom }}. Try refreshing the page.</p>
      <section v-else class="tiles" aria-label="Totals">
        <template v-if="tiles">
          <StatTile v-for="t in tiles" :key="t.key" :label="t.label" :color="t.color" :value="t.value" :delta="t.delta" :note="t.note" />
        </template>
        <template v-else>
          <StatTile v-for="t in RANGE_TILES" :key="t.key" :label="t.label" :color="t.color" value="…" />
          <StatTile label="Photos" color="var(--c-photo)" value="…" />
          <StatTile label="Places" color="var(--c-place)" value="…" />
        </template>
      </section>
      <p v-if="tiles" class="cmp">Compared with the {{ zoom }} before</p>

      <div v-if="zoom === 'week'" class="grid">
        <Card class="s8" title="Each day, hour by hour" more="Click a day to open it">
          <LoadState :ready="!!range" :failed="rangeFailed" what="this week">
            <RangeWeekLanes v-if="range" :days="range.days" :today="today" />
          </LoadState>
        </Card>
        <div class="s4 col">
          <Card title="Places this week" color="var(--c-place)" :more="range ? `${range.places.length} ${range.places.length === 1 ? 'place' : 'places'}` : undefined">
            <LoadState :ready="!!range" :failed="rangeFailed" what="places">
              <EmptyState v-if="range && !range.places.length" title="No places this week" text="Places appear once a phone has sent its location." />
              <template v-else-if="range">
                <MapView :stays="weekStays" :show-trail="false" :height="narrow ? 220 : 260" :enlarge-to="rangeEnlarge" />
                <ul class="rows">
                  <li v-for="p in placeRows" :key="`${p.name}-${p.lat}`" class="hrow">
                    <span class="n">{{ p.isHome ? 'Home' : p.name }}<small>{{ p.days }} {{ p.days === 1 ? 'day' : 'days' }}</small></span>
                    <span class="hbar" aria-hidden="true"><span :style="{ width: `${p.pct}%` }" /></span>
                    <span class="t">{{ fmtMinutes(p.minutes) }}</span>
                  </li>
                </ul>
              </template>
            </LoadState>
          </Card>
          <Card title="Photos this week" color="var(--c-photo)" :more="range ? String(range.days.reduce((n, d) => n + d.photoCount, 0)) : undefined">
            <LoadState :ready="!!range" :failed="rangeFailed" what="photos">
              <EmptyState v-if="range && !range.photoIds.length" title="No photos this week" text="Photos appear once Immich has synced them." />
              <template v-else-if="range">
                <div class="photos">
                  <div v-for="(id, i) in range.photoIds.slice(0, PHOTOS_SHOWN)" :key="id" class="ph"><MediaPhotoTile :ids="range.photoIds" :index="i" :videos="range.videos" /></div>
                </div>
                <p v-if="range.photoIds.length > PHOTOS_SHOWN" class="m-0 text-[13px] text-muted-foreground rest">+{{ range.photoIds.length - PHOTOS_SHOWN }} more</p>
                <div v-if="rangeFaces.length" class="faces"><FaceChip v-for="f in rangeFaces" :key="f.id" :src="`/api/people/${encodeURIComponent(f.id)}/thumbnail`" :name="f.name" :count="f.count" :to="f.personId ? `/people/${f.personId}` : undefined" /></div>
              </template>
            </LoadState>
          </Card>
        </div>
      </div>

      <template v-else>
        <Card :title="fmtMonthYear(view.from)" sub="Each day: hours recorded, a photo, where you spent the most time away from home, and minutes by source">
          <LoadState :ready="!!range" :failed="rangeFailed" what="this month">
            <RangeMonthCalendar v-if="range" :days="range.days" :today="today" />
          </LoadState>
        </Card>
        <Card title="Each source across the month" more="Darker = more time">
          <LoadState :ready="!!range" :failed="rangeFailed" what="this month">
            <RangeSourceMonthRows v-if="range" :days="range.days" :totals="range.totals" />
          </LoadState>
        </Card>
      </template>
    </template>
  </div>
</template>

<style scoped>
.date-pick { color-scheme: light dark; min-width: 0; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
/* source chips: shadcn Toggles (several can be on at once); "on" keeps the plain card look, off fades.
   They render through reka's Primitive, and after a client-side navigation Vue doesn't give that button this
   page's scope attribute, so the rules reach the chips from the .chips row with :deep(). Each chip keeps
   its label's width (flex: none), otherwise a long row squashes them down to the toggle's 32px minimum. */
.chips :deep(.chip) { flex: none; }
.chips :deep(.chip[data-state='on']) { background: var(--panel); }
.chips :deep(.chip i) { width: 9px; height: 9px; border-radius: 2px; display: inline-block; flex: none; }
.chips :deep(.chip.off) { opacity: .45; }
.chips :deep(.chip.off i) { background: transparent !important; box-shadow: inset 0 0 0 1.5px var(--text-muted); }
.chips :deep(.chip.nodata:not(.off)) { color: var(--text-muted); }
.chips :deep(.chip.all) { color: var(--brand); }
.col { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.cmp { margin: -8px 0 0; color: var(--text-muted); font-size: 12px; }
.rows { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.hrow { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) auto; gap: 10px; align-items: center; font-size: 12.5px; }
.hrow .n { display: flex; flex-direction: column; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.hrow small { color: var(--text-muted); font-size: 11px; }
.hbar { height: 6px; background: var(--panel2); border-radius: 3px; overflow: hidden; }
.hbar span { display: block; height: 100%; background: var(--c-place); border-radius: 3px; }
.hrow .t { color: var(--soft); white-space: nowrap; }
.photos { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.ph { aspect-ratio: 1; min-width: 0; }
.rest { margin: 0; }
.faces { margin-top: 4px; }
@media (max-width: 859.98px) {
  /* the phone top bar carries the arrows; the header keeps the title, zoom and the date picker */
  .date-nav, .tools :deep(.date-nav) { display: none; }
  .head h1 { font-size: 20px; }
  .tools { width: 100%; justify-content: space-between; }
  .chips { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 4px; }
  .chips :deep(.chip) { min-height: 44px; }
}
</style>
