<script setup lang="ts">
import type { StayView } from '~~/shared/types/insights'
import type { TrailPoint } from '~/utils/mapTrail'
import type { ListedPhoto, PlacesRange } from '~/utils/placesPage'
import type { PickedRange } from '~/utils/range'
import { stepDay } from '~/utils/placesPage'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { rangeDates, rangeFromQuery, sameRange, withRange } from '~/utils/range'

// Places (spec §8.8), which is also the enlarged map: every map's Enlarge button lands here with ?from&to.
// The range lives in the address. The trail and photos are fetched in 31-day pieces (their endpoints' limit).
const route = useRoute()
const router = useRouter()
const narrow = useNarrow()

type Summary = {
  distanceKm: number
  places: { placeId: number | null; name: string; minutes: number; visits: number; lastAt: string; isHome: boolean }[]
  awayMinutes: number
  longestTripKm: number
  photosAway: number
  countries: string[]
}
type CountryGroup = { country: string; cities: string[]; first: string; last: string; count: number }
type Countries = { trailStart: string | null; trail: CountryGroup[]; photosBefore: CountryGroup[] }

const opts = { server: false, lazy: true } as const
const today = computed(() => todayLocal())
const q = (k: string) => (typeof route.query[k] === 'string' ? route.query[k] as string : undefined)

const { data: countries, status: countriesStatus, error: countriesError } = useFetch<Countries>('/api/places/countries', opts)
// The range picker's choice (?range / ?from&to, 7 days by default). "All" (?range=all) is Places' own: it starts on
// the first trail day, so it moves with the trail rather than being a fixed pair of dates.
const PLACES_DEFAULT: PickedRange = { preset: '7d' }
const picked = computed(() => rangeFromQuery(route.query, 'places', today.value) ?? PLACES_DEFAULT)
const isAll = computed(() => q('range') === 'all' && !(isDateString(q('from')) && isDateString(q('to'))))
const allRange = computed(() => {
  const r = parsePlacesRange({ range: 'all' }, today.value, countries.value?.trailStart ?? null)
  return { from: r.from, to: r.to }
})
const range = computed<PlacesRange>(() => {
  if (isAll.value) return { preset: 'all', ...allRange.value }
  const p = picked.value
  if ('preset' in p) {
    const d = rangeDates(p, today.value)
    return { preset: p.preset, from: d.from, to: d.to }
  }
  return { preset: null, from: p.from, to: p.to }
})
const pickerValue = computed<PickedRange>(() => (isAll.value ? allRange.value : picked.value))
const pickerExtras = computed(() => [{ label: 'All', range: allRange.value }])
function setRange(r: PickedRange) {
  const query = !('preset' in r) && sameRange(r, allRange.value) ? { range: 'all' } : withRange({}, r, 'places')
  void router.push({ path: '/places', query })
}
// "All" starts on the first trail day, so it waits for that before asking for anything.
const waiting = computed(() => range.value.preset === 'all' && countriesStatus.value !== 'success' && countriesStatus.value !== 'error')
const key = computed(() => (waiting.value ? 'wait' : `${range.value.from}-${range.value.to}`))
const rq = computed(() => ({ from: range.value.from, to: range.value.to }))

const { data: summaryRaw, error: summaryError, refresh: refreshSummary } = useAsyncData(
  () => `pl-sum-${key.value}`,
  () => (waiting.value ? Promise.resolve(null) : $fetch<Summary & { previous: Summary }>('/api/places/summary', { query: rq.value }).then(s => ({ ...s, ...rq.value }))),
  opts,
)
const { data: staysRaw, error: staysError, refresh: refreshStays } = useAsyncData(
  () => `pl-stays-${key.value}`,
  () => (waiting.value ? Promise.resolve(null) : $fetch<StayView[]>('/api/places/stays', { query: rq.value }).then(list => ({ list, ...rq.value }))),
  opts,
)
const { data: trailRaw, error: trailError } = useAsyncData(
  () => `pl-trail-${key.value}`,
  async () => {
    if (waiting.value) return null
    const parts = await Promise.all(chunkDays(range.value.from, range.value.to, 31).map((c) => {
      const from = dayBounds(c.from).from
      const to = dayBounds(c.to).to
      return $fetch<TrailPoint[]>('/api/places/trail', { query: { from, to } })
    }))
    return { list: parts.flat(), ...rq.value }
  },
  opts,
)
const { data: photosRaw, error: photosError } = useAsyncData(
  () => `pl-photos-${key.value}`,
  async () => {
    if (waiting.value) return null
    const parts = await Promise.all(chunkDays(range.value.from, range.value.to, 31).map(c => $fetch<ListedPhoto[]>('/api/photos', { query: c })))
    return { list: parts.flat(), ...rq.value }
  },
  opts,
)

