<script setup lang="ts">
import type { StayView } from '~~/shared/types/insights'
import type { TrailPoint } from '~/utils/mapTrail'
import type { ListedPhoto, PlacesPreset } from '~/utils/placesPage'
import { customRange, stepDay } from '~/utils/placesPage'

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
const range = computed(() => parsePlacesRange({ range: q('range'), from: q('from'), to: q('to') }, today.value, countries.value?.trailStart ?? null))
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

function setPreset(p: PlacesPreset) { void router.push({ path: '/places', query: { range: p } }) }
function showDays(from: string, to: string) { void router.push({ path: '/places', query: { from, to } }) }

// ---- custom range: one day or from–to, and arrows to step a single day ----
const picking = ref(false)
const pickMode = ref<'day' | 'range'>('day')
const pickFrom = ref('')
const pickTo = ref('')
const pickError = ref('')
watch(picking, (open) => {
  if (!open) return
  pickMode.value = range.value.from === range.value.to ? 'day' : 'range'
  pickFrom.value = range.value.from
  pickTo.value = range.value.to
  pickError.value = ''
})
function applyCustom() {
  const r = customRange(pickFrom.value, pickMode.value === 'day' ? null : pickTo.value, today.value)
  if (!r) {
    pickError.value = 'Pick a date.'
    return
  }
  picking.value = false
  showDays(r.from, r.to)
}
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
// One dot per saved place and per unnamed spot, not one per stay, so a busy year is still readable.
const unnamed = computed(() => groupUnnamedStays(stays.value ?? []))
const mapStays = computed<StayView[]>(() => {
  const list = stays.value ?? []
  const seen = new Set<number>()
  const named = list.filter(s => s.placeId !== null && !seen.has(s.placeId) && seen.add(s.placeId))
  return [
    ...named,
    ...unnamed.value.map((u, i) => ({ id: -1 - i, start: u.lastAt, end: u.lastAt, minutes: u.minutes, lat: u.lat, lon: u.lon, name: 'Unnamed place', placeId: null, isHome: false, running: false })),
  ]
})
const clusters = computed(() => groupPhotosByArea(photos.value ?? []))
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
        <div class="seg" role="group" aria-label="Range">
          <button v-for="p in PLACES_PRESETS" :key="p.id" type="button" :class="{ on: range.preset === p.id }" :aria-pressed="range.preset === p.id" @click="setPreset(p.id)">{{ p.label }}</button>
          <button type="button" :class="{ on: range.preset === null }" :aria-expanded="picking" aria-controls="range-picker" @click="picking = !picking">{{ range.preset === null ? periodName : 'Pick dates' }}</button>
        </div>
        <div v-if="oneDay" class="steps" role="group" aria-label="Step a day">
          <button type="button" class="btn icon" :disabled="!prevDay" aria-label="Day before" @click="prevDay && showDays(prevDay, prevDay)">←</button>
          <button type="button" class="btn icon" :disabled="!nextDay" aria-label="Day after" @click="nextDay && showDays(nextDay, nextDay)">→</button>
        </div>
      </div>
    </div>
    <SourceWarning :sources="{ 'owntracks-stays': 'Places' }" />
    <form v-if="picking" id="range-picker" class="picker card" @submit.prevent="applyCustom">
      <div class="seg small" role="group" aria-label="Pick">
        <button type="button" :class="{ on: pickMode === 'day' }" :aria-pressed="pickMode === 'day'" @click="pickMode = 'day'">One day</button>
        <button type="button" :class="{ on: pickMode === 'range' }" :aria-pressed="pickMode === 'range'" @click="pickMode = 'range'">From – to</button>
      </div>
      <label>{{ pickMode === 'day' ? 'Day' : 'From' }} <input v-model="pickFrom" type="date" :max="today" required></label>
      <label v-if="pickMode === 'range'">To <input v-model="pickTo" type="date" :max="today" required></label>
      <button type="submit" class="btn primary">Show</button>
      <button type="button" class="btn" @click="picking = false">Cancel</button>
      <p v-if="pickError" class="card-err" role="alert">{{ pickError }}</p>
      <p class="hint">Up to 400 days. The trail starts when the phones started sending; earlier days show places from photos.</p>
    </form>
    <p v-if="range.preset === null" class="range-note">Showing {{ periodName }}</p>
    <p v-if="trailNotice" class="trail-note">{{ trailNotice }}</p>

    <p v-if="summaryFailed" class="card-err" role="alert">Couldn't load the numbers for this range. Try refreshing the page.</p>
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
        <p v-if="mapFailed" class="card-err" role="alert">Couldn't load the trail. Try refreshing the page.</p>
        <MapView v-else :trail="trail" :stays="mapStays" :clusters="clusters" :color-trail-by-time="range.from === range.to" :height="mapHeight" />
        <p v-if="photosError" class="card-err" role="alert">Couldn't load photo pins.</p>
        <p class="card-sub">Satellite is the one view that can't come from your server: it loads imagery from Esri, which then sees the area you're looking at. It stays off until you pick it.</p>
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
              <p v-if="countries.photosBefore.length" class="card-sub">Older places come from where your Immich photos were taken.</p>
            </template>
          </LoadState>
        </Card>
      </div>
    </div>
  </div>
</template>

<style scoped>
.range-note, .trail-note { margin: -8px 0 0; color: var(--text-muted); font-size: 12.5px; }
.steps { display: flex; gap: 4px; }
.picker { flex-direction: row; flex-wrap: wrap; align-items: flex-end; gap: 10px; }
.picker label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--text-muted); }
.picker .small button { min-height: 32px; padding: 3px 10px; font-size: 12.5px; }
.picker .primary { background: var(--c-place); border-color: var(--c-place); color: #111; }
.picker .hint { flex-basis: 100%; margin: 0; color: var(--text-muted); font-size: 12px; }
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
  .tools, .seg { width: 100%; }
  .seg { flex-wrap: wrap; }
  .seg button { flex: 1 0 auto; justify-content: center; min-height: 44px; }
  /* phone: the map runs edge to edge inside its card */
  .map-card { padding-left: 0; padding-right: 0; }
  .map-card :deep(.card-h), .map-card .card-sub, .map-card .card-err { padding: 0 14px; }
}
</style>
