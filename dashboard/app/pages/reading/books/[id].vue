<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { Book, BookStatus } from '~~/shared/types/books'
import type { BookDetail } from '~~/shared/types/reading'

// One book (spec §8.6 book page): details, rating and status, highlights, notes and sessions.
const route = useRoute()
const id = computed(() => Number(route.params.id))
const opts = { server: false, lazy: true } as const
const { data, error, refresh } = useFetch<BookDetail>(() => `/api/books/${id.value}`, opts)
const { data: links } = useFetch<{ kavita: string | null }>('/api/sources/links', opts)
const book = computed(() => data.value?.book ?? null)
useHead(() => ({ title: book.value ? `${book.value.title} · Reading` : 'Reading' }))
const { axis, css } = useChartTheme()
const { timer, start, refresh: refreshTimer } = useReadingTimer()
onMounted(refreshTimer)

async function patch(body: Record<string, unknown>, done?: string) {
  try {
    await $fetch<Book>(`/api/books/${id.value}`, { method: 'PATCH', body })
    if (done) notify('ok', done)
    await refresh()
  } catch (e) { notify('error', errorText(e)) }
}

const STATUSES: { id: BookStatus; label: string }[] = [
  { id: 'reading', label: 'Reading' }, { id: 'finished', label: 'Finished' }, { id: 'want', label: 'Want to read' },
  { id: 'stopped', label: 'Stopped' }, { id: 'not-started', label: 'Not started' },
]
const pct = computed(() => (book.value?.pages && book.value.progressPage ? Math.min(100, Math.round((book.value.progressPage / book.value.pages) * 100)) : null))
const kavitaHref = computed(() => {
  const b = book.value
  return b?.source === 'kavita' && links.value?.kavita && b.kavitaLibraryId ? `${links.value.kavita}/library/${b.kavitaLibraryId}/series/${b.kavitaSeriesId}` : null
})

const editing = ref(false)
const form = reactive({ title: '', authors: '', year: null as number | null, pages: null as number | null, genres: '', description: '' })
function openEdit() {
  const b = book.value!
  Object.assign(form, { title: b.title, authors: b.authors.join(', '), year: b.year, pages: b.pages, genres: b.genres.join(', '), description: b.description ?? '' })
  editing.value = true
}
async function saveEdit() {
  const split = (v: string) => v.split(',').map(x => x.trim()).filter(Boolean)
  const b = book.value!
  const next = { title: form.title.trim(), authors: split(form.authors), year: form.year || null, pages: form.pages || null, genres: split(form.genres), description: form.description.trim() || null }
  // Only what changed is sent, so only that is kept from the Kavita sync.
  const changed = Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((b as Record<string, unknown>)[k])))
  if (Object.keys(changed).length) await patch(changed, 'Details saved')
  editing.value = false
}
const filling = ref(false)
async function fill() {
  filling.value = true
  try {
    const r = await $fetch<{ matched: boolean; filled: string[] }>(`/api/books/${id.value}`, { method: 'PATCH', body: { fillFromOpenLibrary: true } })
    notify('ok', fillMessage(r))
    await refresh()
  } catch (e) { notify('error', errorText(e)) }
  filling.value = false
}

// Chirp Journal: the book's "Send to journal" (optimistic; it goes back if the change fails). The push runs just
// after a change, so the items' states are looked at again a moment later.
const autoMine = ref<boolean | null>(null)
watch(() => book.value?.journalAuto, () => { autoMine.value = null })
const journal = computed(() => (data.value?.journalConnected && book.value ? { auto: autoMine.value ?? book.value.journalAuto } : null))
const journalBusy = ref(false)
function refreshSoon() { void refresh(); setTimeout(() => { void refresh() }, 2500) }
async function setJournalAuto(v: boolean) {
  autoMine.value = v
  journalBusy.value = true
  try {
    await $fetch<Book>(`/api/books/${id.value}`, { method: 'PATCH', body: { journalAuto: v } })
    refreshSoon()
  } catch (e) {
    autoMine.value = null
    notify('error', errorText(e))
  } finally {
    journalBusy.value = false
  }
}