// Results for another range are never shown under this one while the new one loads.
const same = (r: { from: string; to: string } | null | undefined) => !!r && r.from === range.value.from && r.to === range.value.to
const summary = computed(() => (same(summaryRaw.value) ? summaryRaw.value! : null))
const stays = computed(() => (same(staysRaw.value) ? staysRaw.value!.list : null))
const trail = computed(() => (same(trailRaw.value) ? trailRaw.value!.list : []))
const photos = computed(() => (same(photosRaw.value) ? photosRaw.value!.list : null))
const summaryFailed = computed(() => !!summaryError.value && !summary.value)

function showDays(from: string, to: string) { void router.push({ path: '/places', query: { from, to } }) }

// ---- one day picked: arrows step to the day before or after ----
const oneDay = computed(() => range.value.from === range.value.to)
const prevDay = computed(() => (oneDay.value ? stepDay(range.value.from, -1, today.value) : null))
const nextDay = computed(() => (oneDay.value ? stepDay(range.value.from, 1, today.value) : null))

// ---- titles ----
const periodName = computed(() => {
  const r = range.value
  if (r.preset === 'today') return 'today'
  if (r.preset === '7d') return 'the last 7 days'
  if (r.preset === '30d') return 'the last 30 days'
  if (r.preset === 'year') return 'this year'
  if (r.preset === 'all') return 'all time'
  return r.from === r.to ? fmtShortDate(r.from) : `${fmtShortDate(r.from)} – ${fmtShortDate(r.to)}`
})
useHead({ title: 'Places' })

// ---- tiles ----
const diff = (n: number, prev: number, unit = '') => {
  const d = Math.round((n - prev) * 10) / 10
  return { text: d === 0 ? '–' : `${d > 0 ? '▲' : '▼'} ${Math.abs(d)}${unit}`, cls: 'flat' as const }
}
const elapsedMinutes = computed(() => {
  const start = Date.parse(dayBounds(range.value.from).from)
  const end = Math.min(Date.now(), Date.parse(dayBounds(range.value.to).to))
  return Math.max(1, (end - start) / 60_000)
})
const photoTotal = computed(() => photos.value?.length ?? null)
const countryNames = computed(() => (summary.value?.countries ?? []).map(countryLabel))
const tiles = computed(() => {
  const s = summary.value
  if (!s) return null
  const p = s.previous
  const awayPct = Math.round((s.awayMinutes / elapsedMinutes.value) * 100)
  return [
    { key: 'distance', label: 'Distance', value: `${s.distanceKm} km`, delta: diff(s.distanceKm, p.distanceKm, ' km'), note: `vs ${p.distanceKm} km before` },
    { key: 'places', label: 'Places', value: String(s.places.length), delta: diff(s.places.length, p.places.length), note: `vs ${p.places.length} before` },
    { key: 'away', label: 'Away from home', value: fmtMinutes(s.awayMinutes), delta: undefined, note: s.awayMinutes ? `${awayPct}% of the time` : '' },
    { key: 'trip', label: 'Longest trip', value: `${s.longestTripKm} km`, delta: undefined, note: s.longestTripKm ? 'From home and back' : '' },
    { key: 'photos', label: 'Photos taken out', value: String(s.photosAway), delta: diff(s.photosAway, p.photosAway), note: photoTotal.value !== null ? `of ${photoTotal.value} in all` : '' },
    { key: 'countries', label: 'Countries', value: String(s.countries.length), delta: undefined, note: countryNames.value.slice(0, 3).join(', ') },
  ]
})

