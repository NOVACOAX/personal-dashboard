<script setup lang="ts">
import type { Book } from '~~/shared/types/books'

// Today's reading: the running timer if there is one, else the book on the go with a way to start timing it.
const { data, error } = useFetch<{ books: Book[] }>('/api/books', { query: { status: 'reading', sort: 'recent' }, server: false, lazy: true })
const { timer, refresh, start, error: timerError } = useReadingTimer()
onMounted(refresh)
const current = computed(() => data.value?.books[0] ?? null)
const physical = computed(() => data.value?.books.find(b => b.source === 'physical') ?? null)
const pct = (b: Book) => (b.pages && b.progressPage ? Math.min(100, Math.round((b.progressPage / b.pages) * 100)) : null)
</script>

<template>
  <Card title="Reading" color="var(--c-read)" more="Library" to="/reading">
    <ReadingTimerBanner v-if="timer" />
    <LoadState v-else :ready="!!data" :failed="!!error && !data" what="reading">
      <EmptyState v-if="!current" title="No book on the go" text="Mark a book as Reading, or start Kavita, and it shows here." />
      <NuxtLink v-else :to="`/reading/books/${current.id}`" class="now">
        <span class="cv"><ImgTile :src="current.cover ?? null" :letter="current.title" /></span>
        <span class="nm">
          <b>{{ current.title }}</b>
          <small>{{ current.authors.join(', ') }}{{ pct(current) !== null ? ` · ${pct(current)}%` : '' }} · {{ current.source === 'kavita' ? 'Kavita' : 'Physical' }}</small>
          <span v-if="pct(current) !== null" class="bar"><i :style="{ width: `${pct(current)}%` }" /></span>
        </span>
      </NuxtLink>
      <div class="act">
        <UiButton v-if="physical" type="button" variant="outline" class="self-start" @click="start(physical.id)">Start reading timer</UiButton>
        <UiButton v-else as-child variant="outline" class="self-start"><NuxtLink to="/reading#add-book">Add a physical book to time it</NuxtLink></UiButton>
        <span v-if="physical && physical.id !== current?.id" class="m-0 text-[13px] text-muted-foreground">for {{ physical.title }}</span>
      </div>
      <p v-if="timerError" class="m-0 text-[13px] text-destructive" role="alert">{{ timerError }}</p>
    </LoadState>
  </Card>
</template>

<style scoped>
.now { display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 12px; align-items: center; color: inherit; text-decoration: none; }
.cv { width: 44px; height: 64px; display: block; }
.nm { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.nm b { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nm small { color: var(--text-muted); font-size: 12px; }
.bar { height: 4px; background: var(--panel2); border-radius: 2px; overflow: hidden; }
.bar i { display: block; height: 100%; background: var(--c-read); }
.act { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
</style>