const startPage = ref<number | null>(null)
async function startTimer() {
  if (await start(id.value, startPage.value ?? undefined)) startPage.value = null
}
async function onSaved() {
  await refresh()
}

const s = computed(() => data.value?.stats)
const tiles = computed(() => {
  const b = book.value
  const x = s.value
  if (!b || !x) return []
  const left = b.pages && b.progressPage !== null && x.pagesPerHour ? ((b.pages - b.progressPage) / x.pagesPerHour) * 60 : null
  const daysAgo = (iso: string) => Math.round((Date.parse(`${todayLocal()}T00:00:00Z`) - Date.parse(`${localDateOf(iso)}T00:00:00Z`)) / 86_400_000)
  const last = data.value!.sessions[0]
  return [
    { label: 'Progress', value: b.progressPage !== null && b.pages ? `page ${b.progressPage} of ${b.pages}` : b.status === 'finished' ? 'finished' : '–', note: pct.value !== null ? `${pct.value}%` : '' },
    { label: 'Time in this book', value: fmtMinutes(x.minutes), note: `over ${x.sessions} ${x.sessions === 1 ? 'session' : 'sessions'}` },
    { label: 'Pace', value: x.pagesPerHour ? `${Math.round(x.pagesPerHour)} pages / h` : '–', note: left !== null && left > 0 ? `about ${fmtMinutes(left)} left` : '' },
    x.startedAt
      ? { label: 'Started', value: fmtDayMonth(localDateOf(x.startedAt)), note: `${daysAgo(x.startedAt)} days ago` }
      // No sessions, but a start date from the Notion Book Tracker.
      : b.startedOn
        ? { label: 'Started', value: fmtShortDate(b.startedOn), note: b.finishedOn ? `finished ${fmtShortDate(b.finishedOn)}` : 'from your Notion log' }
        : { label: 'Started', value: '–', note: 'no sessions yet' },
    { label: 'Highlights', value: String(x.highlights), note: `${data.value!.highlights.filter(h => h.note).length} with notes` },
    { label: 'Last read', value: last ? `${fmtShortDate(localDateOf(last.at)).split(' ')[0]} ${fmtClock(last.at)}` : '–', note: last ? fmtMinutes(last.minutes) : '' },
  ]
})

const sessionOption = computed<EChartsOption>(() => {
  const list = [...(data.value?.sessions ?? [])].reverse()
  return {
    grid: { left: 36, right: 8, top: 10, bottom: 24 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: unknown) => {
      const x = list[(ps as { dataIndex: number }[])[0]!.dataIndex]!
      return `${fmtShortDate(localDateOf(x.at))} ${fmtClock(x.at)}<br><b>${fmtMinutes(x.minutes)}</b> · ${x.pages} pages`
    } },
    xAxis: { type: 'category', data: list.map(x => fmtDayMonth(localDateOf(x.at)).replace(/ (\w{3})\w*$/, ' $1')), ...axis(), splitLine: { show: false } },
    yAxis: { type: 'value', ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => `${v} m` } },
    series: [{ type: 'bar', barMaxWidth: 18, itemStyle: { color: css('--c-read'), borderRadius: [2, 2, 0, 0] }, data: list.map(x => x.minutes) }],
  }
})
</script>

