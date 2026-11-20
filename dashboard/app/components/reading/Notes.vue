<script setup lang="ts">
import type { BookNote } from '~~/shared/types/books'

// Free notes on a book, newest first.
const props = defineProps<{ bookId: number }>()
const { data: notes, refresh, error: loadError } = useFetch<BookNote[]>(() => `/api/books/${props.bookId}/notes`, { server: false, lazy: true })
const text = ref('')
const error = ref('')
async function add() {
  if (!text.value.trim()) return
  try {
    await $fetch(`/api/books/${props.bookId}/notes`, { method: 'POST', body: { text: text.value.trim() } })
    text.value = ''
    await refresh()
  } catch (e) { error.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? String(e) }
}
</script>

<template>
  <div class="notes">
    <form class="new" @submit.prevent="add">
      <textarea v-model="text" rows="2" placeholder="Write a note…" aria-label="New note" maxlength="10000" />
      <button type="submit" class="btn" :disabled="!text.trim()">Add note</button>
    </form>
    <p v-if="error" class="err" role="alert">{{ error }}</p>
    <LoadState :ready="!!notes" :failed="!!loadError && !notes" what="notes">
      <p v-if="!notes?.length" class="card-wait">No notes yet.</p>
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
.err { color: var(--bad); margin: 0; font-size: 12.5px; }
</style>
