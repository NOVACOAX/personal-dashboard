<script setup lang="ts">
import type { Book, BookSort, LibraryView, SeriesSummary } from '~~/shared/types/books'

// The library grid: cover, format badge, progress, stars and status; each opens the book's page.
// The Series view shows each split Kavita series (e.g. Goosebumps) as one tile; single books are left out there.
defineProps<{ books: Book[]; sort: BookSort; view: LibraryView; series: SeriesSummary[] | null }>()
const emit = defineEmits<{ sort: [s: BookSort]; view: [v: LibraryView] }>()
const VIEWS: { id: LibraryView; label: string }[] = [{ id: 'books', label: 'Books' }, { id: 'series', label: 'Series' }]
const seriesPct = (x: SeriesSummary) => (x.pages ? Math.min(100, Math.round((x.pagesRead / x.pages) * 100)) : 0)
const SORTS: { id: BookSort; label: string }[] = [{ id: 'recent', label: 'Recently read' }, { id: 'title', label: 'Title' }, { id: 'author', label: 'Author' }, { id: 'rating', label: 'My rating' }]
const pct = (b: Book) => (b.pages && b.progressPage ? Math.min(100, Math.round((b.progressPage / b.pages) * 100)) : b.status === 'finished' ? 100 : 0)
</script>

<template>
  <div class="lib">
    <div class="lib-bar">
      <Segmented small :model-value="view" :options="VIEWS" aria-label="View" @update:model-value="emit('view', $event as LibraryView)" />
      <Segmented v-if="view === 'books'" small :model-value="sort" :options="SORTS" aria-label="Sort" @update:model-value="emit('sort', $event as BookSort)" />
    </div>
    <template v-if="view === 'series'">
      <p v-if="series === null" class="m-0 text-[13px] text-muted-foreground">Loading…</p>
      <p v-else-if="!series.length" class="m-0 text-[13px] text-muted-foreground">No series yet. A Kavita series of separate books shows here.</p>
      <div v-else class="bgrid">
        <NuxtLink v-for="x in series" :key="x.id" :to="`/reading/series/${x.id}`" class="bk">
          <span class="cv"><ImgTile :src="x.cover" :letter="x.title" /><span class="fmt">{{ x.books }} books</span></span>
          <span class="bar" aria-hidden="true"><i :style="{ width: `${seriesPct(x)}%` }" /></span>
          <b>{{ x.title }}</b>
          <small>{{ x.finished }} of {{ x.books }} read</small>
        </NuxtLink>
      </div>
    </template>
    <p v-else-if="!books.length" class="m-0 text-[13px] text-muted-foreground">No books here yet.</p>
    <div v-else class="bgrid">
      <NuxtLink v-for="b in books" :key="b.id" :to="`/reading/books/${b.id}`" class="bk">
        <span class="cv">
          <ImgTile :src="b.cover ?? null" :letter="b.title" />
          <span class="fmt">{{ b.source === 'kavita' ? 'Kavita' : 'Physical' }}</span>
        </span>
        <span class="bar" aria-hidden="true"><i :style="{ width: `${pct(b)}%` }" /></span>
        <b>{{ b.title }}</b>
        <small>{{ b.authors.join(', ') || 'Unknown author' }}</small>
        <span class="meta"><ReadingStars :value="b.rating" :size="11" /><small>{{ statusLabel(b.status) }}{{ b.status === 'reading' && pct(b) ? ` · ${pct(b)}%` : '' }}</small></span>
      </NuxtLink>
    </div>
  </div>
</template>

<style scoped>
.lib { display: flex; flex-direction: column; gap: 12px; }
.lib-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.small button { min-height: 30px; padding: 3px 10px; font-size: 12.5px; }
.bgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 14px; }
.bk { display: flex; flex-direction: column; gap: 4px; min-width: 0; color: inherit; text-decoration: none; }
.cv { position: relative; display: block; aspect-ratio: 2 / 3; }
.cv :deep(.imgtile) { border-radius: 6px; }
.fmt { position: absolute; top: 6px; left: 6px; font-size: 10.5px; background: rgb(0 0 0 / 60%); color: #fff; border-radius: 4px; padding: 1px 5px; }
.bar { height: 4px; background: var(--panel2); border-radius: 2px; overflow: hidden; }
.bar i { display: block; height: 100%; background: var(--c-read); }
b { font-weight: 500; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
small { color: var(--text-muted); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.meta { display: flex; justify-content: space-between; gap: 4px; align-items: center; }
.bk:hover b { text-decoration: underline; }
</style>