<template>
  <div class="wrap">
    <NuxtLink to="/reading" class="back">← Library</NuxtLink>
    <p v-if="error && !data" class="m-0 text-[13px] text-destructive" role="alert">{{ error.statusCode === 404 ? 'There is no such book.' : "Couldn't load this book. Try refreshing the page." }}</p>
    <p v-else-if="!book" class="m-0 text-[13px] text-muted-foreground">Loading…</p>
    <template v-else>
      <ReadingTimerBanner @saved="onSaved" />

      <UiCard role="region" :aria-label="book.title" class="top rounded-[10px] p-(--pad) shadow-none">
        <span class="cover"><ImgTile :src="book.cover ?? null" :letter="book.title" /></span>
        <div class="info">
          <h1>{{ book.title }}</h1>
          <NuxtLink v-if="book.seriesId && book.seriesTitle" :to="`/reading/series/${book.seriesId}`" class="series-link">{{ book.seriesTitle }} #{{ book.seriesIndex }}</NuxtLink>
          <p class="by">{{ [book.authors.join(', '), book.year, book.pages ? `${book.pages} pages` : null, book.genres.slice(0, 3).join(', ')].filter(Boolean).join(' · ') }}</p>
          <p v-if="book.finishedOn" class="by">Finished {{ fmtShortDate(book.finishedOn) }}</p>
          <div class="chips">
            <span class="tag">{{ book.source === 'kavita' ? 'Kavita' : 'Physical' }}</span>
            <span class="tag">{{ statusLabel(book.status) }}{{ pct !== null && book.status === 'reading' ? ` · ${pct}%` : '' }}</span>
            <span v-if="book.source === 'kavita' && book.openLibraryKey" class="muted small">Details from Kavita, gaps filled from Open Library</span>
            <span v-else-if="book.openLibraryKey" class="muted small">Details from Open Library</span>
          </div>
          <p v-if="book.description" class="desc">{{ book.description }}</p>

          <div class="rate">
            <span class="muted small">Your rating</span>
            <ReadingStars :value="book.rating" editable @change="patch({ rating: $event })" />
            <UiSelect :model-value="book.status" @update:model-value="patch({ status: $event })">
              <UiSelectTrigger class="status-select min-w-36" aria-label="Status"><UiSelectValue /></UiSelectTrigger>
              <UiSelectContent>
                <UiSelectItem v-for="o in STATUSES" :key="o.id" :value="o.id">{{ o.label }}</UiSelectItem>
              </UiSelectContent>
            </UiSelect>
          </div>

          <div class="acts">
            <UiButton v-if="kavitaHref" as="a" class="primary" :href="kavitaHref" target="_blank" rel="noopener noreferrer">Continue in Kavita ↗</UiButton>
            <template v-else-if="book.source === 'physical'">
              <UiButton v-if="!timer" type="button" class="primary" @click="startTimer">Start reading timer</UiButton>
              <label v-if="!timer" class="sp">from page <UiInput v-model.number="startPage" type="number" min="0" :placeholder="String(book.progressPage ?? 0)" style="width: 80px" /></label>
              <span v-else-if="timer.bookId !== book.id" class="muted small">A timer is running for {{ timer.title }}</span>
            </template>
            <UiButton type="button" variant="outline" @click="openEdit">Edit details</UiButton>
            <UiButton type="button" variant="outline" :disabled="filling" @click="fill">{{ filling ? 'Asking Open Library…' : 'Fill from Open Library' }}</UiButton>
          </div>

          <form v-if="editing" class="edit-form" @submit.prevent="saveEdit">
            <label>Title <UiInput v-model="form.title" required maxlength="300" /></label>
            <label>Authors <UiInput v-model="form.authors" placeholder="Comma between names" /></label>
            <div class="two">
              <label>Year <UiInput v-model.number="form.year" type="number" min="0" max="3000" /></label>
              <label>Pages <UiInput v-model.number="form.pages" type="number" min="1" /></label>
            </div>
            <label>Genres <UiInput v-model="form.genres" placeholder="Comma between genres" /></label>
            <label>Description <UiTextarea v-model="form.description" rows="4" maxlength="20000" /></label>
            <p class="muted small">What you change here stays, even when Kavita's copy changes.</p>
            <div class="row"><UiButton type="submit" class="primary">Save</UiButton><UiButton type="button" variant="ghost" @click="editing = false">Cancel</UiButton></div>
          </form>
        </div>
      </UiCard>

      <section class="tiles" aria-label="This book">
        <StatTile v-for="t in tiles" :key="t.label" :label="t.label" :value="t.value" :note="t.note" />
      </section>

      <div class="grid">
        <Card class="s7" title="Highlights and notes on passages" sub="From your reader app, or typed here with the page number. Physical books work the same way.">
          <template v-if="journal" #more>
            <label class="jr-book"><UiSwitch :model-value="journal.auto" :disabled="journalBusy" aria-label="Send this book's notes and highlights to your journal" @update:model-value="v => setJournalAuto(!!v)" />Send to journal</label>
          </template>
          <ReadingHighlights :book-id="book.id" :highlights="data!.highlights" :journal="journal" @changed="refreshSoon" />
        </Card>
        <Card class="s5" title="Your notes on the book">
          <!-- The same switch: shown here only when the cards stack (on a phone). -->
          <template v-if="journal" #more>
            <label class="jr-book jr-dup"><UiSwitch :model-value="journal.auto" :disabled="journalBusy" aria-label="Send this book's notes and highlights to your journal" @update:model-value="v => setJournalAuto(!!v)" />Send to journal</label>
          </template>
          <ReadingNotes :book-id="book.id" :journal="journal" />
        </Card>
        <Card class="s12" title="Reading sessions" :more="String(data!.sessions.length)">
          <p v-if="!data!.sessions.length" class="m-0 text-[13px] text-muted-foreground">{{ book.source === 'kavita' ? 'No sessions yet. They appear after you read this in Kavita.' : 'No sessions yet. Start the reading timer when you pick it up.' }}</p>
          <template v-else>
            <Echart :option="sessionOption" :height="160" />
            <ul class="sess">
              <li v-for="x in data!.sessions.slice(0, 20)" :key="x.at">
                <span>{{ fmtShortDate(localDateOf(x.at)) }} {{ fmtClock(x.at) }}{{ x.end ? `–${fmtClock(x.end)}` : '' }}{{ x.pages ? ` · ${x.pages} pages` : '' }}</span>
                <span class="muted">{{ x.medium === 'kavita' ? 'Kavita' : 'Reading timer' }}</span>
                <span>{{ fmtMinutes(x.minutes) }}</span>
              </li>
            </ul>
          </template>
        </Card>
      </div>
    </template>
  </div>
