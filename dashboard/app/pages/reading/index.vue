<script setup lang="ts">
import { withKey } from '~/utils/range'
import type { Book, BookSort, LibraryView, SeriesSummary } from '~~/shared/types/books'
import type { CodingInsightsDay } from '~~/shared/types/coding'
import type { ReadingSummary } from '~~/shared/types/reading'

// Reading (spec §8.6): the whole library (Kavita and physical), the reading timer, reading by date and the year.
useHead({ title: 'Reading' })
const route = useRoute()
const router = useRouter()
const { rank } = useSlotColors()

type Filter = 'all' | 'kavita' | 'physical' | 'want'
const filter = computed<Filter>(() => (['kavita', 'physical', 'want'].includes(route.query.show as string) ? route.query.show as Filter : 'all'))
const sort = computed<BookSort>(() => (['title', 'author', 'rating'].includes(route.query.sort as string) ? route.query.sort as BookSort : 'recent'))
const { range, dates, phrase, key: rangeK, presets, set: setRange } = usePageRange('reading')
const view = computed<LibraryView>(() => (route.query.view === 'series' ? 'series' : 'books'))
const DEFAULTS = { show: 'all', sort: 'recent', view: 'books' }
function go(key: 'show' | 'sort' | 'view', v: string) {
  void router.push({ path: '/reading', query: withKey(route.query, key, v, DEFAULTS[key]) })
}

const opts = { server: false, lazy: true } as const
const libQuery = computed(() => ({ sort: sort.value, ...(filter.value === 'kavita' || filter.value === 'physical' ? { format: filter.value } : {}), ...(filter.value === 'want' ? { status: 'want' } : {}) }))
const { data: lib, error: libError, refresh: refreshLib } = useFetch<{ books: Book[]; counts: { all: number; kavita: number; physical: number; want: number } }>('/api/books', { query: libQuery, ...opts })
const { data: series, refresh: refreshSeries } = useFetch<SeriesSummary[]>('/api/reading/series', { ...opts, immediate: false })
watch(view, (v) => { if (v === 'series' && !series.value) void refreshSeries() }, { immediate: true })
const { data: want, refresh: refreshWant } = useFetch<{ books: Book[] }>('/api/books', { query: { status: 'want', sort: 'title' }, ...opts })
const { data: sumRaw, error: sumError, refresh: refreshSum } = useAsyncData(() => `reading-sum-${rangeK.value}`,
  () => $fetch<ReadingSummary>('/api/reading/summary', { query: { from: dates.value.from, to: dates.value.to } }).then(v => ({ v, r: rangeK.value })), opts)
const s = computed(() => (sumRaw.value?.r === rangeK.value ? sumRaw.value.v : null))
const { timer, refresh: refreshTimer } = useReadingTimer()
onMounted(refreshTimer)

async function changed() { await Promise.all([refreshLib(), refreshWant(), refreshSum()]) }

const FILTERS = computed(() => [
  { id: 'all' as Filter, label: 'All', n: lib.value?.counts.all },
  { id: 'kavita' as Filter, label: 'Kavita', n: lib.value?.counts.kavita },
  { id: 'physical' as Filter, label: 'Physical', n: lib.value?.counts.physical },
  { id: 'want' as Filter, label: 'Want to read', n: lib.value?.counts.want },
])

const tiles = computed(() => {
  const x = s.value
  if (!x) return []
  const t = x.tiles
  const perSession = t.sessions.value ? Math.round(t.minutes.value / t.sessions.value) : 0
  return [
    { label: 'Time reading', value: fmtMinutes(t.minutes.value), delta: delta(t.minutes.value, t.minutes.previous, 'more'), note: `vs ${fmtMinutes(t.minutes.previous)}` },
    { label: 'Sessions', value: String(t.sessions.value), delta: countDelta(t.sessions.value, t.sessions.previous, 'more'), note: t.sessions.value ? `${fmtMinutes(perSession)} each` : 'none yet' },
    { label: 'Pages', value: t.pages.value.toLocaleString('en'), delta: countDelta(t.pages.value, t.pages.previous, 'more'), note: 'on screen + physical' },
    { label: 'Finished', value: `${t.finished.value} ${t.finished.value === 1 ? 'book' : 'books'}`, delta: countDelta(t.finished.value, t.finished.previous, 'more'), note: phrase.value },
    { label: 'Books read', value: String(t.readingNow.value), delta: countDelta(t.readingNow.value, t.readingNow.previous, 'neutral'), note: `${x.split.books.physical} physical` },
    { label: 'Streak', value: `${t.streakDays.value} ${t.streakDays.value === 1 ? 'day' : 'days'}`, delta: { text: `best ${t.bestStreak.value}`, cls: 'flat' as const }, note: 'days with any reading' },
  ]
})

