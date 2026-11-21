<script setup lang="ts">
import type { Book, SeriesDetail } from '~~/shared/types/books'

// A Kavita series of separate books (e.g. Goosebumps): its progress across the books, and the books in order.
const route = useRoute()
const id = computed(() => Number(route.params.id))
const { data: s, error } = useFetch<SeriesDetail>(() => `/api/reading/series/${id.value}`, { server: false, lazy: true })
useHead(() => ({ title: s.value ? `${s.value.title} · Reading` : 'Reading' }))

const tiles = computed(() => {
  const x = s.value
  if (!x) return []
  return [
    { label: 'Books finished', value: `${x.finished} of ${x.books}`, note: x.books ? `${Math.round((x.finished / x.books) * 100)}%` : '' },
    { label: 'Pages read', value: `${x.pagesRead} of ${x.pages}`, note: x.pages ? `${Math.min(100, Math.round((x.pagesRead / x.pages) * 100))}%` : '' },
    { label: 'Last read', value: x.lastReadAt ? fmtShortDate(localDateOf(x.lastReadAt)) : '–', note: x.lastReadAt ? fmtClock(x.lastReadAt) : 'no sessions yet' },
  ]
})
const pct = (b: Book) => (b.pages && b.progressPage ? Math.min(100, Math.round((b.progressPage / b.pages) * 100)) : b.status === 'finished' ? 100 : 0)
</script>

<template>
  <div class="wrap">
    <NuxtLink to="/reading?view=series" class="series-back">← Series</NuxtLink>
    <p v-if="error && !s" class="m-0 text-[13px] text-destructive" role="alert">{{ error.statusCode === 404 ? 'There is no such series.' : "Couldn't load this series. Try refreshing the page." }}</p>
    <p v-else-if="!s" class="m-0 text-[13px] text-muted-foreground">Loading…</p>
    <template v-else>
      <UiCard role="region" :aria-label="s.title" class="series-top rounded-[10px] p-(--pad) shadow-none">
        <span class="series-cover"><ImgTile :src="s.cover" :letter="s.title" /></span>
        <div class="series-info">
          <h1>{{ s.title }}</h1>
          <p class="series-by">{{ s.authors.join(', ') || 'Unknown author' }} · {{ s.books }} books</p>
          <p v-if="s.description" class="series-desc">{{ s.description }}</p>
        </div>
      </UiCard>

      <section class="series-tiles" aria-label="This series">
        <StatTile v-for="t in tiles" :key="t.label" :label="t.label" :value="t.value" :note="t.note" />
      </section>

      <Card title="The books" :more="String(s.items.length)">
        <div class="series-grid">
          <NuxtLink v-for="b in s.items" :key="b.id" :to="`/reading/books/${b.id}`" class="series-bk">
            <span class="series-cv"><ImgTile :src="b.cover ?? null" :letter="b.title" /><span class="series-num">#{{ b.seriesIndex }}</span></span>
            <span class="series-bar" aria-hidden="true"><i :style="{ width: `${pct(b)}%` }" /></span>
            <b>{{ b.title }}</b>
            <small>{{ statusLabel(b.status) }}{{ b.status === 'reading' && pct(b) ? ` · ${pct(b)}%` : '' }}</small>
          </NuxtLink>
        </div>
      </Card>
    </template>
  </div>
</template>

<style scoped>
.series-back { color: var(--text-muted); text-decoration: none; font-size: 13px; width: fit-content; }
.series-top { flex-direction: row; gap: 20px; align-items: flex-start; }
.series-cover { width: 160px; aspect-ratio: 2 / 3; flex: none; display: block; }
.series-cover :deep(.imgtile) { border-radius: 8px; }
.series-info { display: flex; flex-direction: column; gap: 10px; min-width: 0; flex: 1; }
h1 { margin: 0; font-size: 26px; font-weight: 600; }
.series-by { margin: 0; color: var(--soft); }
.series-desc { margin: 0; line-height: 1.55; max-width: 70ch; white-space: pre-line; }
.series-tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--gap); }
.series-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 14px; }
.series-bk { display: flex; flex-direction: column; gap: 4px; min-width: 0; color: inherit; text-decoration: none; }
.series-cv { position: relative; display: block; aspect-ratio: 2 / 3; }
.series-cv :deep(.imgtile) { border-radius: 6px; }
.series-num { position: absolute; top: 6px; left: 6px; font-size: 11px; font-weight: 600; background: rgb(0 0 0 / 60%); color: #fff; border-radius: 4px; padding: 1px 6px; }
.series-bar { height: 4px; background: var(--panel2); border-radius: 2px; overflow: hidden; }
.series-bar i { display: block; height: 100%; background: var(--c-read); }
.series-bk b { font-weight: 500; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.series-bk small { color: var(--text-muted); font-size: 11.5px; }
.series-bk:hover b { text-decoration: underline; }
@media (max-width: 859.98px) {
  .series-top { flex-direction: column; }
  .series-cover { width: 120px; }
  .series-tiles { grid-template-columns: 1fr; }
}
</style>
