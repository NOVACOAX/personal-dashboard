<script setup lang="ts">
import type { BookNote } from '~~/shared/types/books'

// Free notes on a book, newest first.
const props = defineProps<{ bookId: number }>()
const { data: notes, refresh, error: loadError } = useFetch<BookNote[]>(() => `/api/books/${props.bookId}/notes`, { server: false, lazy: true })
const text = ref('')
async function add() {
  if (!text.value.trim()) return
  try {
    await $fetch(`/api/books/${props.bookId}/notes`, { method: 'POST', body: { text: text.value.trim() } })
    text.value = ''
    await refresh()
  } catch (e) { notify('error', errorText(e)) }
}
</script>

<template>
  <div class="notes">
    <form class="new" @submit.prevent="add">
      <UiTextarea v-model="text" rows="2" placeholder="Write a note…" aria-label="New note" maxlength="10000" />
      <UiButton type="submit" variant="outline" :disabled="!text.trim()">Add note</UiButton>
    </form>
    <LoadState :ready="!!notes" :failed="!!loadError && !notes" what="notes">
      <p v-if="!notes?.length" class="m-0 text-[13px] text-muted-foreground">No notes yet.</p>
      <ul v-else class="list">
        <li v-for="n in notes" :key="n.id"><small>{{ fmtShortDate(localDateOf(n.createdAt)) }}</small><span>{{ n.text }}</span></li>
      </ul>
    </LoadState>
  </div>
</template>

<style scoped>
.notes { display: flex; flex-direction: column; gap: 10px; }
.new { display: flex; gap: 8px; align-items: flex-end; }
.new textarea { flex: 1; min-width: 0; }
.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.list li { display: flex; flex-direction: column; gap: 2px; white-space: pre-line; }
small { color: var(--text-muted); font-size: 12px; }
</style>