</template>

<style scoped>
.back { color: var(--text-muted); text-decoration: none; font-size: 13px; width: fit-content; }
.top { flex-direction: row; gap: 20px; align-items: flex-start; }
.cover { width: 160px; aspect-ratio: 2 / 3; flex: none; display: block; }
.cover :deep(.imgtile) { border-radius: 8px; }
.info { display: flex; flex-direction: column; gap: 10px; min-width: 0; flex: 1; }
h1 { margin: 0; font-size: 26px; font-weight: 600; }
.by { margin: 0; color: var(--soft); }
.chips { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.desc { margin: 0; line-height: 1.55; max-width: 70ch; white-space: pre-line; }
.rate { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.acts { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.primary { background: var(--c-read); color: #fff; border-color: var(--c-read); }
.sp { display: flex; gap: 6px; align-items: center; font-size: 12.5px; color: var(--text-muted); }
.edit-form { display: flex; flex-direction: column; gap: 8px; background: var(--panel2); border-radius: 8px; padding: 12px; max-width: 640px; }
.edit-form label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--text-muted); }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.row { display: flex; gap: 8px; }
.muted { color: var(--text-muted); }
.small { font-size: 12px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.sess { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.sess li { display: grid; grid-template-columns: minmax(0, 1fr) auto 70px; gap: 10px; padding: 6px 0; border-bottom: 1px solid var(--line); font-size: 12.5px; }
.sess li span:last-child { text-align: right; }
@media (max-width: 859.98px) {
  .top { flex-direction: column; }
  .cover { width: 120px; }
}
.series-link { color: var(--brand-text); font-size: 13px; text-decoration: none; align-self: flex-start; }
.jr-book { display: inline-flex; align-items: center; gap: 8px; flex: none; font-size: 13px; color: var(--text-muted); cursor: pointer; white-space: nowrap; }
@media (min-width: 860px) {
  .jr-dup { display: none; }
}
.series-link:hover { text-decoration: underline; }
</style>