// ---- map ----
// One day: a dot per visit, coloured by the time of day (as on Today and Timeline). Longer: one dot per saved
// place and per unnamed spot, not one per stay, so a busy year is still readable.
const unnamed = computed(() => groupUnnamedStays(stays.value ?? []))
const mapStays = computed<StayView[]>(() => {
  const list = stays.value ?? []
  if (range.value.from === range.value.to) return list
  const seen = new Set<number>()
  const named = list.filter(s => s.placeId !== null && !seen.has(s.placeId) && seen.add(s.placeId))
  return [
    ...named,
    ...unnamed.value.map((u, i) => ({ id: -1 - i, start: u.lastAt, end: u.lastAt, minutes: u.minutes, lat: u.lat, lon: u.lon, name: 'Unnamed place', placeId: null, isHome: false, running: false })),
  ]
})
const clusters = computed(() => groupPhotosByArea(photos.value ?? []))
const mapVideos = computed(() => Object.fromEntries((photos.value ?? []).filter(p => p.isVideo).map(p => [p.id, p.durationSec ?? 0])))
const viewportH = ref(800)
onMounted(() => {
  const read = () => { viewportH.value = window.innerHeight }
  read()
  window.addEventListener('resize', read)
  onBeforeUnmount(() => window.removeEventListener('resize', read))
})
// Full screen on a phone: the viewport minus the top bar and the tab bar.
const mapHeight = computed(() => (narrow.value ? Math.max(320, viewportH.value - 150) : 660))
const mapFailed = computed(() => !!trailError.value && !trailRaw.value)

// ---- notices ----
const trailStartDate = computed(() => (countries.value?.trailStart ? localDateOf(countries.value.trailStart) : null))
const trailNotice = computed(() => {
  if (!countries.value) return null
  if (!trailStartDate.value) return 'No location trail yet: places appear once a phone sends its location. Older places come from photo locations.'
  if (range.value.from < trailStartDate.value) return `Trail starts ${fmtShortDate(trailStartDate.value).split(' ').slice(1).join(' ')}; older places come from photo locations.`
  return null
})

async function changed() {
  await Promise.all([refreshSummary(), refreshStays()])
}