// The year heatmap reuses Coding's calendar; every day here counts as recorded.
const heatDays = computed(() => (s.value?.yearHeat ?? []).map(d => ({ date: d.date, saved: true, seconds: d.minutes * 60 }) as CodingInsightsDay))
const genreItems = computed(() => (s.value?.genres ?? []).map(g => ({ name: g.name, seconds: g.books })))
const authorMax = computed(() => Math.max(1, ...(s.value?.authors ?? []).map(a => a.minutes)))
const split = computed(() => s.value?.split)
const splitPct = (a: number, b: number) => (a + b ? Math.round((a / (a + b)) * 100) : 0)
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1><i class="dot" style="background: var(--c-read)" aria-hidden="true" />Reading</h1>
        <p>Every book you own or want: Kavita on screen, physical books on the shelf · {{ comparedPhrase(dates.days) }}</p>
      </div>
      <div class="tools">
        <RangePicker :model-value="range" :presets="presets" @update:model-value="setRange" />
        <UiButton as="a" href="#add-book" variant="outline">Add a book</UiButton>
      </div>
    </div>
    <SourceWarning :sources="{ 'kavita-reading': 'Kavita sessions', 'kavita-library': 'Kavita library' }" />

    <ReadingTimerBanner @saved="changed" />

    <p v-if="sumError && !s" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load reading for this range. Try refreshing the page.</p>
    <section v-else class="tiles" aria-label="Summary">
      <template v-if="s">
        <StatTile v-for="t in tiles" :key="t.label" :label="t.label" :value="t.value" :delta="t.delta" :note="t.note" />
      </template>
      <template v-else>
        <UiSkeleton v-for="i in 6" :key="i" class="h-[104px] rounded-[10px] bg-muted-foreground/10" />
      </template>
    </section>

    <div class="grid">
      <Card class="s12" title="Reading by date" color="var(--c-read)" :sub="`Kavita on screen and physical books, ${phrase}`">
        <LoadState :ready="!!s" :failed="false" what="reading">
          <EmptyState
            v-if="s && !s.kavitaHasSessions && !s.tiles.sessions.value" title="No reading sessions yet"
            text="The Kavita library is connected but has no reading sessions yet. The library below fills from Kavita at once; sessions, minutes and progress start when you read in Kavita's web reader, or when you time a physical book here."
          />
          <template v-else-if="s">
            <ReadingByDate :days="s.byDate" />
            <div class="heat-h">Every day of the 12 months to {{ fmtDayMonth(dates.to) }} · darker = more minutes</div>
            <CodingYearHeat :days="heatDays" :value="d => d.seconds / 60" :format="v => fmtMinutes(v)" hue="--c-read" />
          </template>
        </LoadState>
      </Card>

      <Card class="s8" title="Library" sub="Your whole library, whatever the range">
        <Segmented v-if="view === 'books'" class="self-start" :model-value="filter" :options="FILTERS" aria-label="Show" @update:model-value="go('show', $event as string)" />
        <LoadState :ready="!!lib" :failed="!!libError && !lib" what="the library">
          <ReadingLibrary :books="lib?.books ?? []" :sort="sort" :view="view" :series="series ?? null" @sort="go('sort', $event)" @view="go('view', $event)" />
        </LoadState>
      </Card>
      <div class="s4 stack">
        <Card id="add-book" title="Add a physical book" more="Open Library">
          <ReadingAddBook @added="changed" />
        </Card>
        <Card title="Want to read" :more="want ? `${want.books.length} ${want.books.length === 1 ? 'book' : 'books'}` : undefined">
          <ReadingWantList :books="want?.books ?? []" />
        </Card>
      </div>

      <Card class="s4" title="Genres" more="books read in this range">
        <LoadState :ready="!!s" :failed="false" what="genres">
          <p v-if="s && !s.genres.length" class="m-0 text-[13px] text-muted-foreground">No genres for the books read in this range.</p>
          <ul v-else class="glist">
            <li v-for="(g, i) in s?.genres.slice(0, 8) ?? []" :key="g.name"><i :style="{ background: rank(i) }" aria-hidden="true" />{{ g.name }}<span>{{ g.books }}</span></li>
          </ul>
        </LoadState>
      </Card>
      <Card class="s4" title="Authors you read most" more="by time">
        <LoadState :ready="!!s" :failed="false" what="authors">
          <p v-if="s && !s.authors.length" class="m-0 text-[13px] text-muted-foreground">No reading in this range.</p>
          <div v-else class="rows">
            <BarRow v-for="a in s?.authors ?? []" :key="a.name" :name="a.name" :value="fmtMinutes(a.minutes)" :pct="(a.minutes / authorMax) * 100" color="var(--c-read)" />
          </div>
        </LoadState>
      </Card>
      <Card class="s4" title="On screen against physical">
        <LoadState :ready="!!split" :failed="false" what="the split">
          <template v-if="split">
            <div class="split">
              <span class="lbl">Books read {{ phrase }}</span>
              <div class="sbar"><template v-if="split.books.kavita + split.books.physical"><i :style="{ width: `${splitPct(split.books.kavita, split.books.physical)}%`, background: 'var(--c-read)' }" /><i :style="{ flex: 1, background: rank(0) }" /></template></div>
              <span class="nums">Kavita {{ split.books.kavita }} · Physical {{ split.books.physical }}</span>
            </div>
            <div class="split">
              <span class="lbl">Time read {{ phrase }}</span>
              <div class="sbar"><template v-if="split.minutes.kavita + split.minutes.physical"><i :style="{ width: `${splitPct(split.minutes.kavita, split.minutes.physical)}%`, background: 'var(--c-read)' }" /><i :style="{ flex: 1, background: rank(0) }" /></template></div>
              <span class="nums">Kavita {{ fmtMinutes(split.minutes.kavita) }} · Physical {{ fmtMinutes(split.minutes.physical) }}</span>
            </div>
          </template>
        </LoadState>
      </Card>
    </div>
  </div>
</template>

<style scoped>
h1 { display: flex; align-items: center; gap: 10px; }
.dot { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.stack { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.heat-h { color: var(--text-muted); font-size: 12px; margin-top: 4px; }
.rows { display: flex; flex-direction: column; gap: 10px; }
.glist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.glist li { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.glist i { width: 9px; height: 9px; border-radius: 2px; }
.glist span { margin-left: auto; color: var(--text-muted); font-size: 12px; }
.split { display: flex; flex-direction: column; gap: 4px; }
.split .lbl { font-size: 12px; color: var(--text-muted); }
.sbar { display: flex; height: 10px; border-radius: 5px; overflow: hidden; background: var(--panel2); }
.sbar i { display: block; height: 100%; flex-shrink: 0; }
.nums { font-size: 12.5px; }
</style>