const photoYears = computed(() => {
  const list = countries.value?.photosBefore ?? []
  if (!list.length) return null
  const first = list.reduce((a, c) => (c.first < a ? c.first : a), list[0]!.first).slice(0, 4)
  const last = list.reduce((a, c) => (c.last > a ? c.last : a), list[0]!.last).slice(0, 4)
  return first === last ? first : `${first}–${last}`
})
const since = (date: string) => `since ${fmtMonthYear(date)}`
const years = (c: CountryGroup) => (c.first.slice(0, 4) === c.last.slice(0, 4) ? c.first.slice(0, 4) : `${c.first.slice(0, 4)}–${c.last.slice(0, 4)}`)
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1>Places</h1>
        <p>From OwnTracks on both phones · map tiles and place names come from a map file on your server</p>
      </div>
      <div class="tools">
        <RangePicker :model-value="pickerValue" :extras="pickerExtras" @update:model-value="setRange" />
        <div v-if="oneDay" class="steps" role="group" aria-label="Step a day">
          <UiButton variant="outline" size="icon" class="step-btn" :disabled="!prevDay" aria-label="Day before" @click="prevDay && showDays(prevDay, prevDay)"><ChevronLeft /></UiButton>
          <UiButton variant="outline" size="icon" class="step-btn" :disabled="!nextDay" aria-label="Day after" @click="nextDay && showDays(nextDay, nextDay)"><ChevronRight /></UiButton>
        </div>
      </div>
    </div>
    <SourceWarning :sources="{ 'owntracks-stays': 'Places' }" />
    <p v-if="trailNotice" class="trail-note">{{ trailNotice }}</p>

    <p v-if="summaryFailed" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load the numbers for this range. Try refreshing the page.</p>
    <section v-else class="tiles" aria-label="Totals">
      <template v-if="tiles">
        <StatTile v-for="t in tiles" :key="t.key" :label="t.label" color="var(--c-place)" :value="t.value" :delta="t.delta" :note="t.note" />
      </template>
      <template v-else>
        <StatTile v-for="l in ['Distance', 'Places', 'Away from home', 'Longest trip', 'Photos taken out', 'Countries']" :key="l" :label="l" color="var(--c-place)" value="…" />
      </template>
    </section>

    <div class="grid">
      <Card class="s8 map-card" title="Map" color="var(--c-place)" :more="periodName">
        <p v-if="mapFailed" class="map-note m-0 text-[13px] text-destructive" role="alert">Couldn't load the trail. Try refreshing the page.</p>
        <MapView v-else :trail="trail" :stays="mapStays" :clusters="clusters" :color-trail-by-time="range.from === range.to" :videos="mapVideos" :height="mapHeight" />
        <p v-if="photosError" class="map-note m-0 text-[13px] text-destructive" role="alert">Couldn't load photo pins.</p>
        <p class="map-note m-0 text-[13px] text-muted-foreground">Satellite is the one view that can't come from your server: it loads imagery from Esri, which then sees the area you're looking at. It stays off until you pick it.</p>
      </Card>
      <div class="s4 col">
        <Card title="Places you went" color="var(--c-place)" :more="periodName">
          <LoadState :ready="!!summary && !!stays" :failed="summaryFailed || (!!staysError && !stays)" what="places">
            <PlacesPlaceList v-if="summary" :named="summary.places" :unnamed="unnamed" @changed="changed" />
          </LoadState>
        </Card>
        <Card title="Countries and cities" more="all time">
          <LoadState :ready="!!countries" :failed="!!countriesError && !countries" what="countries">
            <template v-if="countries">
              <EmptyState v-if="!countries.trail.length && !countries.photosBefore.length" title="No countries yet" text="Countries appear from the trail and from where your Immich photos were taken." />
              <ul v-else class="rows">
                <li v-for="c in countries.trail" :key="`t${c.country}`" class="hrow">
                  <span class="n"><b>{{ c.country }}</b><small>{{ c.cities.join(', ') }}</small></span>
                  <span class="t">{{ since(c.first) }}</span>
                </li>
                <template v-if="countries.photosBefore.length">
                  <li class="hrow sub-h">
                    <span class="n"><b>From photos before OwnTracks</b><small>{{ photoYears }}</small></span>
                    <span class="t">{{ countries.photosBefore.length }} {{ countries.photosBefore.length === 1 ? 'country' : 'countries' }}</span>
                  </li>
                  <li v-for="c in countries.photosBefore" :key="`p${c.country}`" class="hrow">
                    <span class="n"><b>{{ c.country }}</b><small>{{ c.cities.slice(0, 4).join(', ') || 'No town recorded' }}</small></span>
                    <span class="t">{{ years(c) }}</span>
                  </li>
                </template>
              </ul>
              <p v-if="countries.photosBefore.length" class="m-0 text-[13px] text-muted-foreground">Older places come from where your Immich photos were taken.</p>
            </template>
          </LoadState>
        </Card>
      </div>
    </div>
  </div>
</template>

<style scoped>
.trail-note { margin: -8px 0 0; color: var(--text-muted); font-size: 12.5px; }
.steps { display: flex; gap: 4px; }
.trail-note { color: var(--soft); }
.col { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.hrow { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: baseline; font-size: 12.5px; }
.hrow .n { display: flex; flex-direction: column; min-width: 0; }
.hrow b { font-weight: 500; }
.hrow small { color: var(--text-muted); font-size: 11.5px; overflow-wrap: anywhere; }
.hrow .t { color: var(--soft); white-space: nowrap; font-size: 12px; }
.sub-h { border-top: 1px solid var(--line); padding-top: 10px; }
@media (max-width: 859.98px) {
  .tools { width: 100%; }
  .tools :deep(.range-trigger) { flex: 1 1 auto; }
  .step-btn { width: 44px; height: 44px; }
  /* phone: the map runs edge to edge inside its card */
  .map-card { padding-left: 0; padding-right: 0; }
  .map-card :deep([data-slot='card-header']), .map-card .map-note { padding: 0 14px; }
}
</style>
